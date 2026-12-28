"""Changements de place. Règle commune : personne n'est dépassé sans avoir dit oui.

- Échange : le programme propose à un patient de laisser passer son voisin de derrière.
- Urgence : le cabinet accepte l'urgence, puis chaque patient de devant est interrogé en même
  temps. L'urgence avance d'une place chaque fois que le patient juste devant elle a accepté.
- Danger immédiat : seule exception, décidée par le cabinet (`Ticket.priority`).
"""

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.config import get_settings
from app.domain import exchange as rules
from app.domain.enums import (
    ExchangeKind,
    ExchangeStatus,
    NotificationKind,
    SeverityLevel,
    TicketState,
    UrgencyStatus,
)
from app.domain.travel import approximate_route, straight_km
from app.errors import conflict, forbidden, not_found
from app.models import Exchange, Ticket, User
from app.repositories import queries
from app.services import notify
from app.services.state import (
    QueueState,
    check_day_access,
    load,
    lock_own_ticket,
    severity_of,
)

URGENT_ANSWER = timedelta(minutes=5)


def is_live(offer: Exchange, state: QueueState) -> bool:
    """Toujours possible : pas trop tard, et les deux patients attendent dans le même ordre."""
    if offer.status is not ExchangeStatus.PROPOSE or offer.expires_at <= state.now:
        return False
    order = [t.id for t in state.waiting()]
    if offer.giver_id not in order or offer.receiver_id not in order:
        return False
    gap = order.index(offer.receiver_id) - order.index(offer.giver_id)
    if offer.kind is ExchangeKind.URGENCE:
        return gap > 0
    return gap == 1 and state.get(offer.receiver_id).urgency is not UrgencyStatus.VALIDEE


def tell_time(db: Session, state: QueueState, t: Ticket, kind: NotificationKind) -> None:
    """Message qui contient la nouvelle heure : elle ne sera pas annoncée une seconde fois."""
    t.notified_estimate_at = state.slots[t.id].estimated_at
    notify.patient(db, t, kind, state.now, new=t.notified_estimate_at.isoformat())


def overtake(front: Ticket, back: Ticket) -> None:
    """`back` prend l'heure de `front` et passe juste devant lui. Le calcul décale `front`."""
    back.planned_at, back.rank = front.planned_at, front.rank
    front.rank += 1


def close_old_offers(db: Session, state: QueueState) -> None:
    db.flush()
    for offer in queries.exchanges_of_day(db, state.day.id):
        if offer.status is not ExchangeStatus.PROPOSE or is_live(offer, state):
            continue
        late = offer.expires_at <= state.now
        offer.status = ExchangeStatus.SANS_REPONSE if late else ExchangeStatus.ANNULE
        receiver = state.get(offer.receiver_id)
        if offer.kind is ExchangeKind.ECHANGE and receiver.state is TicketState.EN_ATTENTE:
            tell_time(db, state, receiver, NotificationKind.ECHANGE_SANS_SUITE)
    db.flush()


# --- Urgence avec accord des patients


def people_to_ask(state: QueueState, urgent: Ticket) -> list[Ticket]:
    """Tous ceux de devant, jusqu'à la dernière autre urgence : une urgence n'en dépasse pas."""
    ahead: list[Ticket] = []
    for t in state.waiting():
        if t.id == urgent.id:
            return ahead
        ahead = [] if t.urgency is UrgencyStatus.VALIDEE else [*ahead, t]
    return []


