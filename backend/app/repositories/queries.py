"""Toutes les lectures en base. Les relations sont chargées avec `joinedload` contre le N+1."""

from collections.abc import Iterable
from datetime import date, datetime

from sqlalchemy import Select, func, or_, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.domain.enums import (
    AbsenceReason,
    ExchangeStatus,
    LinkStatus,
    NotificationKind,
    Role,
    TicketState,
)
from app.domain.state_machine import FINAL
from app.models import (
    Commune,
    ConsultationDay,
    DayException,
    Exchange,
    Notification,
    PatientProfile,
    Practice,
    Specialty,
    StaffLink,
    StaffProfile,
    Ticket,
    TicketEvent,
    TravelCache,
    User,
    WeekHours,
    Wilaya,
)

_staff = joinedload(User.staff)
USER_LOAD = (
    joinedload(User.patient).joinedload(PatientProfile.commune),
    _staff.joinedload(StaffProfile.practice).joinedload(Practice.commune),
    _staff.joinedload(StaffProfile.specialty),
)
_doctor = joinedload(ConsultationDay.doctor)
DAY_LOAD = (
    _doctor.joinedload(StaffProfile.user),
    _doctor.joinedload(StaffProfile.specialty),
    _doctor.joinedload(StaffProfile.practice).joinedload(Practice.commune),
)
_patient = joinedload(Ticket.patient)
TICKET_LOAD = (_patient.joinedload(User.patient).joinedload(PatientProfile.commune),)


def user_by_id(db: Session, user_id: int) -> User | None:
    return db.scalar(select(User).where(User.id == user_id).options(*USER_LOAD))


def user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == email).options(*USER_LOAD))


def wilayas(db: Session) -> list[Wilaya]:
    return list(db.scalars(select(Wilaya).order_by(Wilaya.code)))


def communes(db: Session, wilaya_code: int) -> list[Commune]:
    query = select(Commune).where(Commune.wilaya_code == wilaya_code)
    return list(db.scalars(query.order_by(Commune.name_fr)))


def specialties(db: Session) -> list[Specialty]:
    return list(db.scalars(select(Specialty).order_by(Specialty.name_fr)))


def doctors(db: Session, only: Iterable[int] | None = None) -> list[StaffProfile]:
    query = (
        select(StaffProfile)
        .join(StaffProfile.user)
        .where(User.role == Role.MEDECIN)
        .options(
            joinedload(StaffProfile.user),
            joinedload(StaffProfile.specialty),
            joinedload(StaffProfile.practice).joinedload(Practice.commune),
        )
        .order_by(User.last_name)
    )
    if only is not None:
        query = query.where(StaffProfile.user_id.in_(list(only)))
    return list(db.scalars(query))


# --- Secrétaires et médecins

_profile = (
    joinedload(StaffProfile.user),
    joinedload(StaffProfile.specialty),
    joinedload(StaffProfile.practice).joinedload(Practice.commune),
)
LINK_LOAD = (
    joinedload(StaffLink.secretary).options(*_profile),
    joinedload(StaffLink.doctor).options(*_profile),
)


def linked_doctors(db: Session, secretary_id: int) -> set[int]:
    return set(
        db.scalars(
            select(StaffLink.doctor_id).where(
                StaffLink.secretary_id == secretary_id, StaffLink.status == LinkStatus.ACCEPTE
            )
        )
    )


def secretaries_of(db: Session, doctor_id: int) -> list[int]:
    return list(
        db.scalars(
            select(StaffLink.secretary_id).where(
                StaffLink.doctor_id == doctor_id, StaffLink.status == LinkStatus.ACCEPTE
            )
        )
    )


def links_of(db: Session, user_id: int) -> list[StaffLink]:
    mine = or_(StaffLink.secretary_id == user_id, StaffLink.doctor_id == user_id)
    return list(
        db.scalars(select(StaffLink).where(mine).options(*LINK_LOAD).order_by(StaffLink.id))
    )


def link_by_id(db: Session, link_id: int) -> StaffLink | None:
    return db.scalar(select(StaffLink).where(StaffLink.id == link_id).options(*LINK_LOAD))


