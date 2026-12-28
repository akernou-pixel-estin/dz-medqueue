"""Messages dans l'application, pour les patients et pour le cabinet."""

from datetime import datetime

from sqlalchemy.orm import Session

from app.domain.enums import NotificationKind
from app.models import Notification, Ticket, User
from app.repositories import queries
from app.services.state import QueueState


def person(
    db: Session, user_id: int, kind: NotificationKind, now: datetime, ticket_id=None, **payload
) -> None:
    db.add(
        Notification(
            user_id=user_id, ticket_id=ticket_id, kind=kind, payload=payload, created_at=now
        )
    )


def patient(db: Session, t: Ticket, kind: NotificationKind, now: datetime, **payload) -> None:
    """Rien à envoyer à une personne sans compte : le cabinet la prévient de vive voix."""
    if t.patient_id is not None:
        person(db, t.patient_id, kind, now, t.id, number=t.number, **payload)


def desk(
    db: Session,
    state: QueueState,
    kind: NotificationKind,
    actor: User | None,
    ticket: Ticket | None = None,
    **payload,
) -> None:
    """Le médecin et ses secrétaires, sauf l'auteur de l'action."""
    doctor_id = state.day.doctor_id
    if ticket is not None:
        payload = {"number": ticket.number, "name": ticket.patient_name, **payload}
    for user_id in {doctor_id, *queries.secretaries_of(db, doctor_id)}:
        if actor is None or user_id != actor.id:
            person(db, user_id, kind, state.now, ticket.id if ticket else None, **payload)
