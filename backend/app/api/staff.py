from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import Db, Doctor, Now, Secretary, Staff, errors
from app.domain.enums import Role
from app.errors import forbidden
from app.repositories import queries
from app.schemas import (
    AgendaOut,
    AnswerIn,
    ArrivalIn,
    BookingIn,
    CheckInIn,
    CloseIn,
    ClosingIn,
    DayAdviceIn,
    DayAdviceOut,
    DayIn,
    DayOut,
    DayPatch,
    DelayIn,
    DirectoryDoctor,
    DurationIn,
    IdentityIn,
    LinkIn,
    LinkOut,
    MessageIn,
    OpeningIn,
    PatientOut,
    PatientRecordOut,
    PracticeStatsOut,
    QueueOut,
    ReasonIn,
    SignalIn,
    StaffMember,
    StatsOut,
    TicketDetailOut,
    TransitionIn,
    UrgencyIn,
    WalkInIn,
    WeekIn,
    WeekOut,
)
from app.services import agenda, desk, files, queue, stats, team, views
from app.services.state import doctor_ids, load_for_staff, ticket_for_staff

router = APIRouter(prefix="/staff", tags=["cabinet"])
ACTION = errors(401, 403, 404, 409, 422)


@router.get("/doctors", responses=errors(401, 403))
def my_doctors(staff: Staff, db: Db) -> list[StaffMember]:
    """Médecins avec qui cette personne travaille. Pour un médecin : lui-même."""
    return [views.staff_member(d) for d in queries.doctors(db, doctor_ids(db, staff))]


@router.get("/directory", responses=errors(401, 403))
def directory(
    staff: Secretary, db: Db, search: Annotated[str, Query(max_length=80)] = ""
) -> list[DirectoryDoctor]:
    """Tous les médecins inscrits, pour qu'une secrétaire retrouve le sien."""
    return team.directory(db, staff, search)


@router.get("/links", responses=errors(401, 403))
def list_links(staff: Staff, db: Db) -> list[LinkOut]:
    return team.links(db, staff)


@router.post("/links", status_code=status.HTTP_201_CREATED, responses=ACTION)
def ask_link(data: LinkIn, staff: Secretary, db: Db, now: Now) -> list[LinkOut]:
    """La secrétaire demande ; le médecin décide."""
    return team.ask(db, staff, data.doctor_id, now)


@router.put("/links/{link_id}", responses=ACTION)
def answer_link(link_id: int, data: AnswerIn, staff: Doctor, db: Db, now: Now) -> list[LinkOut]:
    return team.answer(db, staff, link_id, data.accept, now)


@router.delete("/links/{link_id}", responses=errors(401, 403, 404))
def remove_link(link_id: int, staff: Staff, db: Db) -> list[LinkOut]:
    return team.remove(db, staff, link_id)


@router.post("/messages", status_code=status.HTTP_204_NO_CONTENT, responses=ACTION)
def send_message(data: MessageIn, staff: Staff, db: Db, now: Now) -> None:
    """Mot court entre le médecin et sa secrétaire."""
    team.message(db, staff, data.text, data.doctor_id, now)


@router.post("/day-advice", responses=ACTION)
def day_advice(data: DayAdviceIn, staff: Staff, db: Db, now: Now) -> DayAdviceOut:
    """Conditions proposées et leurs effets, avant d'ouvrir la journée. N'enregistre rien."""
    return desk.advice(db, staff, data, now)


@router.get("/days", responses=errors(401, 403))
def list_days(staff: Staff, db: Db) -> list[DayOut]:
    """Journées ouvertes que cette personne peut gérer."""
    return desk.open_days(db, staff)


@router.post(
    "/days", status_code=status.HTTP_201_CREATED, responses=errors(401, 403, 404, 409, 422)
)
def open_day(data: DayIn, staff: Secretary, db: Db, now: Now) -> DayOut:
    return desk.open_day(db, staff, data, now)


@router.get("/doctors/{doctor_id}/week", responses=errors(401, 403, 404))
def get_week(doctor_id: int, staff: Staff, db: Db, now: Now) -> WeekOut:
    """Semaine habituelle, et ce que deviennent les 8 prochains jours."""
    return views.week_out(agenda.week(db, agenda.staff_doctor(db, staff, doctor_id), now))


@router.put("/doctors/{doctor_id}/week", responses=ACTION)
def set_week(doctor_id: int, data: WeekIn, staff: Staff, db: Db, now: Now) -> WeekOut:
    hours = {
        h.weekday: agenda.Hours(h.opens, h.closes, h.pause_at, h.pause_minutes) for h in data.hours
    }
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    return views.week_out(agenda.set_hours(db, doctor, hours, now))


@router.post("/doctors/{doctor_id}/openings", status_code=status.HTTP_201_CREATED, responses=ACTION)
def ask_opening(doctor_id: int, data: OpeningIn, staff: Secretary, db: Db, now: Now) -> WeekOut:
    """Ouvrir un vendredi ou un samedi : rien ne change avant l'accord du médecin."""
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    hours = agenda.Hours(data.opens, data.closes)
    return views.week_out(agenda.ask_opening(db, doctor, staff, data.day, hours, now))


