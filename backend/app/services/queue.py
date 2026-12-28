"""Actions sur la file. Chaque action verrouille la journée, agit, puis recalcule les heures."""

import secrets
from datetime import date, datetime, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.domain import queue_engine as engine
from app.domain import symptoms as catalogue
from app.domain.agenda import first_gap, fits
from app.domain.enums import (
    AbsenceReason,
    DoctorSignal,
    Motif,
    NotificationKind,
    SeverityLevel,
    TicketState,
    UrgencyDecision,
    UrgencyStatus,
    VerifiedBy,
)
from app.domain.severity import Severity
from app.domain.state_machine import ACTIVE, check_transition
from app.domain.travel import straight_km
from app.errors import AppError, conflict, not_found
from app.models import ConsultationDay, StaffProfile, Ticket, TicketEvent, User
from app.repositories import queries
from app.schemas import PositionIn, TicketIn
from app.services import agenda, notify, places
from app.services.accounts import practice_out
from app.services.state import (
    ALGIERS,
    QueueState,
    load_for_staff,
    lock_own_ticket,
    lock_ticket,
    rate,
)

# En dessous, un changement d'heure ne mérite pas de déranger le patient.
NOTIFY_FROM = timedelta(minutes=10)
MAX_CANCELLED = 3
MAX_OPEN = 5
# Moins d'une demi-heure entre deux médecins : le patient confirme que c'est voulu.
TOO_CLOSE = timedelta(minutes=30)
MAX_DELAY = timedelta(hours=8)


def _move(db: Session, t: Ticket, to: TicketState, actor: User, now: datetime) -> None:
    check_transition(t.state, to)
    db.add(TicketEvent(ticket_id=t.id, from_state=t.state, to_state=to, actor_id=actor.id, at=now))
    t.state = to
    stamp = {
        TicketState.APPELE: "called_at",
        TicketState.EN_CONSULTATION: "started_at",
        TicketState.TERMINE: "finished_at",
        TicketState.ABSENT: "finished_at",
    }[to]
    setattr(t, stamp, now)
    _forget_position(t)


def _forget_position(t: Ticket) -> None:
    t.gps_km = t.gps_at = None


def refresh(
    db: Session,
    state: QueueState,
    kind: NotificationKind = NotificationKind.HEURE_MODIFIEE,
    *,
    everyone: bool = False,
) -> None:
    """Recalcul en cascade, puis message aux patients dont l'heure a vraiment changé.

    `everyone` : prévient aussi pour un petit changement (retard annoncé par le médecin).
    """
    db.flush()
    state.recompute()
    places.advance_urgent(db, state)
    smallest = timedelta(minutes=1) if everyone else NOTIFY_FROM
    for t in state.waiting():
        estimate = state.slots[t.id].estimated_at
        if abs(estimate - t.notified_estimate_at) < smallest:
            continue
        old, t.notified_estimate_at = t.notified_estimate_at, estimate
        notify.patient(db, t, kind, state.now, old=old.isoformat(), new=estimate.isoformat())
    places.close_old_offers(db, state)
    places.look_for_exchanges(db, state)


def duration_of(day: ConsultationDay, motif: Motif, urgency: UrgencyStatus) -> int:
    if urgency is UrgencyStatus.REFUSEE:
        return day.consultation_minutes  # une urgence non retenue devient une consultation
    return {
        Motif.CONTROLE: day.control_minutes,
        Motif.CONSULTATION: day.consultation_minutes,
        Motif.URGENCE: day.emergency_minutes,
    }[motif]


