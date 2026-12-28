"""Travail du cabinet autour de la file : journées, accueil, patients."""

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.domain import conditions as rules
from app.domain import symptoms
from app.domain.enums import AbsenceReason, Role, TicketState
from app.errors import AppError, forbidden, not_found
from app.models import StaffProfile, Ticket, User
from app.repositories import queries
from app.schemas import (
    BookingIn,
    ClosingIn,
    DayAdviceIn,
    DayAdviceOut,
    DayConditions,
    DayIn,
    DayOut,
    PatientOut,
    PatientRecordOut,
    VisitOut,
    WalkInIn,
    WeekOut,
)
from app.services import agenda, files, queue
from app.services.state import (
    ALGIERS,
    age_of,
    check_day_access,
    doctor_ids,
    severity_of,
)
from app.services.views import HISTORY, conditions_of, day_out, weather_out, week_out

MAX_VISITS = 100


def open_days(db: Session, staff: User) -> list[DayOut]:
    return [day_out(d) for d in queries.open_days(db, doctor_ids(db, staff))]


def _doctor(db: Session, staff: User, doctor_id: int | None) -> StaffProfile:
    """Le médecin de la journée, si cette personne travaille avec lui."""
    if doctor_id is None and staff.role is Role.MEDECIN:
        doctor_id = staff.id
    if doctor_id is None:
        raise AppError(422, "DOCTOR_REQUIRED", "Choisissez le médecin de cette journée.")
    if doctor_id not in doctor_ids(db, staff):
        raise forbidden("Vous n'ouvrez que les journées de vos médecins.")
    return queries.doctors(db, [doctor_id])[0]


def advice(db: Session, staff: User, data: DayAdviceIn, now: datetime) -> DayAdviceOut:
    """Propose la météo et la période, puis chiffre l'effet des conditions choisies."""
    doctor = _doctor(db, staff, data.doctor_id)
    weather = weather_out(db, doctor.practice.commune, now)
    day = data.starts_at.astimezone(ALGIERS).date()
    suggested = rules.Conditions(period=rules.period_of(day))
    if weather:
        suggested = rules.Conditions(weather=weather.weather, period=suggested.period)
    chosen = conditions_of(data.conditions.model_dump()) if data.conditions else suggested
    factor = rules.duration_factor(chosen)
    control, consultation = (rules.adjusted(m, factor) for m in agenda.durations(doctor))
    travel, duration = rules.effects(chosen)
    places = None
    if data.ends_at and data.ends_at > data.starts_at:
        pause = timedelta(minutes=data.pause_minutes)
        places = rules.capacity(data.starts_at, data.ends_at, pause, control, consultation)
    return DayAdviceOut(
        weather=weather,
        suggested=DayConditions.model_validate(suggested),
        travel_effects=travel,
        duration_effects=duration,
        control_minutes=control,
        consultation_minutes=consultation,
        max_tickets=places,
    )


def open_day(db: Session, staff: User, data: DayIn, now: datetime) -> DayOut:
    doctor = _doctor(db, staff, data.doctor_id)
    if not now - timedelta(hours=12) <= data.starts_at <= now + timedelta(hours=24):
        raise AppError(422, "INVALID_START", "L'heure de début doit être proche d'aujourd'hui.")
    queue.check_hours(data.starts_at, data.ends_at, data.pause_at)
    control, consultation = agenda.durations(doctor)
    fields = dict(
        starts_at=data.starts_at,
        control_minutes=data.control_minutes or control,
        consultation_minutes=data.consultation_minutes or consultation,
        emergency_minutes=data.emergency_minutes,
        max_tickets=data.max_tickets,
        ends_at=data.ends_at,
        pause_at=data.pause_at,
        pause_minutes=data.pause_minutes,
        seats=data.seats,
        note=data.note or None,
        conditions=data.conditions.model_dump(mode="json"),
    )
    day = data.starts_at.astimezone(ALGIERS).date()
    state = queue.open_day(db, doctor, staff, day, fields, now)
    files.purge(db, now)
    return day_out(queries.day_by_id(db, state.day.id))


def close_date(db: Session, staff: User, doctor_id: int, data: ClosingIn, now: datetime) -> WeekOut:
    """Fermeture exceptionnelle : chaque patient de ce jour est prévenu."""
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    prepared = agenda.week(db, doctor, now).days.get(data.day)
    agenda.close_date(db, doctor, staff, data.day, now)
    if prepared is not None:
        queue.close_day(db, prepared.id, staff, data.force, now)
    db.commit()
    return week_out(agenda.week(db, doctor, now))


