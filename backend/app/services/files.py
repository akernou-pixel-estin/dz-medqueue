"""Documents joints et photos de profil, gardés dans PostgreSQL : le disque gratuit est effacé."""

import re
from datetime import datetime, timedelta

from fastapi import UploadFile
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.domain.enums import Role, TicketState
from app.errors import AppError, conflict, forbidden, not_found
from app.models import Ticket, TicketFile, User, UserPhoto
from app.repositories import queries
from app.services.state import doctor_ids

MAX_FILE = 5 * 1024 * 1024
MAX_PHOTO = 1024 * 1024
MAX_FILES = 3
KEEP = timedelta(days=30)
IMAGES = {"image/jpeg", "image/png", "image/webp"}


def _type_of(data: bytes) -> str | None:
    """Type lu dans le contenu : le nom et le type annoncés peuvent mentir."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _read(file: UploadFile, limit: int, allowed: set[str]) -> tuple[bytes, str]:
    data = file.file.read(limit + 1)
    if len(data) > limit:
        raise AppError(413, "FILE_TOO_LARGE", "Ce fichier est trop lourd.")
    media_type = _type_of(data)
    if media_type not in allowed:
        raise AppError(415, "FILE_TYPE", "Ce type de fichier n'est pas accepté.")
    return data, media_type


def add(db: Session, ticket: Ticket, file: UploadFile, now: datetime) -> TicketFile:
    data, media_type = _read(file, MAX_FILE, IMAGES | {"application/pdf"})
    # Verrou sur le ticket : deux envois simultanés ne dépassent pas la limite.
    db.execute(select(Ticket.id).where(Ticket.id == ticket.id).with_for_update())
    db.refresh(ticket)
    if ticket.state not in (TicketState.EN_ATTENTE, TicketState.APPELE):
        raise conflict("TICKET_NOT_WAITING", "Ce ticket n'est plus en attente.")
    if len(ticket.files) >= MAX_FILES:
        raise conflict("TOO_MANY_FILES", f"{MAX_FILES} fichiers au plus par ticket.")
    name = re.sub(r"[\x00-\x1f/\\]", "", file.filename or "")[-120:] or "document"
    saved = TicketFile(
        ticket_id=ticket.id,
        name=name,
        media_type=media_type,
        size=len(data),
        data=data,
        created_at=now,
    )
    db.add(saved)
    db.commit()
    return saved


def _find(ticket: Ticket, file_id: int) -> TicketFile:
    file = next((f for f in ticket.files if f.id == file_id), None)
    if file is None:
        raise not_found("FILE", "Ce fichier n'existe pas.")
    return file


def remove(db: Session, ticket: Ticket, file_id: int) -> None:
    db.delete(_find(ticket, file_id))
    db.commit()


def for_doctor(ticket: Ticket, file_id: int, staff: User) -> TicketFile:
    if staff.role is not Role.MEDECIN:
        raise forbidden("Les documents du patient sont réservés au médecin.")
    return _find(ticket, file_id)


def purge(db: Session, now: datetime) -> None:
    db.execute(delete(TicketFile).where(TicketFile.created_at < now - KEEP))
    db.commit()


def set_photo(db: Session, user: User, file: UploadFile, now: datetime) -> None:
    data, media_type = _read(file, MAX_PHOTO, IMAGES)
    db.merge(UserPhoto(user_id=user.id, media_type=media_type, data=data))
    user.photo_at = now
    db.commit()


def remove_photo(db: Session, user: User) -> None:
    db.execute(delete(UserPhoto).where(UserPhoto.user_id == user.id))
    user.photo_at = None
    db.commit()


def photo_for(db: Session, user_id: int, viewer: User) -> UserPhoto:
    """Même réponse sans photo et sans droit : on ne révèle rien."""
    photo = db.get(UserPhoto, user_id)
    owner = db.get(User, user_id)
    allowed = owner is not None and (
        owner.id == viewer.id
        or owner.role is Role.MEDECIN
        or (
            viewer.staff is not None
            and (
                queries.link_between(db, user_id, viewer.id) is not None
                or queries.is_patient_of(db, doctor_ids(db, viewer), user_id)
            )
        )
    )
    if photo is None or not allowed:
        raise not_found("PHOTO", "Pas de photo.")
    return photo