def _add_ticket(
    db: Session, state: QueueState, actor: User, *, planned_at: datetime, **fields
) -> Ticket:
    """Le numéro est attribué sous verrou : deux demandes simultanées ne peuvent pas l'avoir."""
    day = state.day
    if state.is_full:
        raise conflict("DAY_FULL", "Il n'y a plus de place pour cette journée.")
    patient_id = fields.get("patient_id")
    open_states = ACTIVE | {TicketState.EN_ATTENTE}
    if patient_id and any(
        t.patient_id == patient_id and t.state in open_states for t in state.tickets
    ):
        raise conflict("TICKET_ALREADY_OPEN", "Ce patient a déjà un ticket en cours.")
    number = max((t.number for t in state.tickets), default=0) + 1
    ticket = Ticket(
        day_id=day.id,
        number=number,
        rank=number * 100,
        planned_at=planned_at,
        code=secrets.token_urlsafe(16),
        duration_minutes=duration_of(day, fields["motif"], fields["urgency"]),
        state=TicketState.EN_ATTENTE,
        created_at=state.now,
        initial_estimate_at=planned_at,  # remplacée plus bas par l'heure calculée
        notified_estimate_at=planned_at,
        **fields,
    )
    db.add(ticket)
    db.flush()
    db.add(
        TicketEvent(
            ticket_id=ticket.id, to_state=TicketState.EN_ATTENTE, actor_id=actor.id, at=state.now
        )
    )
    state.tickets.append(ticket)
    state.recompute()
    estimate = state.slots[ticket.id].estimated_at
    ticket.initial_estimate_at = ticket.notified_estimate_at = estimate
    notify.patient(db, ticket, NotificationKind.TICKET_CREE, state.now, new=estimate.isoformat())
    if ticket.urgency is UrgencyStatus.VALIDEE and not ticket.priority:
        places.ask_for_urgency(db, state, ticket)
    refresh(db, state)
    return ticket


# --- Actions du patient


def check_symptoms(codes: list[str]) -> None:
    if len(catalogue.chosen(codes)) != len(set(codes)):
        raise AppError(422, "UNKNOWN_SYMPTOM", "Un symptôme choisi n'existe pas.")


def is_severe(severity: Severity | None, motif: Motif) -> bool:
    """Donne accès aux créneaux gardés. Le patient ne le sait pas, le cabinet voit pourquoi."""
    strong = severity is not None and severity.level is SeverityLevel.FORTE
    return motif is Motif.URGENCE or strong


def take_ticket(db: Session, patient: User, data: TicketIn, now: datetime) -> Ticket:
    check_symptoms(data.symptoms)
    doctor = agenda.doctor(db, data.doctor_id)
    today = now.astimezone(ALGIERS).date()
    severity = rate(doctor, patient, data.symptoms, data.intensity, data.description, today)
    if severity.danger and not data.danger_checked:
        # Avant tout ticket : les numéros de secours. Rien n'est enregistré à ce stade.
        raise conflict("DANGER_SIGNS", "Votre description peut signaler une urgence grave.")
    state = agenda.lock_day(db, doctor, data.at, now)
    held = queries.open_tickets(db, patient.id, today)
    if len(held) >= MAX_OPEN:
        raise conflict("TOO_MANY_OPEN", f"{MAX_OPEN} tickets en cours au plus.")
    cancelled = [
        t
        for t in state.tickets
        if t.patient_id == patient.id and t.absence_reason is AbsenceReason.ANNULE_PAR_PATIENT
    ]
    if len(cancelled) >= MAX_CANCELLED:
        raise conflict("TOO_MANY_TICKETS", "Vous avez trop annulé ce jour-là. Appelez le cabinet.")
    urgent = data.motif is Motif.URGENCE
    urgency = UrgencyStatus.A_VALIDER if urgent else UrgencyStatus.AUCUNE
    _check_free(state, data.at, data.motif, urgency, is_severe(severity, data.motif))
    minutes = duration_of(state.day, data.motif, urgency)
    elsewhere = [t for t in held if t.day_id != state.day.id]
    if not data.overlap_ok and any(_close(t, data.at, minutes) for t in elsewhere):
        raise conflict("TICKETS_OVERLAP", "Vous avez déjà un ticket à cette heure-là.")
    ticket = _add_ticket(
        db,
        state,
        patient,
        planned_at=data.at,
        patient_id=patient.id,
        patient_name=patient.full_name,
        patient_phone=patient.phone,
        motif=data.motif,
        urgency=urgency,
        description=data.description,
        symptoms=data.symptoms,
        intensity=data.intensity,
        has_vehicle=data.has_vehicle,
    )
    if urgent:
        notify.desk(db, state, NotificationKind.CABINET_URGENCE, patient, ticket)
    db.commit()
    return ticket