@router.put("/openings/{opening_id}", responses=ACTION)
def answer_opening(opening_id: int, data: AnswerIn, staff: Doctor, db: Db, now: Now) -> WeekOut:
    return views.week_out(agenda.answer_opening(db, staff, opening_id, data.accept, now))


@router.post("/doctors/{doctor_id}/closings", responses=ACTION)
def close_date(doctor_id: int, data: ClosingIn, staff: Secretary, db: Db, now: Now) -> WeekOut:
    """Fermer une date. Les patients qui avaient une heure sont prévenus."""
    return desk.close_date(db, staff, doctor_id, data, now)


@router.delete("/doctors/{doctor_id}/exceptions/{day}", responses=ACTION)
def forget_exception(doctor_id: int, day: date, staff: Secretary, db: Db, now: Now) -> WeekOut:
    """Retirer une demande d'ouverture, ou rouvrir un jour fermé à la main."""
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    return views.week_out(agenda.forget(db, doctor, day, now))


@router.post("/doctors/{doctor_id}/agenda", responses=ACTION)
def staff_agenda(doctor_id: int, data: ReasonIn, staff: Secretary, db: Db, now: Now) -> AgendaOut:
    """Heures libres, pour réserver au nom d'une personne au téléphone."""
    queue.check_symptoms(data.symptoms)
    doctor = agenda.staff_doctor(db, staff, doctor_id)
    return views.agenda_out(db, doctor, data, None, now)


@router.post("/doctors/{doctor_id}/tickets", status_code=status.HTTP_201_CREATED, responses=ACTION)
def book(doctor_id: int, data: BookingIn, staff: Secretary, db: Db, now: Now) -> TicketDetailOut:
    return _detail(db, desk.book(db, doctor_id, staff, data, now).id, staff, now)


@router.patch("/days/{day_id}", responses=ACTION)
def update_day(day_id: int, data: DayPatch, staff: Staff, db: Db, now: Now) -> QueueOut:
    if staff.role is Role.MEDECIN and data.model_fields_set & {"conditions", "seats"}:
        raise forbidden("La météo, les conditions et la salle sont tenues par la secrétaire.")
    # Vider une fin, une pause ou une note est permis ; vider une durée ne l'est pas.
    optional = {"ends_at", "pause_at", "pause_minutes", "seats", "note"}
    sent = data.model_dump(exclude_unset=True)
    changes = {k: v for k, v in sent.items() if v is not None or k in optional}
    if data.conditions is not None:
        changes["conditions"] = data.conditions.model_dump(mode="json")
    return views.queue_out(db, queue.update_day(db, day_id, staff, changes, now))


@router.post("/days/{day_id}/close", responses=ACTION)
def close_day(day_id: int, data: CloseIn, staff: Secretary, db: Db, now: Now) -> QueueOut:
    return views.queue_out(db, queue.close_day(db, day_id, staff, data.force, now))


@router.get("/days/{day_id}/queue", responses=errors(401, 403, 404))
def get_queue(day_id: int, staff: Staff, db: Db, now: Now) -> QueueOut:
    return views.queue_out(db, load_for_staff(db, day_id, staff, now))


@router.get("/days/{day_id}/stats", responses=errors(401, 403, 404))
def day_stats(day_id: int, staff: Staff, db: Db, now: Now) -> StatsOut:
    return stats.day_stats(load_for_staff(db, day_id, staff, now))


@router.put("/days/{day_id}/delay", responses=ACTION)
def report_delay(day_id: int, data: DelayIn, staff: Staff, db: Db, now: Now) -> QueueOut:
    return views.queue_out(
        db,
        queue.report_delay(
            db, day_id, staff, now, minutes=data.minutes, arrives_at=data.arrives_at
        ),
    )


@router.post("/days/{day_id}/signal", responses=ACTION)
def send_signal(day_id: int, data: SignalIn, staff: Doctor, db: Db, now: Now) -> QueueOut:
    """Le médecin prévient sa secrétaire : elle seule fait entrer et sortir les patients."""
    return views.queue_out(db, queue.send_signal(db, day_id, staff, data.signal, now))


@router.post("/days/{day_id}/call-next", responses=ACTION)
def call_next(day_id: int, staff: Secretary, db: Db, now: Now) -> QueueOut:
    """Appelle le premier patient présent. Refusé si un patient est déjà appelé.

    La file est tenue par la secrétaire : un médecin envoie un signal (`/signal`).
    """
    state, _ = queue.call_next(db, day_id, staff, now)
    return views.queue_out(db, state)


@router.post("/days/{day_id}/tickets", status_code=status.HTTP_201_CREATED, responses=ACTION)
def add_ticket(day_id: int, data: WalkInIn, staff: Secretary, db: Db, now: Now) -> TicketDetailOut:
    ticket = desk.add_ticket(db, day_id, staff, data, now)
    return _detail(db, ticket.id, staff, now)


