from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_session
from app.domain.enums import Role
from app.errors import AppError, forbidden
from app.models import User
from app.repositories import queries
from app.schemas import ErrorOut
from app.security import read_token

bearer = HTTPBearer(auto_error=False)
Db = Annotated[Session, Depends(get_session)]


def get_now() -> datetime:
    """Heure du serveur. Dépendance à part pour pouvoir la fixer dans les tests."""
    return datetime.now(UTC)


Now = Annotated[datetime, Depends(get_now)]


def current_user(
    db: Db, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
) -> User:
    if credentials is None:
        raise AppError(401, "UNAUTHENTICATED", "Connectez-vous pour continuer.")
    user_id, since = read_token(credentials.credentials)
    user = queries.user_by_id(db, user_id)
    if user is None:
        raise AppError(401, "UNAUTHENTICATED", "Ce compte n'existe plus.")
    # Mot de passe changé : les anciennes sessions, peut-être volées, sont fermées.
    if user.password_at and since < user.password_at:
        raise AppError(401, "UNAUTHENTICATED", "Session expirée. Reconnectez-vous.")
    return user


def client_address(request: Request) -> str:
    """Adresse du visiteur, pour limiter les essais.

    Chaque relais ajoute à droite l'adresse qu'il a vue. On ne lit donc que la valeur écrite par
    nos relais : celles de gauche peuvent être inventées par le visiteur.
    """
    hops = get_settings().trusted_proxy_hops
    seen = [a.strip() for a in request.headers.get("x-forwarded-for", "").split(",") if a.strip()]
    if hops and len(seen) >= hops:
        return seen[-hops]
    return request.client.host if request.client else "?"


ClientAddress = Annotated[str, Depends(client_address)]


def require_patient(user: Annotated[User, Depends(current_user)]) -> User:
    if user.role is not Role.PATIENT:
        raise forbidden("Cette action est réservée aux patients.")
    return user


def require_staff(user: Annotated[User, Depends(current_user)]) -> User:
    if user.role not in (Role.SECRETAIRE, Role.MEDECIN) or user.staff is None:
        raise forbidden("Cette action est réservée au cabinet.")
    return user


CurrentUser = Annotated[User, Depends(current_user)]
Patient = Annotated[User, Depends(require_patient)]
Staff = Annotated[User, Depends(require_staff)]


def require_doctor(user: Staff) -> User:
    if user.role is not Role.MEDECIN:
        raise forbidden("Cette action est réservée au médecin.")
    return user


def require_secretary(user: Staff) -> User:
    if user.role is not Role.SECRETAIRE:
        raise forbidden("Cette action est réservée aux secrétaires.")
    return user


Doctor = Annotated[User, Depends(require_doctor)]
Secretary = Annotated[User, Depends(require_secretary)]


def errors(*statuses: int) -> dict:
    """Déclare dans la documentation les erreurs possibles d'une route."""
    return {s: {"model": ErrorOut} for s in statuses}
