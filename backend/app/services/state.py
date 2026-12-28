"""La file d'une journée à un instant donné : lecture, droits d'accès et verrou."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.domain import agenda, symptoms
from app.domain import queue_engine as engine
from app.domain.enums import Intensity, Role, TicketState
from app.domain.severity import Severity, assess_severity
from app.domain.state_machine import ACTIVE
from app.errors import conflict, forbidden, not_found
from app.models import ConsultationDay, StaffProfile, Ticket, User
from app.repositories import queries
from app.services import medical

ALGIERS = ZoneInfo("Africa/Algiers")


@dataclass
class QueueState:
    """La file d'une journée à un instant donné, avec ses heures recalculées."""

    day: ConsultationDay
    tickets: list[Ticket]
    now: datetime

    def __post_init__(self) -> None:
        self.recompute()

    def recompute(self) -> None:
        day = self.day
        self.items = [to_item(t) for t in self.tickets]
        self.pause = engine.Pause(day.pause_at, day.pause_minutes) if day.pause_at else None
        self.slots = engine.compute_schedule(
            self.items, self.now, day.starts_at, day.resume_at, self.pause
        )

    @property
    def current(self) -> Ticket | None:
        return next((t for t in self.tickets if t.state in ACTIVE), None)

    @property
    def is_full(self) -> bool:
        """Un ticket absent ou annulé libère sa place."""
        used = sum(t.state is not TicketState.ABSENT for t in self.tickets)
        return used >= self.day.max_tickets

    @property
    def next_id(self) -> int | None:
        item = engine.next_to_call(self.items)
        return item.id if item else None

    @property
    def end_at(self) -> datetime:
        day = self.day
        return engine.end_of_queue(self.items, self.now, day.starts_at, day.resume_at, self.pause)

    @property
    def closes_at(self) -> datetime:
        """Heure voulue par le cabinet, sinon la fin du jour."""
        if self.day.ends_at:
            return self.day.ends_at
        midnight = self.day.starts_at.astimezone(ALGIERS).replace(hour=23, minute=55)
        return min(self.day.starts_at + timedelta(hours=14), midnight)

    def windows(self, *, severe: bool, present: bool = False) -> list[agenda.Interval]:
        """Trous libres de la journée. Placer quelqu'un dans un trou ne retarde personne."""
        day = self.day
        if self.is_full or is_past(day, self.now):
            return []
        start = engine.doctor_free_at(self.items, self.now, day.starts_at)
        start = max(start, day.resume_at) if day.resume_at else start
        busy = []
        for t in self.waiting():
            begin = self.slots[t.id].estimated_at
            end = begin + timedelta(minutes=t.duration_minutes)
            if not present and not t.priority:
                # Arrivé en avance, il passe avant ceux qui choisiraient une heure plus tôt.
                end = max(end, t.planned_at)
            busy.append((begin, end))
        pause = None
        if day.pause_at:
            pause = (day.pause_at, day.pause_at + timedelta(minutes=day.pause_minutes))
            busy.append(pause)
        if not severe and day.ends_at:
            length = day.consultation_minutes
            busy += agenda.kept_slots(day.starts_at, day.ends_at, length, pause, self.now)
        return agenda.free_windows(busy, start, self.closes_at)

    def waiting(self) -> list[Ticket]:
        return [self.get(i.id) for i in engine.waiting_order(self.items)]

    def get(self, ticket_id: int) -> Ticket:
        return next(t for t in self.tickets if t.id == ticket_id)

    def ordered(self) -> list[Ticket]:
        """Patient actuel, file d'attente, puis tickets finis du plus récent au plus ancien."""
        waiting = self.waiting()
        shown = {t.id for t in waiting}
        active = [t for t in self.tickets if t.state in ACTIVE]
        shown |= {t.id for t in active}
        done = [t for t in self.tickets if t.id not in shown]
        done.sort(key=lambda t: t.finished_at or t.created_at, reverse=True)
        return active + waiting + done


def to_item(t: Ticket) -> engine.QueueItem:
    return engine.QueueItem(
        id=t.id,
        number=t.number,
        planned_at=t.planned_at,
        rank=t.rank,
        state=t.state,
        duration_minutes=t.duration_minutes,
        priority=t.priority,
        present=t.arrived_at is not None,
        verified=t.verified_at is not None,
        called_at=t.called_at,
        started_at=t.started_at,
    )


