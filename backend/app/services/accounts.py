"""Comptes : patient, médecin et secrétaire s'inscrivent chacun de leur côté."""

from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.domain.enums import Role
from app.errors import AppError, conflict, forbidden, not_found
from app.models import Commune, PatientProfile, Practice, Specialty, StaffProfile, User
from app.repositories import queries
from app.schemas import (
    DoctorRegisterIn,
    LoginIn,
    PasswordIn,
    PracticeIn,
    PracticeOut,
    ProfileIn,
    RegisterIn,
    SecretaryRegisterIn,
    SessionOut,
    UserOut,
)
from app.security import create_token, hash_password, limiter, verify_password


def practice_out(p: Practice) -> PracticeOut:
    placed = p.latitude is not None and p.longitude is not None
    where = p if placed else p.commune
    return PracticeOut(
        id=p.id,
        name=p.name,
        address=p.address,
        commune=p.commune,
        phone=p.phone,
        latitude=where.latitude,
        longitude=where.longitude,
    )


def to_user_out(user: User) -> UserOut:
    staff = user.staff
    return UserOut(
        id=user.id,
        email=user.email,
        role=user.role,
        first_name=user.first_name,
        last_name=user.last_name,
        full_name=user.full_name,
        photo_at=user.photo_at,
        phone=user.phone,
        commune=user.patient.commune if user.patient else None,
        birth_date=user.patient.birth_date if user.patient else None,
        practice=practice_out(staff.practice) if staff and staff.practice else None,
        specialty=staff.specialty if staff else None,
        verified=bool(staff and staff.verified_at),
    )


def _check_commune(db: Session, commune_id: int | None) -> None:
    if commune_id is not None and db.get(Commune, commune_id) is None:
        raise not_found("COMMUNE", "Cette commune n'existe pas.")


def _session(user: User) -> SessionOut:
    return SessionOut(access_token=create_token(user.id), user=to_user_out(user))


def _create(db: Session, data: RegisterIn, role: Role, client: str, **profile) -> SessionOut:
    limiter.take({f"register|{client}": 10})
    user = User(
        email=data.email,
        password_hash=hash_password(data.password),
        role=role,
        first_name=data.first_name,
        last_name=data.last_name,
        phone=data.phone,
        **profile,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise conflict("EMAIL_TAKEN", "Un compte existe déjà avec cet email.") from e
    return _session(queries.user_by_id(db, user.id))


def register(db: Session, data: RegisterIn, client: str) -> SessionOut:
    _check_commune(db, data.commune_id)
    profile = PatientProfile(commune_id=data.commune_id, birth_date=data.birth_date)
    return _create(db, data, Role.PATIENT, client, patient=profile)


def register_doctor(db: Session, data: DoctorRegisterIn, client: str) -> SessionOut:
    """Le médecin crée son cabinet. Son numéro d'ordre est déclaré, pas encore contrôlé."""
    _check_commune(db, data.practice.commune_id)
    if db.get(Specialty, data.specialty_id) is None:
        raise not_found("SPECIALTY", "Cette spécialité n'existe pas.")
    profile = StaffProfile(
        practice=Practice(**data.practice.model_dump()),
        specialty_id=data.specialty_id,
        order_number=data.order_number,
    )
    return _create(db, data, Role.MEDECIN, client, staff=profile)


def register_secretary(db: Session, data: SecretaryRegisterIn, client: str) -> SessionOut:
    """Aucun droit à ce stade : un médecin doit d'abord accepter sa demande."""
    return _create(db, data, Role.SECRETAIRE, client, staff=StaffProfile())


def login(db: Session, data: LoginIn, client: str) -> SessionOut:
    account, address = f"login|{client}|{data.email}", f"login|{client}"
    limiter.take({account: 5, address: 30})
    user = queries.user_by_email(db, data.email)
    if not verify_password(data.password, user.password_hash if user else None):
        raise AppError(401, "INVALID_CREDENTIALS", "Email ou mot de passe incorrect.")
    limiter.forgive(account, address)
    return _session(user)


def change_password(db: Session, user: User, data: PasswordIn, client: str) -> SessionOut:
    """Ferme les autres sessions, et en rend une nouvelle à celui qui a fait le changement."""
    limiter.take({f"password|{client}|{user.id}": 5})
    if not verify_password(data.current, user.password_hash):
        raise AppError(422, "WRONG_PASSWORD", "Le mot de passe actuel est incorrect.")
    user.password_hash = hash_password(data.new)
    # Les jetons sont datés à la seconde : le nouveau ne doit pas paraître plus ancien.
    user.password_at = datetime.now(UTC).replace(microsecond=0)
    db.commit()
    return _session(user)


def update_profile(db: Session, user: User, data: ProfileIn) -> UserOut:
    changes = data.model_dump(exclude_unset=True)
    _check_commune(db, changes.get("commune_id"))
    for name in ("first_name", "last_name", "phone"):
        if changes.get(name):
            setattr(user, name, changes[name])
    if user.patient and "commune_id" in changes:
        user.patient.commune_id = changes["commune_id"]
    if user.patient and changes.get("birth_date"):
        user.patient.birth_date = changes["birth_date"]
    db.commit()
    return _reload(db, user)


def update_practice(db: Session, user: User, data: PracticeIn) -> UserOut:
    if user.role is not Role.MEDECIN:
        raise forbidden("Seul le médecin modifie son cabinet.")
    _check_commune(db, data.commune_id)
    for name, value in data.model_dump().items():
        setattr(user.staff.practice, name, value)
    db.commit()
    return _reload(db, user)


def _reload(db: Session, user: User) -> UserOut:
    db.expire_all()
    return to_user_out(queries.user_by_id(db, user.id))