def _close(t: Ticket, at: datetime, minutes: int) -> bool:
    """Les deux passages se touchent, ou laissent moins d'une demi-heure entre eux."""
    ends = t.planned_at + timedelta(minutes=t.duration_minutes)
    return at < ends + TOO_CLOSE and t.planned_at < at + timedelta(minutes=minutes) + TOO_CLOSE


def _check_free(
    state: QueueState, at: datetime, motif: Motif, urgency: UrgencyStatus, severe: bool
) -> None:
    if state.is_full:
        raise conflict("DAY_FULL", "Il n'y a plus de place pour cette journée.")
    minutes = duration_of(state.day, motif, urgency)
    if not fits(state.windows(severe=severe), at, minutes):
        raise conflict("SLOT_TAKEN", "Cette heure n'est plus libre. Choisissez-en une autre.")


def on_my_way(db: Session, ticket_id: int, patient: User, now: datetime) -> None:
    state, ticket = lock_own_ticket(db, ticket_id, patient, now)
    if ticket.state is not TicketState.EN_ATTENTE:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    if state.day.day != now.astimezone(ALGIERS).date():
        raise conflict("DAY_NOT_OPEN", "Ce n'est pas encore le jour de votre passage.")
    if ticket.on_the_way_at is None:
        ticket.on_the_way_at = now
        notify.desk(db, state, NotificationKind.CABINET_EN_ROUTE, patient, ticket)
    db.commit()


def share_position(
    db: Session, ticket_id: int, patient: User, place: PositionIn, now: datetime
) -> None:
    """Garde la distance au cabinet, jamais les coordonnées. L'ordre de la file ne change pas."""
    state, ticket = lock_own_ticket(db, ticket_id, patient, now)
    if ticket.state is not TicketState.EN_ATTENTE or ticket.arrived_at:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    if state.day.day != now.astimezone(ALGIERS).date():
        raise conflict("DAY_NOT_OPEN", "Ce n'est pas encore le jour de votre passage.")
    there = practice_out(ticket.day.doctor.practice)
    km = straight_km(place.latitude, place.longitude, there.latitude, there.longitude)
    ticket.gps_km, ticket.gps_at = round(km * 1.35, 1), now
    db.commit()


def hide_position(db: Session, ticket_id: int, patient: User, now: datetime) -> None:
    _, ticket = lock_own_ticket(db, ticket_id, patient, now)
    _forget_position(ticket)
    db.commit()


def cancel(db: Session, ticket_id: int, patient: User, now: datetime) -> None:
    """Prévenir avant l'appel n'est pas une absence : cela ne compte pas dans le risque."""
    state, ticket = lock_own_ticket(db, ticket_id, patient, now)
    if ticket.state is not TicketState.EN_ATTENTE:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    _move(db, ticket, TicketState.ABSENT, patient, now)
    ticket.absence_reason = AbsenceReason.ANNULE_PAR_PATIENT
    ticket.absence_excused = True
    at = ticket.planned_at.isoformat()
    notify.desk(db, state, NotificationKind.CABINET_ANNULE, patient, ticket, at=at)
    refresh(db, state)
    db.commit()


def answer_exchange(
    db: Session, exchange_id: int, patient: User, accept: bool, now: datetime
) -> int:
    """Renvoie l'identifiant du ticket de celui qui répond."""
    state, offer = places.open_for_patient(db, exchange_id, patient, now)
    places.answer(db, state, offer, accept, patient)
    refresh(db, state)
    db.commit()
    return offer.giver_id


# --- Actions du cabinet


def open_day(
    db: Session, doctor: StaffProfile, staff: User, day: date, fields: dict, now: datetime
) -> QueueState:
    """Ouvre la journée préparée par les tickets pris à l'avance, ou en crée une."""
    state = agenda.day_to_open(db, doctor, day, now)
    if state.day.opened_at is not None:
        raise conflict("DAY_ALREADY_OPEN", "Ce médecin a déjà une journée ouverte.")
    state.day.opened_at = now
    _change_day(state, fields)
    try:
        refresh(db, state)
        kind = NotificationKind.CABINET_JOURNEE
        notify.desk(db, state, kind, staff, new=state.day.starts_at.isoformat())
        agenda.tell_reopened(db, doctor.user_id, day, now)
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise conflict("DAY_ALREADY_OPEN", "Ce médecin a déjà une journée ouverte.") from e
    return state