def is_past(day: ConsultationDay, now: datetime) -> bool:
    """Journée oubliée ouverte : le cabinet peut la clôturer, les patients ne la voient plus."""
    return day.day < now.astimezone(ALGIERS).date()


# --- Accès et verrou


def doctor_ids(db: Session, staff: User) -> set[int]:
    """Médecins dont cette personne gère la file. Vide : secrétaire pas encore acceptée."""
    return {staff.id} if staff.role is Role.MEDECIN else queries.linked_doctors(db, staff.id)


def check_day_access(db: Session, day: ConsultationDay, staff: User) -> None:
    if day.doctor_id not in doctor_ids(db, staff):
        raise forbidden("Cette journée appartient à un autre médecin.")


def load(
    db: Session, day_id: int, now: datetime, *, lock: bool = False, live: bool = False
) -> QueueState:
    """`live` : action de la file, impossible sur une journée seulement préparée."""
    day = queries.day_by_id(db, day_id, lock=lock)
    if day is None:
        raise not_found("DAY", "Cette journée n'existe pas.")
    if lock and day.closed_at is not None:
        raise conflict("DAY_CLOSED", "Cette journée est clôturée.")
    if live and day.opened_at is None:
        raise conflict("DAY_NOT_OPEN", "Ouvrez d'abord cette journée.")
    return QueueState(day, queries.tickets_of_days(db, [day_id]), now)


def load_for_staff(
    db: Session,
    day_id: int,
    staff: User,
    now: datetime,
    *,
    lock: bool = False,
    live: bool = False,
) -> QueueState:
    day = queries.day_by_id(db, day_id)
    if day is None:
        raise not_found("DAY", "Cette journée n'existe pas.")
    check_day_access(db, day, staff)
    return load(db, day_id, now, lock=lock, live=live)


def ticket_for_staff(db: Session, ticket_id: int, staff: User) -> Ticket:
    ticket = queries.ticket_by_id(db, ticket_id)
    if ticket is None:
        raise not_found("TICKET", "Ce ticket n'existe pas.")
    check_day_access(db, ticket.day, staff)
    return ticket


def lock_ticket(
    db: Session, ticket_id: int, staff: User, now: datetime, *, live: bool = False
) -> tuple[QueueState, Ticket]:
    ticket = ticket_for_staff(db, ticket_id, staff)
    day_id = ticket.day_id
    db.expire(ticket)  # relu après le verrou : un autre poste a pu le modifier
    state = load(db, day_id, now, lock=True, live=live)
    return state, state.get(ticket_id)


def lock_own_ticket(
    db: Session, ticket_id: int, patient: User, now: datetime
) -> tuple[QueueState, Ticket]:
    ticket = own_ticket(db, ticket_id, patient)
    day_id = ticket.day_id
    db.expire(ticket)
    state = load(db, day_id, now, lock=True)
    return state, state.get(ticket_id)


def own_ticket(db: Session, ticket_id: int, patient: User) -> Ticket:
    ticket = queries.ticket_by_id(db, ticket_id)
    if ticket is None:
        raise not_found("TICKET", "Ce ticket n'existe pas.")
    if ticket.patient_id != patient.id:
        raise forbidden("Ce ticket n'est pas le vôtre.")
    return ticket


def age_of(user: User | None, today: date) -> int | None:
    born = user.patient.birth_date if user and user.patient else None
    if born is None:
        return None
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


# Le compte est celui du parent : son âge ne dit rien de l'enfant.
CHILD_SPECIALTIES = {"PEDIATRIE", "NEONATOLOGIE", "PEDOPSYCHIATRIE", "CHIRURGIE_PEDIATRIQUE"}


def severity_of(t: Ticket) -> Severity | None:
    if not t.description and not t.symptoms:
        return None
    return rate(t.day.doctor, t.patient, t.symptoms, t.intensity, t.description, t.day.day)


def rate(
    doctor: StaffProfile,
    patient: User | None,
    codes: list[str],
    intensity: Intensity | None,
    text: str | None,
    today: date,
) -> Severity:
    child = doctor.specialty is not None and doctor.specialty.code in CHILD_SPECIALTIES
    return assess_severity(
        text or "",
        tuple(symptoms.chosen(codes)),
        intensity,
        None if child else age_of(patient, today),
        medical.reader(),
    )