def ask_for_urgency(db: Session, state: QueueState, urgent: Ticket) -> None:
    """Demande à tous en même temps. Un refus n'est jamais redemandé, un silence peut l'être."""
    known = {
        o.giver_id: o
        for o in queries.exchanges_of_day(db, state.day.id)
        if o.receiver_id == urgent.id and o.kind is ExchangeKind.URGENCE
    }
    for t in people_to_ask(state, urgent):
        offer = known.get(t.id)
        if offer is None:
            offer = Exchange(
                day_id=state.day.id,
                kind=ExchangeKind.URGENCE,
                giver_id=t.id,
                receiver_id=urgent.id,
                created_at=state.now,
            )
            db.add(offer)
        elif offer.status in (ExchangeStatus.ACCEPTE, ExchangeStatus.REFUSE) or is_live(
            offer, state
        ):
            continue
        offer.status = ExchangeStatus.PROPOSE
        offer.expires_at = state.now + URGENT_ANSWER
        now_at = state.slots[t.id].estimated_at
        later = now_at + timedelta(minutes=urgent.duration_minutes)
        notify.patient(
            db,
            t,
            NotificationKind.URGENCE_DEMANDE,
            state.now,
            old=now_at.isoformat(),
            new=later.isoformat(),
        )
    db.flush()


def advance_urgent(db: Session, state: QueueState) -> None:
    """Fait avancer chaque urgence devant ses voisins qui ont dit oui, un par un."""
    yes = {
        (o.giver_id, o.receiver_id)
        for o in queries.exchanges_of_day(db, state.day.id)
        if o.kind is ExchangeKind.URGENCE and o.status is ExchangeStatus.ACCEPTE
    }
    line = state.waiting()
    overtaken: list[Ticket] = []
    advanced: list[Ticket] = []
    for urgent in [t for t in line if t.urgency is UrgencyStatus.VALIDEE and not t.priority]:
        place = line.index(urgent)
        while place > 0 and (line[place - 1].id, urgent.id) in yes:
            front = line[place - 1]
            overtake(front, urgent)
            line[place - 1], line[place] = urgent, front
            place -= 1
            overtaken.append(front)
            if urgent not in advanced:
                advanced.append(urgent)
    if not advanced:
        return
    state.recompute()
    for t in overtaken:
        tell_time(db, state, t, NotificationKind.URGENCE_CEDE)
    for t in advanced:
        tell_time(db, state, t, NotificationKind.URGENCE_AVANCE)


def cancel_requests(db: Session, state: QueueState, urgent: Ticket) -> None:
    for offer in queries.exchanges_of_day(db, state.day.id):
        if offer.receiver_id == urgent.id and offer.status is ExchangeStatus.PROPOSE:
            offer.status = ExchangeStatus.ANNULE


# --- Échange entre voisins


def _ready_in(t: Ticket, practice) -> timedelta | None:
    """Temps pour être là, réponse du voisin comprise. Estimé sans appel réseau, sous verrou."""
    if t.arrived_at:
        return timedelta(0)
    home = t.patient.patient.commune if t.patient and t.patient.patient else None
    if home is None:
        return None
    km = straight_km(home.latitude, home.longitude, practice.latitude, practice.longitude)
    return rules.ANSWER_TIME + timedelta(minutes=approximate_route(km)[1])