def _change_day(state: QueueState, changes: dict) -> None:
    standard = {
        t.id
        for t in state.tickets
        if t.duration_minutes == duration_of(state.day, t.motif, t.urgency)
    }
    for name, value in changes.items():
        setattr(state.day, name, value)
    check_hours(state.day.starts_at, state.day.ends_at, state.day.pause_at)
    for t in state.tickets:
        # Une durée réglée à la main pour un patient est gardée.
        if t.state is TicketState.EN_ATTENTE and t.id in standard:
            t.duration_minutes = duration_of(state.day, t.motif, t.urgency)


def check_hours(starts_at: datetime, ends_at: datetime | None, pause_at: datetime | None) -> None:
    last = ends_at or starts_at + timedelta(hours=14)
    if not starts_at < last <= starts_at + timedelta(hours=14):
        raise AppError(422, "INVALID_END", "L'heure de fin doit être après le début.")
    if pause_at and not starts_at <= pause_at < last:
        raise AppError(422, "INVALID_PAUSE", "La pause doit être pendant la journée.")


def add_at_desk(
    db: Session,
    day_id: int,
    staff: User,
    now: datetime,
    *,
    arrived: bool,
    immediate: bool = False,
    **fields,
) -> tuple[QueueState, Ticket]:
    """Premier trou assez grand, sinon après le dernier. Personne n'est retardé."""
    state = load_for_staff(db, day_id, staff, now, lock=True, live=True)
    urgent = fields["motif"] is Motif.URGENCE
    urgency = UrgencyStatus.VALIDEE if urgent else UrgencyStatus.AUCUNE
    severe = is_severe(_severity(db, state, fields), fields["motif"])
    minutes = duration_of(state.day, fields["motif"], urgency)
    ticket = _add_ticket(
        db,
        state,
        staff,
        planned_at=_seat(state, minutes, severe, urgent),
        urgency=urgency,
        priority=urgent and immediate,
        arrived_at=now if arrived else None,
        # La secrétaire crée ce ticket pour la personne qui est devant elle.
        verified_at=now if arrived else None,
        verified_by=VerifiedBy.ACCUEIL if arrived else None,
        **fields,
    )
    db.commit()
    return state, ticket


def _severity(db: Session, state: QueueState, fields: dict) -> Severity | None:
    if not fields["symptoms"] and not fields["description"]:
        return None
    known = queries.user_by_id(db, fields["patient_id"]) if fields["patient_id"] else None
    about = fields["symptoms"], fields["intensity"], fields["description"]
    return rate(state.day.doctor, known, *about, state.day.day)


def _seat(state: QueueState, minutes: int, severe: bool, urgent: bool) -> datetime:
    gap = first_gap(state.windows(severe=severe, present=True), minutes)
    if gap is None:
        if state.is_full:
            raise conflict("DAY_FULL", "Il n'y a plus de place pour cette journée.")
        if not urgent:
            raise conflict("NO_ROOM_TODAY", "Plus de place avant la fermeture.")
        gap = state.end_at
    # Quelqu'un arrivé en avance passe avant ce trou : il garde son tour devant le nouveau.
    before = [t.planned_at for t in state.waiting() if state.slots[t.id].estimated_at < gap]
    return max([gap, *before])


def book_at_desk(
    db: Session, doctor: StaffProfile, staff: User, at: datetime, now: datetime, **fields
) -> Ticket:
    """La secrétaire réserve une heure pour quelqu'un qui n'est pas là, au téléphone par exemple."""
    state = agenda.lock_day(db, doctor, at, now)
    urgent = fields["motif"] is Motif.URGENCE
    urgency = UrgencyStatus.VALIDEE if urgent else UrgencyStatus.AUCUNE
    severe = is_severe(_severity(db, state, fields), fields["motif"])
    _check_free(state, at, fields["motif"], urgency, severe)
    ticket = _add_ticket(db, state, staff, planned_at=at, urgency=urgency, **fields)
    db.commit()
    return ticket


