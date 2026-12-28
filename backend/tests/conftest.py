"""Tests d'intégration sur un vrai PostgreSQL : verrous et contraintes ne se simulent pas.

TEST_DATABASE_URL doit désigner une base dont le nom finit par `_test` ; elle est recréée.
"""

import os
from datetime import UTC, datetime, timedelta

ADMIN = os.environ.get("ADMIN_DATABASE_URL", "")
URL = os.environ.get("TEST_DATABASE_URL") or ADMIN.rsplit("/", 1)[0] + "/medqueue_test"
os.environ.update(
    DATABASE_URL=URL,
    JWT_SECRET="secret-de-test-sans-valeur-0123456789",
    FRONTEND_ORIGINS="http://localhost:5190",
    EXTERNAL_APIS_ENABLED="false",
    RISK_ENABLED="true",
    # Testé à part : le charger ici ralentirait chaque lancement.
    MEDICAL_NLP_ENABLED="false",
)

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.api.deps import get_now
from app.db import Base, get_engine
from app.domain.enums import LinkStatus, Role
from app.main import app
from app.models import (
    Commune,
    PatientProfile,
    Practice,
    Specialty,
    StaffLink,
    StaffProfile,
    User,
    Wilaya,
)
from app.security import create_token, hash_password, limiter

PASSWORD = "Motdepasse-de-test-1"


class Clock:
    """Horloge du serveur, avancée à la main."""

    def __init__(self):
        self.now = datetime(2026, 1, 12, 8, 0, tzinfo=UTC)

    def advance(self, minutes: int) -> None:
        self.now += timedelta(minutes=minutes)


@pytest.fixture(scope="session")
def database():
    if not (ADMIN or os.environ.get("TEST_DATABASE_URL")):
        pytest.fail("PostgreSQL requis : lancez `node studio/check.mjs .` ou TEST_DATABASE_URL.")
    name = URL.rsplit("/", 1)[1].split("?")[0]
    assert name.endswith("_test"), "Refus d'effacer une base qui n'est pas une base de test"
    if ADMIN:
        with create_engine(ADMIN, isolation_level="AUTOCOMMIT").connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
            c.execute(text(f'CREATE DATABASE "{name}"'))
    # Le schéma vient des migrations, pas des modèles : elles sont donc testées aussi.
    config = Config("alembic.ini")
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    yield get_engine()
    get_engine().dispose()


@pytest.fixture
def db(database):
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    with database.begin() as c:
        c.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    limiter._hits.clear()
    with Session(database, expire_on_commit=False) as session:
        yield session


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def client(db, clock):
    app.dependency_overrides[get_now] = lambda: clock.now
    # Une exception non prévue doit donner une 500, pas arrêter le test.
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
    app.dependency_overrides.clear()


class World:
    """Deux cabinets, pour vérifier que l'un ne voit jamais l'autre."""

    def __init__(self, db: Session):
        self.db = db
        db.add(Wilaya(code=6, name_fr="Béjaïa", name_ar="بجاية"))
        db.flush()
        bejaia = {"wilaya_code": 6}
        self.near = Commune(
            **bejaia,
            name_fr="Béjaïa",
            name_ar="بجاية",
            latitude=36.75,
            longitude=5.05,
        )
        self.far = Commune(
            **bejaia, name_fr="Akbou", name_ar="أقبو", latitude=36.46, longitude=4.53
        )
        self.specialty = Specialty(
            code="GENERALISTE",
            name_fr="Générale",
            name_ar="عام",
            control_minutes=10,
            consultation_minutes=20,
        )
        db.add_all([self.near, self.far, self.specialty])
        db.flush()
        self.hashed = hash_password(PASSWORD)
        a = Practice(name="Cabinet A", address="1 rue A", commune_id=self.near.id)
        b = Practice(name="Cabinet B", address="1 rue B", commune_id=self.far.id)
        self.doctor = self._staff("medecin@a.dz", Role.MEDECIN, a)
        self.doctor2 = self._staff("medecin2@a.dz", Role.MEDECIN, a)
        self.secretary = self._staff("secretaire@a.dz", Role.SECRETAIRE, a)
        self.other_secretary = self._staff("secretaire@b.dz", Role.SECRETAIRE, b)
        for doctor in (self.doctor, self.doctor2):
            db.add(
                StaffLink(
                    secretary_id=self.secretary.id,
                    doctor_id=doctor.id,
                    status=LinkStatus.ACCEPTE,
                    created_at=datetime(2026, 1, 1, tzinfo=UTC),
                )
            )
        others = [
            Commune(
                **bejaia, name_fr=f"C{i}", name_ar=f"C{i}", latitude=36.5, longitude=4.5 + i / 10
            )
            for i in range(5)
        ]
        db.add_all(others)
        db.flush()
        self.patients = [
            self._patient(f"p{i}@test.dz", f"Patient {i}", commune)
            for i, commune in enumerate([self.far, *others], start=1)
        ]
        db.commit()

    def _staff(self, email, role, practice):
        profile = StaffProfile(
            practice=practice, specialty=self.specialty if role is Role.MEDECIN else None
        )
        return self._save(email, role, email.split("@")[0], staff=profile)

    def _patient(self, email, name, commune):
        profile = PatientProfile(commune_id=commune.id)
        return self._save(email, Role.PATIENT, name, patient=profile)

    def _save(self, email, role, name, **profile):
        user = User(
            email=email,
            password_hash=self.hashed,
            role=role,
            first_name=name.split(" ")[0],
            last_name=" ".join(name.split(" ")[1:]) or "Test",
            phone="0550000000",
            **profile,
        )
        self.db.add(user)
        self.db.flush()
        return user


def ticket_body(doctor: User, at: datetime, motif: str = "CONSULTATION", **extra) -> dict:
    body = {
        "doctor_id": doctor.id,
        "at": at.isoformat(),
        "motif": motif,
        "description": "Mal au dos",
        "has_vehicle": False,
    }
    return {**body, **extra}


def auth(user: User) -> dict:
    return {"Authorization": f"Bearer {create_token(user.id)}"}


@pytest.fixture
def world(db):
    return World(db)


@pytest.fixture
def day(client, world, clock):
    """Journée ouverte à 8 h par la secrétaire du cabinet A."""
    body = {"doctor_id": world.doctor.id, "starts_at": clock.now.isoformat()}
    r = client.post("/staff/days", json=body, headers=auth(world.secretary))
    assert r.status_code == 201, r.text
    return r.json()["id"]


@pytest.fixture
def after_all(client, world, day):
    """Heure juste après le dernier patient de la journée."""

    def _at() -> datetime:
        r = client.get(f"/staff/days/{day}/queue", headers=auth(world.secretary))
        return datetime.fromisoformat(r.json()["expected_end_at"])

    return _at


@pytest.fixture
def take(client, world, after_all):
    """Prend un ticket ; sans heure donnée, juste après les autres."""

    def _take(patient, motif="CONSULTATION", expected=201, at=None, **extra):
        body = ticket_body(world.doctor, at or after_all(), motif, **extra)
        r = client.post("/tickets", json=body, headers=auth(patient))
        assert r.status_code == expected, r.text
        return r.json()

    return _take


@pytest.fixture
def staff(client, world):
    """Raccourci : staff("put", "/tickets/1/arrival", {"arrived": True})"""

    def _call(method, path, body=None, expected=200, who=None):
        r = client.request(
            method.upper(), f"/staff{path}", json=body, headers=auth(who or world.secretary)
        )
        assert r.status_code == expected, r.text
        return r.json()

    return _call