def link_between(db: Session, secretary_id: int, doctor_id: int) -> StaffLink | None:
    return db.scalar(
        select(StaffLink)
        .where(StaffLink.secretary_id == secretary_id, StaffLink.doctor_id == doctor_id)
        .options(*LINK_LOAD)
    )


def day_by_id(db: Session, day_id: int, *, lock: bool = False) -> ConsultationDay | None:
    """Avec `lock`, une seule action à la fois peut modifier la file de cette journée."""
    if lock:
        db.execute(select(ConsultationDay.id).where(ConsultationDay.id == day_id).with_for_update())
    return db.scalar(
        select(ConsultationDay)
        .where(ConsultationDay.id == day_id)
        .options(*DAY_LOAD)
        .execution_options(populate_existing=lock)
    )


def lock_doctor(db: Session, doctor_id: int) -> None:
    """Prendre une heure et préparer une journée : une seule demande à la fois par médecin."""
    query = select(StaffProfile.user_id).where(StaffProfile.user_id == doctor_id)
    db.execute(query.with_for_update())


def week_hours(db: Session, doctor_ids: Iterable[int]) -> list[WeekHours]:
    query = select(WeekHours).where(WeekHours.doctor_id.in_(list(doctor_ids)))
    return list(db.scalars(query.order_by(WeekHours.weekday)))


def exceptions(
    db: Session, doctor_ids: Iterable[int], first: date, last: date
) -> list[DayException]:
    return list(
        db.scalars(
            select(DayException)
            .where(
                DayException.doctor_id.in_(list(doctor_ids)), DayException.day.between(first, last)
            )
            .options(joinedload(DayException.asked_by))
        )
    )


def days_between(
    db: Session, doctor_ids: Iterable[int], first: date, last: date
) -> list[ConsultationDay]:
    """Journées préparées, ouvertes ou closes."""
    return list(
        db.scalars(
            select(ConsultationDay)
            .where(
                ConsultationDay.doctor_id.in_(list(doctor_ids)),
                ConsultationDay.day.between(first, last),
            )
            .options(*DAY_LOAD)
            .order_by(ConsultationDay.id)
        )
    )


def open_days(db: Session, doctor_ids: Iterable[int] | None = None) -> list[ConsultationDay]:
    """Journées ouvertes par la secrétaire. Celles seulement préparées n'y sont pas."""
    query = (
        select(ConsultationDay)
        .join(ConsultationDay.doctor)
        .where(ConsultationDay.closed_at.is_(None), ConsultationDay.opened_at.is_not(None))
        .options(*DAY_LOAD)
        .order_by(ConsultationDay.starts_at)
    )
    if doctor_ids is not None:
        query = query.where(ConsultationDay.doctor_id.in_(list(doctor_ids)))
    return list(db.scalars(query))


def days_since(db: Session, doctor_ids: Iterable[int], since: date) -> list[ConsultationDay]:
    return list(
        db.scalars(
            select(ConsultationDay)
            .where(
                ConsultationDay.doctor_id.in_(list(doctor_ids)),
                ConsultationDay.day >= since,
                ConsultationDay.opened_at.is_not(None),
            )
            .options(*DAY_LOAD)
            .order_by(ConsultationDay.starts_at)
        )
    )


def tickets_of_days(db: Session, day_ids: Iterable[int]) -> list[Ticket]:
    return list(
        db.scalars(
            select(Ticket)
            .where(Ticket.day_id.in_(list(day_ids)))
            .options(*TICKET_LOAD)
            .order_by(Ticket.number)
        )
    )


def _with_day(query: Select) -> Select:
    day = joinedload(Ticket.day).joinedload(ConsultationDay.doctor)
    return query.options(
        *TICKET_LOAD,
        selectinload(Ticket.files),
        day.joinedload(StaffProfile.user),
        day.joinedload(StaffProfile.practice).joinedload(Practice.commune),
    )


def ticket_by_id(db: Session, ticket_id: int) -> Ticket | None:
    return db.scalar(_with_day(select(Ticket).where(Ticket.id == ticket_id)))


def ticket_by_code(db: Session, code: str) -> Ticket | None:
    return db.scalar(_with_day(select(Ticket).where(Ticket.code == code)))