def call_next(db: Session, day_id: int, staff: User, now: datetime) -> tuple[QueueState, Ticket]:
    state = load_for_staff(db, day_id, staff, now, lock=True, live=True)
    if state.current:
        raise conflict(
            "CONSULTATION_IN_PROGRESS",
            f"Le ticket {state.current.number} est encore appelé ou en consultation.",
        )
    item = engine.next_to_call(state.items)
    if item is None:
        raise conflict("NO_PATIENT_READY", "Aucun patient présent n'a encore son ticket vérifié.")
    ticket = state.get(item.id)
    # Un patient présent passe devant : ceux en route gardent leur place, prévenus une seule fois.
    kind = NotificationKind.PATIENT_SUIVANT_APPELE
    late = [i.id for i in engine.overtaken_by(state.items, item)]
    for ticket_id in set(late) - queries.tickets_already_notified(db, late, kind):
        notify.patient(db, state.get(ticket_id), kind, now)
    _move(db, ticket, TicketState.APPELE, staff, now)
    state.day.resume_at = None  # le médecin reçoit : son retard est terminé
    clear_signal(state)
    notify.patient(db, ticket, NotificationKind.APPELE, now)
    refresh(db, state)
    db.commit()
    return state, ticket


def transition(
    db: Session, ticket_id: int, staff: User, to: TicketState, excused: bool, now: datetime
) -> tuple[QueueState, Ticket]:
    state, ticket = lock_ticket(db, ticket_id, staff, now)
    called = ticket.state is TicketState.APPELE
    if called and to is TicketState.EN_CONSULTATION and ticket.verified_at is None:
        raise conflict("TICKET_NOT_VERIFIED", "Vérifiez d'abord le ticket de cette personne.")
    _move(db, ticket, to, staff, now)
    if to is TicketState.ABSENT:
        # Avant le jour venu, c'est une annulation notée par l'accueil, pas une absence.
        early = state.day.opened_at is None
        ticket.absence_reason = (
            AbsenceReason.ANNULE_PAR_PATIENT if early else AbsenceReason.NON_PRESENTE
        )
        ticket.absence_excused = excused or early
        notify.patient(db, ticket, NotificationKind.ABSENT, now)
    clear_signal(state)
    refresh(db, state)
    db.commit()
    return state, ticket


def clear_signal(state: QueueState) -> None:
    """La secrétaire a agi : le signal du médecin n'a plus lieu d'être."""
    state.day.signal = state.day.signal_at = None


def send_signal(
    db: Session, day_id: int, doctor: User, signal: DoctorSignal, now: datetime
) -> QueueState:
    """Le médecin prévient sa secrétaire. La file, elle, ne bouge pas."""
    state = load_for_staff(db, day_id, doctor, now, lock=True, live=True)
    busy = state.current is not None and state.current.state is TicketState.EN_CONSULTATION
    if busy is not (signal is DoctorSignal.FINI):
        raise conflict("SIGNAL_OUTDATED", "La file a déjà changé.")
    if not queries.secretaries_of(db, doctor.id):
        raise conflict("NO_SECRETARY", "Aucune secrétaire n'est rattachée à votre compte.")
    if state.day.signal is not signal:
        state.day.signal, state.day.signal_at = signal, now
        kind = NotificationKind.CABINET_SIGNAL
        notify.desk(db, state, kind, doctor, signal=str(signal), by=doctor.full_name)
        db.commit()
    return state


def set_arrival(
    db: Session, ticket_id: int, staff: User, arrived: bool, now: datetime
) -> tuple[QueueState, Ticket]:
    state, ticket = lock_ticket(db, ticket_id, staff, now, live=True)
    if ticket.state is not TicketState.EN_ATTENTE:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    ticket.arrived_at = (ticket.arrived_at or now) if arrived else None
    _forget_position(ticket)
    if not arrived:
        ticket.verified_at = ticket.verified_by = None
    refresh(db, state)
    db.commit()
    return state, ticket