def look_for_exchanges(db: Session, state: QueueState) -> None:
    if not get_settings().exchange_enabled or state.day.opened_at is None:
        return
    offers = queries.exchanges_of_day(db, state.day.id)
    busy = {
        ticket_id
        for o in offers
        if o.status is ExchangeStatus.PROPOSE
        for ticket_id in (o.giver_id, o.receiver_id)
    }
    offers = [o for o in offers if o.kind is ExchangeKind.ECHANGE]
    asked = {o.giver_id for o in offers}
    steps = [o.receiver_id for o in offers if o.status is ExchangeStatus.ACCEPTE]
    practice = state.day.doctor.practice.commune
    line = []
    for t in state.waiting():
        severity = severity_of(t)
        readable = severity is not None and severity.level is not SeverityLevel.A_LIRE
        # Une urgence validée ou à valider suit son propre chemin.
        normal = t.urgency in (UrgencyStatus.AUCUNE, UrgencyStatus.REFUSEE)
        free = normal and t.patient_id is not None and t.id not in busy
        line.append(
            rules.Candidate(
                id=t.id,
                severity=severity.score if readable else None,
                duration_minutes=t.duration_minutes,
                starts_in=state.slots[t.id].estimated_at - state.now,
                can_give=free and t.id not in asked,
                can_advance=free and steps.count(t.id) < rules.MAX_STEPS,
                ready_in=_ready_in(t, practice),
            )
        )
    for giver_id, receiver_id in rules.best_exchanges(line):
        giver, receiver = state.get(giver_id), state.get(receiver_id)
        db.add(
            Exchange(
                day_id=state.day.id,
                kind=ExchangeKind.ECHANGE,
                giver_id=giver_id,
                receiver_id=receiver_id,
                created_at=state.now,
                expires_at=state.now + rules.ANSWER_TIME,
            )
        )
        sooner = state.slots[giver_id].estimated_at
        later = sooner + timedelta(minutes=receiver.duration_minutes)
        current = state.slots[receiver_id].estimated_at
        ask, maybe = NotificationKind.ECHANGE_DEMANDE, NotificationKind.ECHANGE_POSSIBLE
        notify.patient(db, giver, ask, state.now, old=sooner.isoformat(), new=later.isoformat())
        notify.patient(
            db, receiver, maybe, state.now, old=current.isoformat(), new=sooner.isoformat()
        )
    db.flush()


# --- Réponse


def _offer(db: Session, exchange_id: int) -> Exchange:
    offer = db.get(Exchange, exchange_id)
    if offer is None:
        raise not_found("EXCHANGE", "Cette proposition n'existe pas.")
    return offer


def open_for_patient(
    db: Session, exchange_id: int, patient: User, now: datetime
) -> tuple[QueueState, Exchange]:
    """Seul le patient de devant répond depuis son appareil."""
    offer = _offer(db, exchange_id)
    state, _ = lock_own_ticket(db, offer.giver_id, patient, now)
    db.refresh(offer)  # relu après le verrou
    return state, offer


def open_for_desk(
    db: Session, exchange_id: int, staff: User, now: datetime
) -> tuple[QueueState, Exchange]:
    """Le cabinet note une réponse donnée de vive voix, jamais à la place d'un absent."""
    offer = _offer(db, exchange_id)
    check_day_access(db, queries.day_by_id(db, offer.day_id), staff)
    state = load(db, offer.day_id, now, lock=True)
    db.refresh(offer)
    if not can_record(offer, state.get(offer.giver_id)):
        raise forbidden("Ce patient répond lui-même, depuis son téléphone.")
    offer.recorded_by_id = staff.id
    return state, offer


def can_record(offer: Exchange, giver: Ticket) -> bool:
    reachable = giver.patient_id is None or giver.arrived_at is not None
    return offer.kind is ExchangeKind.URGENCE and reachable


def answer(db: Session, state: QueueState, offer: Exchange, accept: bool, actor: User) -> None:
    if not is_live(offer, state):
        raise conflict("EXCHANGE_OVER", "Cette proposition n'est plus valable.")
    giver, receiver = state.get(offer.giver_id), state.get(offer.receiver_id)
    offer.status = ExchangeStatus.ACCEPTE if accept else ExchangeStatus.REFUSE
    offer.answered_at = state.now
    if offer.kind is ExchangeKind.URGENCE:
        kind = NotificationKind.CABINET_ACCORD if accept else NotificationKind.CABINET_REFUS
        notify.desk(db, state, kind, actor, giver, other=receiver.number)
        return  # `refresh` fait avancer l'urgence
    if accept:
        overtake(giver, receiver)
        state.recompute()
        tell_time(db, state, giver, NotificationKind.ECHANGE_CEDE)
        tell_time(db, state, receiver, NotificationKind.ECHANGE_OBTENU)
        notify.desk(db, state, NotificationKind.CABINET_ECHANGE, None, giver, other=receiver.number)
    else:
        tell_time(db, state, receiver, NotificationKind.ECHANGE_SANS_SUITE)