def tickets_of_patient(db: Session, patient_id: int, limit: int, offset: int) -> list[Ticket]:
    query = select(Ticket).where(Ticket.patient_id == patient_id)
    query = query.order_by(Ticket.state.in_(FINAL), Ticket.created_at.desc())
    return list(db.scalars(_with_day(query).limit(limit).offset(offset)))


def exchanges_of_day(db: Session, day_id: int) -> list[Exchange]:
    return list(db.scalars(select(Exchange).where(Exchange.day_id == day_id).order_by(Exchange.id)))


def exchange_counts(db: Session, day_ids: Iterable[int]) -> tuple[int, int]:
    """Questions posées aux patients, et nombre de oui."""
    yes = func.count().filter(Exchange.status == ExchangeStatus.ACCEPTE)
    row = db.execute(
        select(func.count(), yes).where(
            Exchange.day_id.in_(list(day_ids)), Exchange.status != ExchangeStatus.ANNULE
        )
    ).one()
    return row[0], row[1]


def known_before(
    db: Session, doctor_ids: Iterable[int], patient_ids: Iterable[int], day: date
) -> set[int]:
    """Parmi ces patients, ceux déjà reçus avant ce jour."""
    return set(
        db.scalars(
            select(Ticket.patient_id)
            .join(Ticket.day)
            .where(
                ConsultationDay.doctor_id.in_(list(doctor_ids)),
                ConsultationDay.day < day,
                Ticket.patient_id.in_(list(patient_ids)),
                Ticket.state == TicketState.TERMINE,
            )
        )
    )


def events_of_ticket(db: Session, ticket_id: int) -> list[tuple[TicketEvent, str | None]]:
    rows = db.execute(
        select(TicketEvent, User.full_name)
        .outerjoin(User, User.id == TicketEvent.actor_id)
        .where(TicketEvent.ticket_id == ticket_id)
        .order_by(TicketEvent.id)
    )
    return [(event, name) for event, name in rows]


def attendance(
    db: Session, practice_id: int, patient_ids: Iterable[int], since: datetime
) -> dict[int, tuple[int, int]]:
    """Visites honorées et absences non excusées de chaque patient, dans ce cabinet seulement."""
    honoured = func.count().filter(Ticket.state == TicketState.TERMINE)
    missed = func.count().filter(
        Ticket.state == TicketState.ABSENT, Ticket.absence_excused.is_(False)
    )
    rows = db.execute(
        select(Ticket.patient_id, honoured, missed)
        .join(Ticket.day)
        .join(ConsultationDay.doctor)
        .where(
            StaffProfile.practice_id == practice_id,
            Ticket.patient_id.in_(list(patient_ids)),
            Ticket.created_at >= since,
        )
        .group_by(Ticket.patient_id)
    )
    return {pid: (h, m) for pid, h, m in rows}


def practice_attendance(db: Session, practice_id: int, since: datetime) -> tuple[int, int]:
    """Tous patients confondus : visites honorées et absences non excusées de ce cabinet."""
    row = db.execute(
        select(
            func.count().filter(Ticket.state == TicketState.TERMINE),
            func.count().filter(
                Ticket.state == TicketState.ABSENT, Ticket.absence_excused.is_(False)
            ),
        )
        .join(Ticket.day)
        .join(ConsultationDay.doctor)
        .where(StaffProfile.practice_id == practice_id, Ticket.created_at >= since)
    ).one()
    return row[0], row[1]