def check_in(
    db: Session, code: str, expected_id: int | None, staff: User, now: datetime
) -> tuple[QueueState, Ticket]:
    """QR code lu à l'accueil. Il dit à la fois que la personne est là et que c'est bien elle."""
    found = queries.ticket_by_code(db, code)
    if found is None:
        raise not_found("TICKET", "Ce QR code ne correspond à aucun ticket.")
    if expected_id is not None and found.id != expected_id:
        raise conflict("WRONG_TICKET", "Ce QR code est celui d'un autre ticket.")
    return _verify(db, found.id, VerifiedBy.QR_CODE, None, staff, now)


def check_identity(
    db: Session, ticket_id: int, birth_date: date | None, staff: User, now: datetime
) -> tuple[QueueState, Ticket]:
    """Téléphone éteint, ou patient sans compte : la pièce d'identité remplace le QR code."""
    return _verify(db, ticket_id, VerifiedBy.CARTE, birth_date, staff, now)


def _verify(
    db: Session,
    ticket_id: int,
    how: VerifiedBy,
    birth_date: date | None,
    staff: User,
    now: datetime,
) -> tuple[QueueState, Ticket]:
    state, ticket = lock_ticket(db, ticket_id, staff, now, live=True)
    if state.day.day != now.astimezone(ALGIERS).date():
        raise conflict("TICKET_OTHER_DAY", "Ce ticket est pour un autre jour.")
    if ticket.state is not TicketState.EN_ATTENTE:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    if how is VerifiedBy.CARTE and ticket.patient_id:
        person = queries.user_by_id(db, ticket.patient_id)
        known = person.patient.birth_date if person and person.patient else None
        if known and known != birth_date:
            raise conflict("WRONG_IDENTITY", "Cette date n'est pas celle du compte du patient.")
    if ticket.verified_at is None:
        ticket.arrived_at = ticket.arrived_at or now
        _forget_position(ticket)
        ticket.verified_at, ticket.verified_by = now, how
        refresh(db, state)
        db.commit()
    return state, ticket


def decide_urgency(
    db: Session, ticket_id: int, staff: User, decision: UrgencyDecision, now: datetime
) -> tuple[QueueState, Ticket]:
    """ACCORD : on demande aux patients de devant. IMMEDIATE : danger, il passe sans attendre.

    Le cabinet peut aussi déclarer urgent un patient qui ne l'avait pas dit. Redire ACCORD
    pose de nouveau la question à ceux qui n'ont pas répondu.
    """
    state, ticket = lock_ticket(db, ticket_id, staff, now)
    if ticket.state is not TicketState.EN_ATTENTE:
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    refused = decision is UrgencyDecision.REFUS
    if ticket.priority or (refused and ticket.urgency is not UrgencyStatus.A_VALIDER):
        raise conflict("URGENCY_ALREADY_DECIDED", "Cette urgence est déjà décidée.")

    is_new = ticket.urgency is not UrgencyStatus.VALIDEE
    if is_new:
        was_standard = ticket.duration_minutes == duration_of(
            state.day, ticket.motif, ticket.urgency
        )
        ticket.motif = Motif.URGENCE
        ticket.urgency = UrgencyStatus.REFUSEE if refused else UrgencyStatus.VALIDEE
        if was_standard:
            ticket.duration_minutes = duration_of(state.day, ticket.motif, ticket.urgency)
    others = NotificationKind.HEURE_MODIFIEE
    if decision is UrgencyDecision.IMMEDIATE:
        ticket.priority = True
        places.cancel_requests(db, state, ticket)
        others = NotificationKind.URGENCE_DEVANT
    state.recompute()
    if is_new or ticket.priority:
        # La nouvelle heure est dans ce message : pas de second message pour la même action.
        kind = NotificationKind.URGENCE_REFUSEE if refused else NotificationKind.URGENCE_VALIDEE
        places.tell_time(db, state, ticket, kind)
    if decision is UrgencyDecision.ACCORD:
        places.ask_for_urgency(db, state, ticket)
    refresh(db, state, others)
    db.commit()
    return state, ticket


def record_answer(
    db: Session, exchange_id: int, staff: User, accept: bool, now: datetime
) -> QueueState:
    """Réponse donnée au comptoir, par une personne présente ou sans compte."""
    state, offer = places.open_for_desk(db, exchange_id, staff, now)
    places.answer(db, state, offer, accept, staff)
    refresh(db, state)
    db.commit()
    return state


