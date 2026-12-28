"""La semaine d'un médecin : jours ouverts, heures libres, ouverture d'un vendredi, fermeture.

Une journée à venir n'est écrite en base qu'au premier ticket : elle est alors « préparée ».
La secrétaire l'ouvre le jour même.
"""

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from sqlalchemy.orm import Session

from app.domain import agenda as rules
from app.domain.enums import (
    DayStatus,
    ExceptionKind,
    LinkStatus,
    NotificationKind,
    TicketState,
)
from app.errors import AppError, conflict, forbidden, not_found
from app.models import ConsultationDay, DayException, StaffProfile, Ticket, User, WeekHours
from app.repositories import queries
from app.services import notify
from app.services.state import ALGIERS, QueueState, doctor_ids, load

MAX_TICKETS = 40


@dataclass(frozen=True)
class Hours:
    opens: time
    closes: time
    pause_at: time | None = None
    pause_minutes: int | None = None


@dataclass
class Week:
    doctor: StaffProfile
    now: datetime
    hours: dict[int, Hours] = field(default_factory=dict)
    exceptions: dict[date, DayException] = field(default_factory=dict)
    days: dict[date, ConsultationDay] = field(default_factory=dict)
    finished: set[date] = field(default_factory=set)
    tickets: dict[int, list[Ticket]] = field(default_factory=dict)

    @property
    def dates(self) -> list[date]:
        today = self.now.astimezone(ALGIERS).date()
        return [today + timedelta(days=n) for n in range(rules.WINDOW + 1)]

    def hours_on(self, day: date) -> Hours | None:
        """Heures d'une date, ou None si le cabinet est fermé."""
        special = self.exceptions.get(day)
        if special and special.kind is ExceptionKind.FERMETURE:
            return None
        if special and special.status is LinkStatus.ACCEPTE:
            return Hours(special.opens, special.closes)
        return None if day.weekday() in rules.WEEKEND else self.hours.get(day.weekday())

    def state_on(self, day: date) -> QueueState | None:
        """La file de cette date, même vide. None : fermé."""
        known = self.days.get(day)
        if known is None or known.opened_at is None:
            hours = self.hours_on(day)
            if hours is None or day in self.finished:
                return None
            known = known or blank_day(self.doctor, day, hours)
        return QueueState(known, self.tickets.get(known.id, []), self.now)

    @property
    def published(self) -> bool:
        return any(self.state_on(d) for d in self.dates)


def _at(day: date, moment: time) -> datetime:
    return datetime.combine(day, moment, tzinfo=ALGIERS)


def durations(doctor: StaffProfile) -> tuple[int, int]:
    s = doctor.specialty
    return (s.control_minutes, s.consultation_minutes) if s else (10, 20)


def _times(day: date, hours: Hours) -> dict:
    return {
        "starts_at": _at(day, hours.opens),
        "ends_at": _at(day, hours.closes),
        "pause_at": _at(day, hours.pause_at) if hours.pause_at else None,
        "pause_minutes": hours.pause_minutes,
    }


def blank_day(doctor: StaffProfile, day: date, hours: Hours) -> ConsultationDay:
    control, consultation = durations(doctor)
    return ConsultationDay(
        doctor_id=doctor.user_id,
        day=day,
        control_minutes=control,
        consultation_minutes=consultation,
        emergency_minutes=20,
        max_tickets=MAX_TICKETS,
        conditions={},
        **_times(day, hours),
    )


def weeks(db: Session, doctors: Iterable[StaffProfile], now: datetime) -> dict[int, Week]:
    """Tout en quatre lectures, quel que soit le nombre de médecins."""
    result = {d.user_id: Week(d, now) for d in doctors}
    today = now.astimezone(ALGIERS).date()
    last = today + timedelta(days=rules.WINDOW)
    for h in queries.week_hours(db, result):
        hours = Hours(h.opens, h.closes, h.pause_at, h.pause_minutes)
        result[h.doctor_id].hours[h.weekday] = hours
    for x in queries.exceptions(db, result, today, last):
        result[x.doctor_id].exceptions[x.day] = x
    live = {}
    for d in queries.days_between(db, result, today, last):
        if d.closed_at is None:
            result[d.doctor_id].days[d.day] = live[d.id] = d
        elif d.opened_at is not None:
            result[d.doctor_id].finished.add(d.day)
    for t in queries.tickets_of_days(db, live):
        result[live[t.day_id].doctor_id].tickets.setdefault(t.day_id, []).append(t)
    return result


def doctor(db: Session, doctor_id: int) -> StaffProfile:
    found = queries.doctors(db, [doctor_id])
    if not found:
        raise not_found("DOCTOR", "Ce médecin n'existe pas.")
    return found[0]


