from typing import Annotated

from fastapi import APIRouter, Query, UploadFile, status

from app.api.deps import Db, Now, Patient, errors
from app.repositories import queries
from app.schemas import (
    AgendaOut,
    DoctorOut,
    ExchangeAnswerIn,
    FileOut,
    PatientTicketOut,
    PositionIn,
    ReasonIn,
    TicketIn,
)
from app.security import limiter
from app.services import agenda, files, queue, views
from app.services.state import own_ticket

router = APIRouter(tags=["patient"])


@router.get("/doctors", responses=errors(401, 403))
def list_doctors(patient: Patient, db: Db, now: Now) -> list[DoctorOut]:
    """La première heure libre tient compte du trajet depuis la commune du patient."""
    return views.doctors_out(db, patient, now)


@router.post("/doctors/{doctor_id}/agenda", responses=errors(401, 403, 404, 422))
def doctor_agenda(doctor_id: int, data: ReasonIn, patient: Patient, db: Db, now: Now) -> AgendaOut:
    """Heures libres d'aujourd'hui et des 7 jours suivants. N'enregistre rien.

    POST, car les symptômes n'ont pas leur place dans une adresse.
    """
    queue.check_symptoms(data.symptoms)
    return views.agenda_out(db, agenda.doctor(db, doctor_id), data, patient, now)


@router.post(
    "/tickets", status_code=status.HTTP_201_CREATED, responses=errors(401, 403, 404, 409, 422)
)
def take_ticket(data: TicketIn, patient: Patient, db: Db, now: Now) -> PatientTicketOut:
    ticket = queue.take_ticket(db, patient, data, now)
    return _view(db, ticket.id, patient, now)


@router.get("/tickets/mine", responses=errors(401, 403))
def my_tickets(
    patient: Patient,
    db: Db,
    now: Now,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[PatientTicketOut]:
    """Tickets en cours d'abord, puis l'historique."""
    tickets = queries.tickets_of_patient(db, patient.id, limit, offset)
    return [views.patient_ticket(db, t, patient, now) for t in tickets]


@router.get("/tickets/{ticket_id}", responses=errors(401, 403, 404))
def my_ticket(ticket_id: int, patient: Patient, db: Db, now: Now) -> PatientTicketOut:
    return _view(db, ticket_id, patient, now)


@router.post("/tickets/{ticket_id}/on-my-way", responses=errors(401, 403, 404, 409))
def on_my_way(ticket_id: int, patient: Patient, db: Db, now: Now) -> PatientTicketOut:
    queue.on_my_way(db, ticket_id, patient, now)
    return _view(db, ticket_id, patient, now)


@router.put("/tickets/{ticket_id}/position", responses=errors(401, 403, 404, 409, 422, 429))
def share_position(
    ticket_id: int, data: PositionIn, patient: Patient, db: Db, now: Now
) -> PatientTicketOut:
    """Le patient partage sa position le jour même. Seule la distance au cabinet est gardée."""
    limiter.take({f"position:{patient.id}": 20})
    queue.share_position(db, ticket_id, patient, data, now)
    return _view(db, ticket_id, patient, now)


@router.delete("/tickets/{ticket_id}/position", responses=errors(401, 403, 404))
def hide_position(ticket_id: int, patient: Patient, db: Db, now: Now) -> PatientTicketOut:
    """Arrête le partage : la dernière distance est effacée tout de suite."""
    queue.hide_position(db, ticket_id, patient, now)
    return _view(db, ticket_id, patient, now)


@router.post("/tickets/{ticket_id}/cancel", responses=errors(401, 403, 404, 409))
def cancel(ticket_id: int, patient: Patient, db: Db, now: Now) -> PatientTicketOut:
    queue.cancel(db, ticket_id, patient, now)
    return _view(db, ticket_id, patient, now)


@router.post("/exchanges/{exchange_id}/answer", responses=errors(401, 403, 404, 409))
def answer_exchange(
    exchange_id: int, data: ExchangeAnswerIn, patient: Patient, db: Db, now: Now
) -> PatientTicketOut:
    """Le patient de devant accepte, ou non, de laisser passer celui qui le suit."""
    ticket_id = queue.answer_exchange(db, exchange_id, patient, data.accept, now)
    return _view(db, ticket_id, patient, now)


@router.post(
    "/tickets/{ticket_id}/files",
    status_code=status.HTTP_201_CREATED,
    responses=errors(401, 403, 404, 409, 413, 415, 422),
)
def add_file(ticket_id: int, file: UploadFile, patient: Patient, db: Db, now: Now) -> FileOut:
    """PDF, JPEG, PNG ou WebP, 5 Mo au plus, 3 par ticket. Lisible par le médecin seulement."""
    return files.add(db, own_ticket(db, ticket_id, patient), file, now)


@router.delete(
    "/tickets/{ticket_id}/files/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=errors(401, 403, 404),
)
def remove_file(ticket_id: int, file_id: int, patient: Patient, db: Db) -> None:
    files.remove(db, own_ticket(db, ticket_id, patient), file_id)


def _view(db: Db, ticket_id: int, patient: Patient, now: Now) -> PatientTicketOut:
    return views.patient_ticket(db, own_ticket(db, ticket_id, patient), patient, now)