def set_duration(
    db: Session, ticket_id: int, staff: User, minutes: int, now: datetime
) -> tuple[QueueState, Ticket]:
    state, ticket = lock_ticket(db, ticket_id, staff, now)
    if ticket.finished_at is not None:
        raise conflict("TICKET_FINISHED", "Ce ticket est terminé.")
    ticket.duration_minutes = minutes
    refresh(db, state)
    db.commit()
    return state, ticket


def reissue(db: Session, ticket_id: int, staff: User, now: datetime) -> tuple[QueueState, Ticket]:
    """Un absent qui revient : l'ancien ticket reste ABSENT, un nouveau part en fin de file."""
    state, old = lock_ticket(db, ticket_id, staff, now, live=True)
    if old.state is not TicketState.ABSENT:
        raise conflict("TICKET_NOT_ABSENT", "Seul un ticket absent peut être repris.")
    if any(t.previous_ticket_id == old.id for t in state.tickets):
        raise conflict("TICKET_ALREADY_REISSUED", "Un nouveau ticket a déjà été donné.")
    again = old.urgency is UrgencyStatus.VALIDEE  # la priorité doit être décidée à nouveau
    ticket = _add_ticket(
        db,
        state,
        staff,
        planned_at=state.end_at,
        patient_id=old.patient_id,
        patient_name=old.patient_name,
        patient_phone=old.patient_phone,
        motif=old.motif,
        urgency=UrgencyStatus.A_VALIDER if again else old.urgency,
        description=old.description,
        symptoms=old.symptoms,
        intensity=old.intensity,
        has_vehicle=old.has_vehicle,
        previous_ticket_id=old.id,
        arrived_at=now,
        # Déjà contrôlé avant son absence : inutile de recommencer.
        verified_at=now if old.verified_at else None,
        verified_by=old.verified_by,
    )
    db.commit()
    return state, ticket


def report_delay(
    db: Session,
    day_id: int,
    staff: User,
    now: datetime,
    *,
    minutes: int | None = None,
    arrives_at: datetime | None = None,
) -> QueueState:
    """Médecin en retard : un nombre de minutes, ou l'heure de son arrivée. 0 annule."""
    state = load_for_staff(db, day_id, staff, now, lock=True, live=True)
    if arrives_at is not None:
        if not now < arrives_at <= now + MAX_DELAY:
            raise AppError(422, "INVALID_DELAY", "L'heure d'arrivée doit être dans les 8 heures.")
        resume = arrives_at
    else:
        free_at = engine.doctor_free_at(state.items, now, state.day.starts_at)
        resume = free_at + timedelta(minutes=minutes) if minutes else None
    state.day.resume_at = resume
    late = resume is not None
    kind = NotificationKind.MEDECIN_EN_RETARD if late else NotificationKind.HEURE_MODIFIEE
    refresh(db, state, kind, everyone=True)
    notify.desk(
        db,
        state,
        NotificationKind.CABINET_RETARD,
        staff,
        new=resume.isoformat() if resume else None,
    )
    db.commit()
    return state


def update_day(db: Session, day_id: int, staff: User, changes: dict, now: datetime) -> QueueState:
    state = load_for_staff(db, day_id, staff, now, lock=True)
    _change_day(state, changes)
    refresh(db, state)
    db.commit()
    return state


def close_day(db: Session, day_id: int, staff: User, force: bool, now: datetime) -> QueueState:
    state = load_for_staff(db, day_id, staff, now, lock=True)
    if state.current:
        raise conflict("CONSULTATION_IN_PROGRESS", "Terminez d'abord la consultation en cours.")
    waiting = [t for t in state.tickets if t.state is TicketState.EN_ATTENTE]
    if waiting and not force:
        raise conflict("PATIENTS_WAITING", f"Il reste {len(waiting)} patient(s) en attente.")
    for t in waiting:
        _move(db, t, TicketState.ABSENT, staff, now)
        t.absence_reason = AbsenceReason.JOURNEE_CLOTUREE
        t.absence_excused = True
        notify.patient(db, t, NotificationKind.JOURNEE_CLOTUREE, now, day=state.day.day.isoformat())
    state.day.closed_at = now
    db.commit()
    state.recompute()
    return state