def add_ticket(db: Session, day_id: int, staff: User, data: WalkInIn, now: datetime) -> Ticket:
    """Une personne au comptoir : elle prend le premier trou assez grand."""
    _, ticket = queue.add_at_desk(
        db,
        day_id,
        staff,
        now,
        arrived=data.arrived,
        immediate=data.immediate,
        **_who_and_why(db, staff, data),
    )
    return ticket


def book(db: Session, doctor_id: int, staff: User, data: BookingIn, now: datetime) -> Ticket:
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    return queue.book_at_desk(db, doctor, staff, data.at, now, **_who_and_why(db, staff, data))


def _who_and_why(db: Session, staff: User, data: WalkInIn) -> dict:
    queue.check_symptoms(data.symptoms)
    if data.patient_id is not None:
        patient = queries.user_by_id(db, data.patient_id)
        # Même réponse si le compte n'existe pas : on ne révèle pas les patients d'ailleurs.
        if patient is None or not queries.is_patient_of(db, doctor_ids(db, staff), patient.id):
            raise not_found("PATIENT", "Ce patient n'est pas connu de votre cabinet.")
        name, phone = patient.full_name, patient.phone
    elif data.patient_name:
        name, phone = data.patient_name, data.patient_phone
    else:
        raise AppError(422, "PATIENT_REQUIRED", "Indiquez le nom du patient.")
    return {
        "patient_id": data.patient_id,
        "patient_name": name,
        "patient_phone": phone,
        "motif": data.motif,
        "description": data.description or None,
        "symptoms": data.symptoms,
        "intensity": data.intensity,
    }


def ticket_by_code(db: Session, code: str, staff: User) -> Ticket:
    ticket = queries.ticket_by_code(db, code)
    if ticket is None:
        raise not_found("TICKET", "Ce QR code ne correspond à aucun ticket.")
    check_day_access(db, ticket.day, staff)
    return ticket


def patients(
    db: Session, staff: User, search: str, limit: int, offset: int, now: datetime
) -> list[PatientOut]:
    since = now - HISTORY
    rows = queries.patients_of(db, doctor_ids(db, staff), since, search, limit, offset)
    return [
        PatientOut(
            id=u.id,
            full_name=u.full_name,
            phone=u.phone,
            commune=u.patient.commune if u.patient else None,
            honoured_visits=honoured,
            missed_visits=missed,
            last_visit_at=last,
            photo_at=u.photo_at,
        )
        for u, honoured, missed, last in rows
    ]


def _minutes(start: datetime | None, end: datetime | None) -> int | None:
    return round((end - start).total_seconds() / 60) if start and end else None


def record(db: Session, staff: User, patient_id: int, now: datetime) -> PatientRecordOut:
    """Tout l'historique d'un patient, chez les médecins de cette personne seulement."""
    tickets = queries.visits(db, doctor_ids(db, staff), patient_id, MAX_VISITS)
    if not tickets:
        raise not_found("PATIENT", "Ce patient n'est pas connu de votre cabinet.")
    user = queries.user_by_id(db, patient_id)
    served = [t for t in tickets if t.state is TicketState.TERMINE]
    missed = [
        t
        for t in tickets
        if t.absence_reason is AbsenceReason.NON_PRESENTE and not t.absence_excused
    ]
    absent = [t for t in tickets if t.state is TicketState.ABSENT]
    lengths = [m for t in served if (m := _minutes(t.started_at, t.finished_at)) is not None]
    visits = []
    for t in tickets:
        severity = severity_of(t)
        visits.append(
            VisitOut(
                ticket_id=t.id,
                doctor_name=t.day.doctor.user.full_name,
                motif=t.motif,
                urgency=t.urgency,
                state=t.state,
                absence_reason=t.absence_reason,
                absence_excused=t.absence_excused,
                description=t.description,
                symptoms=symptoms.chosen(t.symptoms),
                severity=severity.level if severity else None,
                created_at=t.created_at,
                wait_minutes=_minutes(t.arrived_at, t.started_at),
                consultation_minutes=_minutes(t.started_at, t.finished_at),
                file_count=len(t.files),
            )
        )
    return PatientRecordOut(
        id=user.id,
        full_name=user.full_name,
        phone=user.phone,
        photo_at=user.photo_at,
        commune=user.patient.commune if user.patient else None,
        age=age_of(user, now.astimezone(ALGIERS).date()),
        first_visit_at=served[-1].finished_at if served else None,
        last_visit_at=served[0].finished_at if served else None,
        honoured_visits=len(served),
        missed_visits=len(missed),
        excused_visits=len(absent) - len(missed),
        average_consultation_minutes=round(sum(lengths) / len(lengths)) if lengths else None,
        visits=visits,
    )