def patients_of(
    db: Session, doctor_ids: Iterable[int], since: datetime, search: str, limit: int, offset: int
) -> list[tuple[User, int, int, datetime | None]]:
    """Seulement les patients qui ont déjà pris un ticket chez ces médecins."""
    honoured = func.count().filter(Ticket.state == TicketState.TERMINE, Ticket.created_at >= since)
    missed = func.count().filter(
        Ticket.state == TicketState.ABSENT,
        Ticket.absence_excused.is_(False),
        Ticket.created_at >= since,
    )
    totals = (
        select(
            Ticket.patient_id.label("pid"),
            honoured.label("honoured"),
            missed.label("missed"),
            func.max(Ticket.finished_at).filter(Ticket.state == TicketState.TERMINE).label("last"),
        )
        .join(Ticket.day)
        .where(ConsultationDay.doctor_id.in_(list(doctor_ids)), Ticket.patient_id.is_not(None))
        .group_by(Ticket.patient_id)
        .subquery()
    )
    query = (
        select(User, totals.c.honoured, totals.c.missed, totals.c.last)
        .join(totals, totals.c.pid == User.id)
        .options(joinedload(User.patient).joinedload(PatientProfile.commune))
        .order_by(User.full_name, User.id)
        .limit(limit)
        .offset(offset)
    )
    if search:
        query = query.where(
            or_(
                User.full_name.icontains(search, autoescape=True),
                User.phone.contains(search, autoescape=True),
            )
        )
    return [tuple(row) for row in db.execute(query)]


def is_patient_of(db: Session, doctor_ids: Iterable[int], patient_id: int) -> bool:
    return bool(
        db.scalar(
            select(Ticket.id)
            .join(Ticket.day)
            .where(ConsultationDay.doctor_id.in_(list(doctor_ids)), Ticket.patient_id == patient_id)
            .limit(1)
        )
    )


def open_tickets(db: Session, patient_id: int, today: date) -> list[Ticket]:
    """Tickets en cours, chez tous les médecins. Une journée oubliée la veille ne compte plus."""
    query = (
        select(Ticket)
        .join(Ticket.day)
        .where(
            ConsultationDay.closed_at.is_(None),
            ConsultationDay.day >= today,
            Ticket.patient_id == patient_id,
            Ticket.state.not_in(FINAL),
        )
        .order_by(Ticket.planned_at)
    )
    return list(db.scalars(query))


def closed_tickets(db: Session, doctor_id: int, day: date) -> list[Ticket]:
    """Dernier ticket perdu par chaque patient à cause d'une fermeture de ce jour."""
    query = (
        select(Ticket)
        .join(Ticket.day)
        .where(
            ConsultationDay.doctor_id == doctor_id,
            ConsultationDay.day == day,
            Ticket.patient_id.is_not(None),
            Ticket.absence_reason == AbsenceReason.JOURNEE_CLOTUREE,
        )
        .order_by(Ticket.id)
    )
    return list({t.patient_id: t for t in db.scalars(query)}.values())


def visits(db: Session, doctor_ids: Iterable[int], patient_id: int, limit: int) -> list[Ticket]:
    """Tous les tickets d'un patient chez ces médecins, du plus récent au plus ancien."""
    query = (
        select(Ticket)
        .join(Ticket.day)
        .where(ConsultationDay.doctor_id.in_(list(doctor_ids)), Ticket.patient_id == patient_id)
        .order_by(Ticket.created_at.desc())
        .limit(limit)
    )
    return list(db.scalars(_with_day(query)))


def notifications(db: Session, user_id: int, limit: int) -> list[Notification]:
    return list(
        db.scalars(
            select(Notification)
            .where(Notification.user_id == user_id)
            .order_by(Notification.id.desc())
            .limit(limit)
        )
    )


def mark_read(db: Session, user_id: int, ids: list[int] | None, now: datetime) -> None:
    """Toutes les siennes, ou seulement celles qu'il a ouvertes."""
    unread = update(Notification).where(
        Notification.user_id == user_id, Notification.read_at.is_(None)
    )
    if ids is not None:
        unread = unread.where(Notification.id.in_(ids))
    db.execute(unread.values(read_at=now))
    db.commit()


def tickets_already_notified(
    db: Session, ticket_ids: list[int], kind: NotificationKind
) -> set[int]:
    return set(
        db.scalars(
            select(Notification.ticket_id).where(
                Notification.ticket_id.in_(ticket_ids), Notification.kind == kind
            )
        )
    )


def known_distances(
    db: Session, destination_id: int, origin_ids: Iterable[int]
) -> dict[int, float]:
    rows = db.execute(
        select(TravelCache.origin_id, TravelCache.km).where(
            TravelCache.destination_id == destination_id,
            TravelCache.origin_id.in_(list(origin_ids)),
        )
    )
    return {origin: km for origin, km in rows}