def staff_doctor(db: Session, staff: User, doctor_id: int) -> StaffProfile:
    if doctor_id not in doctor_ids(db, staff):
        raise forbidden("Vous ne travaillez pas avec ce médecin.")
    return doctor(db, doctor_id)


def week(db: Session, doctor: StaffProfile, now: datetime) -> Week:
    return weeks(db, [doctor], now)[doctor.user_id]


# --- Prendre une heure


def _locked_week(db: Session, doctor: StaffProfile, now: datetime) -> Week:
    queries.lock_doctor(db, doctor.user_id)
    db.expire_all()  # relu après le verrou : une autre demande a pu passer avant
    return week(db, queries.doctors(db, [doctor.user_id])[0], now)


def lock_day(db: Session, doctor: StaffProfile, at: datetime, now: datetime) -> QueueState:
    """La journée qui contient cette heure, verrouillée. Elle est préparée si besoin."""
    day = at.astimezone(ALGIERS).date()
    known = _locked_week(db, doctor, now)
    state = known.state_on(day) if day in known.dates else None
    if state is None:
        raise conflict("DAY_CLOSED", "Le cabinet est fermé ce jour-là.")
    return _saved(db, state, now)


def _saved(db: Session, state: QueueState, now: datetime) -> QueueState:
    if state.day.id is None:
        db.add(state.day)
        db.flush()
    return load(db, state.day.id, now, lock=True)


def day_to_open(db: Session, doctor: StaffProfile, day: date, now: datetime) -> QueueState:
    """Pour l'ouverture par la secrétaire, qui donne ensuite les vraies heures."""
    known = _locked_week(db, doctor, now)
    special = known.exceptions.get(day)
    allowed = special is not None and special.status is LinkStatus.ACCEPTE
    if day.weekday() in rules.WEEKEND and not (allowed and special.kind is ExceptionKind.OUVERTURE):
        raise conflict("WEEKEND_CLOSED", "Demandez d'abord l'accord du médecin pour ce jour.")
    if special and special.kind is ExceptionKind.FERMETURE:
        db.delete(special)  # le cabinet travaille finalement ce jour-là
    if day in known.days:
        return load(db, known.days[day].id, now, lock=True)
    return _saved(db, QueueState(blank_day(doctor, day, Hours(time(8), time(16))), [], now), now)


def tell_reopened(db: Session, doctor_id: int, day: date, now: datetime) -> None:
    """Prévenus de la fermeture, les patients le sont aussi de la réouverture."""
    today = now.astimezone(ALGIERS).date()
    for t in queries.closed_tickets(db, doctor_id, day):
        held = queries.open_tickets(db, t.patient_id, today)
        if not any(x.day.doctor_id == doctor_id and x.day.day == day for x in held):
            notify.patient(db, t, NotificationKind.JOURNEE_ROUVERTE, now, day=day.isoformat())


# --- Régler la semaine


def set_hours(db: Session, doctor: StaffProfile, hours: dict[int, Hours], now: datetime) -> Week:
    """Les tickets déjà pris gardent leur heure : un jour qui en a ne peut pas être retiré."""
    known = _locked_week(db, doctor, now)
    for day, row in known.days.items():
        if row.opened_at is not None or day in known.exceptions:
            continue
        new = hours.get(day.weekday())
        waiting = [t for t in known.tickets.get(row.id, []) if t.state is TicketState.EN_ATTENTE]
        if new is None and waiting:
            raise conflict("DAY_HAS_PATIENTS", f"Des patients ont déjà pris une heure le {day}.")
        if new:
            times = _times(day, new)
            end = timedelta(0)
            for t in waiting:
                end = t.planned_at + timedelta(minutes=t.duration_minutes)
                if t.planned_at < times["starts_at"] or end > times["ends_at"]:
                    raise conflict(
                        "DAY_HAS_PATIENTS", f"Un patient a une heure en dehors, le {day}."
                    )
            for name, value in times.items():
                setattr(row, name, value)
    for old in queries.week_hours(db, [doctor.user_id]):
        db.delete(old)
    db.flush()
    for weekday, h in hours.items():
        db.add(
            WeekHours(
                doctor_id=doctor.user_id,
                weekday=weekday,
                opens=h.opens,
                closes=h.closes,
                pause_at=h.pause_at,
                pause_minutes=h.pause_minutes,
            )
        )
    db.commit()
    return week(db, doctor, now)


def _in_window(known: Week, day: date) -> None:
    if day not in known.dates:
        raise AppError(422, "INVALID_DAY", "Choisissez un jour de la semaine qui vient.")