@router.get("/tickets/by-code/{code}", responses=errors(401, 403, 404))
def scan(code: str, staff: Staff, db: Db, now: Now) -> TicketDetailOut:
    """Lecture d'un QR code : le code seul ne donne rien sans un compte du bon cabinet."""
    return views.ticket_detail(db, desk.ticket_by_code(db, code, staff), now)


@router.post("/tickets/check-in", responses=ACTION)
def check_in(data: CheckInIn, staff: Secretary, db: Db, now: Now) -> TicketDetailOut:
    """QR code lu : le patient est présent, et son ticket vérifié. Sans cela, il n'entre pas."""
    _, ticket = queue.check_in(db, data.code, data.ticket_id, staff, now)
    return _detail(db, ticket.id, staff, now)


@router.post("/tickets/{ticket_id}/identity", responses=ACTION)
def check_identity(
    ticket_id: int, data: IdentityIn, staff: Secretary, db: Db, now: Now
) -> TicketDetailOut:
    """Sans téléphone : la date de naissance lue sur la carte doit être celle du compte."""
    _, ticket = queue.check_identity(db, ticket_id, data.birth_date, staff, now)
    return _detail(db, ticket.id, staff, now)


@router.get("/tickets/{ticket_id}", responses=errors(401, 403, 404))
def ticket_detail(ticket_id: int, staff: Staff, db: Db, now: Now) -> TicketDetailOut:
    return _detail(db, ticket_id, staff, now)


@router.get(
    "/tickets/{ticket_id}/files/{file_id}",
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}, "image/*": {}}}, **errors(401, 403, 404)},
)
def read_file(ticket_id: int, file_id: int, staff: Staff, db: Db) -> Response:
    """Document joint par le patient : réservé au médecin de la journée."""
    file = files.for_doctor(ticket_for_staff(db, ticket_id, staff), file_id, staff)
    return Response(file.data, media_type=file.media_type)


@router.post("/tickets/{ticket_id}/transitions", responses=ACTION)
def transition(ticket_id: int, data: TransitionIn, staff: Secretary, db: Db, now: Now) -> QueueOut:
    state, _ = queue.transition(db, ticket_id, staff, data.to, data.excused, now)
    return views.queue_out(db, state)


@router.put("/tickets/{ticket_id}/arrival", responses=ACTION)
def set_arrival(ticket_id: int, data: ArrivalIn, staff: Secretary, db: Db, now: Now) -> QueueOut:
    state, _ = queue.set_arrival(db, ticket_id, staff, data.arrived, now)
    return views.queue_out(db, state)


@router.put("/tickets/{ticket_id}/urgency", responses=ACTION)
def decide_urgency(ticket_id: int, data: UrgencyIn, staff: Staff, db: Db, now: Now) -> QueueOut:
    """ACCORD demande leur avis aux patients de devant ; IMMEDIATE passe sans attendre."""
    state, _ = queue.decide_urgency(db, ticket_id, staff, data.decision, now)
    return views.queue_out(db, state)


@router.put("/exchanges/{exchange_id}", responses=ACTION)
def record_answer(exchange_id: int, data: AnswerIn, staff: Secretary, db: Db, now: Now) -> QueueOut:
    """Réponse donnée de vive voix, par un patient présent ou sans compte."""
    return views.queue_out(db, queue.record_answer(db, exchange_id, staff, data.accept, now))


@router.put("/tickets/{ticket_id}/duration", responses=ACTION)
def set_duration(ticket_id: int, data: DurationIn, staff: Staff, db: Db, now: Now) -> QueueOut:
    state, _ = queue.set_duration(db, ticket_id, staff, data.duration_minutes, now)
    return views.queue_out(db, state)


@router.post("/tickets/{ticket_id}/reissue", status_code=status.HTTP_201_CREATED, responses=ACTION)
def reissue(ticket_id: int, staff: Secretary, db: Db, now: Now) -> QueueOut:
    """Un patient absent revient : nouveau ticket en fin de file, l'ancien reste ABSENT."""
    state, _ = queue.reissue(db, ticket_id, staff, now)
    return views.queue_out(db, state)


@router.get("/patients", responses=errors(401, 403))
def list_patients(
    staff: Staff,
    db: Db,
    now: Now,
    search: Annotated[str, Query(max_length=80)] = "",
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[PatientOut]:
    return desk.patients(db, staff, search.strip(), limit, offset, now)


@router.get("/patients/{patient_id}", responses=errors(401, 403, 404))
def patient_record(patient_id: int, staff: Staff, db: Db, now: Now) -> PatientRecordOut:
    """Historique complet d'un patient, chez les médecins de cette personne."""
    return desk.record(db, staff, patient_id, now)


@router.get("/stats", responses=errors(401, 403))
def practice_stats(
    staff: Staff,
    db: Db,
    now: Now,
    days: Annotated[int, Query(ge=7, le=90)] = 30,
) -> PracticeStatsOut:
    return stats.practice_stats(db, doctor_ids(db, staff), days, now)


def _detail(db: Db, ticket_id: int, staff: Staff, now: Now) -> TicketDetailOut:
    return views.ticket_detail(db, ticket_for_staff(db, ticket_id, staff), now)
