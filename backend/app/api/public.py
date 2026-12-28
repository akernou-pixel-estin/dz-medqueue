from typing import Annotated

from fastapi import APIRouter, Query, Response, UploadFile, status

from app.api.deps import ClientAddress, CurrentUser, Db, Now, errors
from app.domain import symptoms
from app.repositories import queries
from app.schemas import (
    CommuneOut,
    DoctorRegisterIn,
    Health,
    LoginIn,
    NotificationOut,
    PasswordIn,
    PracticeIn,
    ProfileIn,
    ReadIn,
    RegisterIn,
    SecretaryRegisterIn,
    SessionOut,
    SpecialtyOut,
    SymptomOut,
    UserOut,
    WilayaOut,
)
from app.services import accounts, files

router = APIRouter()


@router.get("/health", tags=["système"])
def health() -> Health:
    """Route légère : réveille le serveur gratuit, sans toucher à la base."""
    return Health(status="ok")


@router.get("/wilayas", tags=["référentiels"])
def list_wilayas(db: Db) -> list[WilayaOut]:
    return queries.wilayas(db)


@router.get("/communes", tags=["référentiels"])
def list_communes(db: Db, wilaya: Annotated[int, Query(ge=1, le=69)]) -> list[CommuneOut]:
    """Communes d'une wilaya."""
    return queries.communes(db, wilaya)


@router.get("/specialties", tags=["référentiels"])
def list_specialties(db: Db) -> list[SpecialtyOut]:
    return queries.specialties(db)


@router.get("/symptoms", tags=["référentiels"])
def list_symptoms(
    specialty: Annotated[str, Query(pattern=r"^[A-Z_]{3,40}$")] = symptoms.DEFAULT,
) -> list[SymptomOut]:
    """Symptômes à cocher pour une spécialité, consultation puis contrôle."""
    return symptoms.for_specialty(specialty)


@router.post(
    "/auth/register",
    status_code=status.HTTP_201_CREATED,
    tags=["comptes"],
    responses=errors(404, 409, 422, 429),
)
def register(data: RegisterIn, client: ClientAddress, db: Db) -> SessionOut:
    return accounts.register(db, data, client)


@router.post(
    "/auth/register/doctor",
    status_code=status.HTTP_201_CREATED,
    tags=["comptes"],
    responses=errors(404, 409, 422, 429),
)
def register_doctor(data: DoctorRegisterIn, client: ClientAddress, db: Db) -> SessionOut:
    return accounts.register_doctor(db, data, client)


@router.post(
    "/auth/register/secretary",
    status_code=status.HTTP_201_CREATED,
    tags=["comptes"],
    responses=errors(409, 422, 429),
)
def register_secretary(data: SecretaryRegisterIn, client: ClientAddress, db: Db) -> SessionOut:
    """Le compte n'ouvre aucune file avant l'accord d'un médecin."""
    return accounts.register_secretary(db, data, client)


@router.post("/auth/login", tags=["comptes"], responses=errors(401, 422, 429))
def login(data: LoginIn, client: ClientAddress, db: Db) -> SessionOut:
    return accounts.login(db, data, client)


@router.get("/auth/me", tags=["comptes"], responses=errors(401))
def me(user: CurrentUser) -> UserOut:
    return accounts.to_user_out(user)


@router.patch("/auth/me", tags=["comptes"], responses=errors(401, 404, 422))
def update_me(data: ProfileIn, user: CurrentUser, db: Db) -> UserOut:
    return accounts.update_profile(db, user, data)


@router.put("/auth/me/practice", tags=["comptes"], responses=errors(401, 403, 404, 422))
def update_practice(data: PracticeIn, user: CurrentUser, db: Db) -> UserOut:
    return accounts.update_practice(db, user, data)


@router.post("/auth/me/password", tags=["comptes"], responses=errors(401, 422, 429))
def change_password(
    data: PasswordIn, user: CurrentUser, client: ClientAddress, db: Db
) -> SessionOut:
    """Ferme les autres sessions ouvertes et rend un nouveau jeton."""
    return accounts.change_password(db, user, data, client)


@router.get("/notifications", tags=["comptes"], responses=errors(401))
def list_notifications(user: CurrentUser, db: Db) -> list[NotificationOut]:
    return queries.notifications(db, user.id, 50)


@router.post(
    "/notifications/read",
    status_code=status.HTTP_204_NO_CONTENT,
    tags=["comptes"],
    responses=errors(401),
)
def read_notifications(user: CurrentUser, db: Db, now: Now, data: ReadIn | None = None) -> None:
    queries.mark_read(db, user.id, data.ids if data else None, now)


@router.put("/auth/me/photo", tags=["comptes"], responses=errors(401, 413, 415, 422))
def set_photo(file: UploadFile, user: CurrentUser, db: Db, now: Now) -> UserOut:
    """JPEG, PNG ou WebP, 1 Mo au plus."""
    files.set_photo(db, user, file, now)
    return accounts.to_user_out(user)


@router.delete("/auth/me/photo", tags=["comptes"], responses=errors(401))
def remove_photo(user: CurrentUser, db: Db) -> UserOut:
    files.remove_photo(db, user)
    return accounts.to_user_out(user)


@router.get(
    "/users/{user_id}/photo",
    tags=["comptes"],
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}, **errors(401, 404)},
)
def get_photo(user_id: int, user: CurrentUser, db: Db) -> Response:
    """La sienne, celle d'un médecin, ou celle d'un patient de son cabinet."""
    photo = files.photo_for(db, user_id, user)
    return Response(photo.data, media_type=photo.media_type)