def ask_opening(
    db: Session,
    doctor: StaffProfile,
    secretary: User,
    day: date,
    hours: Hours,
    now: datetime,
) -> Week:
    """Vendredi ou samedi : la secrétaire demande, le médecin décide."""
    known = _locked_week(db, doctor, now)
    _in_window(known, day)
    if day.weekday() not in rules.WEEKEND:
        raise AppError(422, "NOT_WEEKEND", "Ce jour se règle dans la semaine habituelle.")
    if _at(day, hours.closes) <= now:
        raise AppError(422, "INVALID_END", "Cette heure est déjà passée.")
    if known.state_on(day):
        raise conflict("DAY_ALREADY_OPEN", "Ce jour est déjà ouvert.")
    special = known.exceptions.get(day)
    if special and special.status is LinkStatus.EN_ATTENTE:
        raise conflict("OPENING_ASKED", "Une demande attend déjà la réponse du médecin.")
    if special is None:
        special = DayException(doctor_id=doctor.user_id, day=day)
    special.kind, special.status = ExceptionKind.OUVERTURE, LinkStatus.EN_ATTENTE
    special.opens, special.closes = hours.opens, hours.closes
    special.asked_by_id, special.created_at, special.answered_at = secretary.id, now, None
    db.add(special)
    db.flush()
    notify.person(
        db,
        doctor.user_id,
        NotificationKind.OUVERTURE_DEMANDE,
        now,
        name=secretary.full_name,
        opening_id=special.id,
        **_told(special),
    )
    db.commit()
    return week(db, doctor, now)


def _told(special: DayException) -> dict:
    return {
        "day": special.day.isoformat(),
        "opens": f"{special.opens:%H:%M}",
        "closes": f"{special.closes:%H:%M}",
    }


def answer_opening(db: Session, doctor: User, opening_id: int, accept: bool, now: datetime) -> Week:
    profile = doctor.staff
    queries.lock_doctor(db, doctor.id)
    special = db.get(DayException, opening_id, populate_existing=True)
    if special is None or special.doctor_id != doctor.id:
        raise not_found("OPENING", "Cette demande n'existe plus.")
    if special.status is not LinkStatus.EN_ATTENTE:
        raise conflict("OPENING_ANSWERED", "Vous avez déjà répondu à cette demande.")
    if _at(special.day, special.closes) <= now:
        raise conflict("OPENING_OVER", "Ce jour est déjà passé.")
    special.status = LinkStatus.ACCEPTE if accept else LinkStatus.REFUSE
    special.answered_at = now
    kind = NotificationKind.OUVERTURE_ACCEPTEE if accept else NotificationKind.OUVERTURE_REFUSEE
    for user_id in queries.secretaries_of(db, doctor.id):
        notify.person(db, user_id, kind, now, name=doctor.full_name, **_told(special))
    if accept:
        tell_reopened(db, doctor.id, special.day, now)
    db.commit()
    return week(db, profile, now)


def close_date(db: Session, doctor: StaffProfile, staff: User, day: date, now: datetime) -> None:
    """Fermeture exceptionnelle. Les patients de ce jour sont traités par `queue.close_day`."""
    known = _locked_week(db, doctor, now)
    _in_window(known, day)
    if known.state_on(day) is None:
        raise conflict("DAY_CLOSED", "Le cabinet est déjà fermé ce jour-là.")
    if day in known.days and known.days[day].opened_at is not None:
        raise conflict("DAY_ALREADY_OPEN", "Cette journée est ouverte : clôturez-la dans la file.")
    special = known.exceptions.get(day)
    if special is None:
        special = DayException(doctor_id=doctor.user_id, day=day)
    special.kind, special.status = ExceptionKind.FERMETURE, LinkStatus.ACCEPTE
    special.opens = special.closes = None
    special.asked_by_id, special.created_at, special.answered_at = staff.id, now, now
    db.add(special)
    db.flush()


def forget(db: Session, doctor: StaffProfile, day: date, now: datetime) -> Week:
    """Retire une demande sans réponse ou un refus, ou annule une fermeture."""
    known = _locked_week(db, doctor, now)
    special = known.exceptions.get(day)
    if special is None:
        raise not_found("OPENING", "Rien à annuler pour ce jour.")
    if special.kind is ExceptionKind.OUVERTURE and special.status is LinkStatus.ACCEPTE:
        raise conflict("OPENING_ANSWERED", "Le médecin a accepté : fermez plutôt ce jour.")
    del known.exceptions[day]
    state = known.state_on(day)
    if special.kind is ExceptionKind.FERMETURE and state and state.closes_at > now:
        tell_reopened(db, doctor.user_id, day, now)
    db.delete(special)
    db.commit()
    return week(db, doctor, now)


# --- Lire la semaine


def status_of(known: Week, day: date, free: int, *, staff: bool) -> DayStatus:
    if known.state_on(day) is None:
        special = known.exceptions.get(day)
        asked = special is not None and special.status is LinkStatus.EN_ATTENTE
        return DayStatus.DEMANDE if asked and staff else DayStatus.FERME
    return DayStatus.OUVERT if free else DayStatus.COMPLET
