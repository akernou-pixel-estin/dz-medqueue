"""Qui travaille avec qui : rattachement d'une secrétaire à un médecin, et messages entre eux."""

import unicodedata
from datetime import datetime

from sqlalchemy.orm import Session

from app.domain.enums import LinkStatus, NotificationKind, Role
from app.errors import AppError, conflict, forbidden, not_found
from app.models import StaffLink, StaffProfile, User
from app.repositories import queries
from app.schemas import DirectoryDoctor, LinkOut, LinkPerson
from app.services import notify
from app.services.accounts import practice_out
from app.services.state import doctor_ids

MAX_DOCTORS = 10


def _plain(text: str) -> str:
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if not unicodedata.combining(c)).casefold()


def directory(db: Session, secretary: User, search: str) -> list[DirectoryDoctor]:
    """Médecins inscrits. Chaque mot cherché doit se trouver quelque part dans la fiche."""
    status = {link.doctor_id: link.status for link in queries.links_of(db, secretary.id)}
    words = _plain(search).split()
    found = []
    for d in queries.doctors(db):
        s, p = d.specialty, d.practice
        about = [d.user.full_name, p.name, p.commune.name_fr, p.commune.name_ar]
        about += [s.name_fr, s.name_ar] if s else []
        text = _plain(" ".join(about))
        if all(w in text for w in words):
            found.append(
                DirectoryDoctor(
                    id=d.user_id,
                    full_name=d.user.full_name,
                    phone=d.user.phone,
                    photo_at=d.user.photo_at,
                    specialty=s,
                    practice=practice_out(p),
                    verified=d.verified_at is not None,
                    link=status.get(d.user_id),
                )
            )
    return found[:40]


def _person(profile: StaffProfile) -> LinkPerson:
    return LinkPerson(
        id=profile.user_id,
        full_name=profile.user.full_name,
        phone=profile.user.phone,
        photo_at=profile.user.photo_at,
        specialty=profile.specialty,
        practice=practice_out(profile.practice) if profile.practice else None,
    )


def links(db: Session, staff: User) -> list[LinkOut]:
    """Pour une secrétaire : ses médecins. Pour un médecin : ses secrétaires."""
    doctor = staff.role is Role.MEDECIN
    return [
        LinkOut(
            id=link.id,
            status=link.status,
            person=_person(link.secretary if doctor else link.doctor),
            created_at=link.created_at,
        )
        for link in queries.links_of(db, staff.id)
        # Une demande refusée ne reste pas affichée chez le médecin.
        if not (doctor and link.status is LinkStatus.REFUSE)
    ]


def ask(db: Session, secretary: User, doctor_id: int, now: datetime) -> list[LinkOut]:
    if not queries.doctors(db, [doctor_id]):
        raise not_found("DOCTOR", "Ce médecin n'existe pas.")
    mine = queries.links_of(db, secretary.id)
    link = next((x for x in mine if x.doctor_id == doctor_id), None)
    if link and link.status is not LinkStatus.REFUSE:
        raise conflict("ALREADY_LINKED", "Une demande existe déjà pour ce médecin.")
    if sum(x.status is not LinkStatus.REFUSE for x in mine) >= MAX_DOCTORS:
        raise conflict("TOO_MANY_LINKS", "Vous avez déjà trop de demandes en cours.")
    if link:  # Un refus n'est pas définitif : la même demande repart.
        link.status, link.created_at, link.answered_at = LinkStatus.EN_ATTENTE, now, None
    else:
        link = StaffLink(secretary_id=secretary.id, doctor_id=doctor_id, created_at=now)
        db.add(link)
    db.flush()
    # `link_id` permet de répondre depuis la notification elle-même.
    kind, name = NotificationKind.LIEN_DEMANDE, secretary.full_name
    notify.person(db, doctor_id, kind, now, name=name, link_id=link.id)
    db.commit()
    return links(db, secretary)


def answer(db: Session, doctor: User, link_id: int, accept: bool, now: datetime) -> list[LinkOut]:
    link = queries.link_by_id(db, link_id)
    if link is None or link.doctor_id != doctor.id:
        raise not_found("LINK", "Cette demande n'existe pas.")
    if link.status is not LinkStatus.EN_ATTENTE:
        raise conflict("LINK_ANSWERED", "Vous avez déjà répondu à cette demande.")
    link.status = LinkStatus.ACCEPTE if accept else LinkStatus.REFUSE
    link.answered_at = now
    kind = NotificationKind.LIEN_ACCEPTE if accept else NotificationKind.LIEN_REFUSE
    notify.person(db, link.secretary_id, kind, now, name=doctor.full_name)
    db.commit()
    return links(db, doctor)


def remove(db: Session, staff: User, link_id: int) -> list[LinkOut]:
    """L'un ou l'autre peut arrêter. Les droits de la secrétaire s'arrêtent tout de suite."""
    link = queries.link_by_id(db, link_id)
    if link is None or staff.id not in (link.secretary_id, link.doctor_id):
        raise not_found("LINK", "Ce rattachement n'existe pas.")
    db.delete(link)
    db.commit()
    return links(db, staff)


def message(db: Session, staff: User, text: str, doctor_id: int | None, now: datetime) -> None:
    """Le médecin écrit à ses secrétaires ; une secrétaire écrit à l'un de ses médecins."""
    if staff.role is Role.MEDECIN:
        to = queries.secretaries_of(db, staff.id)
        if not to:
            raise conflict("NO_SECRETARY", "Aucune secrétaire n'est rattachée à votre compte.")
    else:
        if doctor_id is None:
            raise AppError(422, "DOCTOR_REQUIRED", "Choisissez le médecin.")
        if doctor_id not in doctor_ids(db, staff):
            raise forbidden("Vous ne travaillez pas avec ce médecin.")
        to = [doctor_id]
    for user_id in to:
        notify.person(
            db,
            user_id,
            NotificationKind.CABINET_MESSAGE,
            now,
            name=staff.full_name,
            text=text,
            from_id=staff.id,
        )
    db.commit()
