"""Ce que seule la vraie base peut prouver : concurrence, contraintes, contrat, import."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import IntegrityError

from app.config import get_settings
from app.domain.enums import Role
from app.models import Commune, User
from app.services import external
from app.services.specialties import parse
from export_contract import CONTRACT, render
from tests.conftest import auth, ticket_body


def test_simultaneous_tickets_get_distinct_numbers(client, world, day, clock):
    def take(p):
        at = clock.now + timedelta(minutes=20 * world.patients.index(p))
        return client.post("/tickets", json=ticket_body(world.doctor, at), headers=auth(p))

    # Chaque patient demande deux fois en même temps, comme un double clic.
    with ThreadPoolExecutor(12) as pool:
        results = list(pool.map(take, world.patients * 2))
    created = [r.json()["number"] for r in results if r.status_code == 201]
    assert sorted(created) == [1, 2, 3, 4, 5, 6]
    assert sorted(r.status_code for r in results) == [201] * 6 + [409] * 6


def test_the_same_hour_goes_to_only_one_patient(client, world, day, clock):
    def take(p):
        body = ticket_body(world.doctor, clock.now + timedelta(hours=1))
        return client.post("/tickets", json=body, headers=auth(p))

    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(take, world.patients))
    assert sorted(r.status_code for r in results) == [201] + [409] * 5
    codes = {r.json()["error"]["code"] for r in results if r.status_code == 409}
    assert codes == {"SLOT_TAKEN"}


def test_two_screens_calling_at_once_call_only_one_patient(client, staff, world, day, take):
    for p in world.patients[:3]:
        t = take(p)
        staff("post", "/tickets/check-in", {"code": t["code"]})

    def call(user):
        return client.post(f"/staff/days/{day}/call-next", headers=auth(user)).status_code

    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(call, [world.secretary] * 4))
    assert sorted(codes) == [200, 409, 409, 409]
    states = [t["state"] for t in staff("get", f"/days/{day}/queue")["tickets"]]
    assert states.count("APPELE") == 1


def test_same_transition_twice_at_once_is_applied_once(client, staff, world, take):
    t = take(world.patients[0])

    def absent(_):
        url = f"/staff/tickets/{t['id']}/transitions"
        return client.post(url, json={"to": "ABSENT"}, headers=auth(world.secretary)).status_code

    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(absent, range(4))) == [200, 409, 409, 409]
    assert len(staff("get", f"/tickets/{t['id']}")["events"]) == 2


def test_database_itself_refuses_two_active_tickets(db, world, take):
    take(world.patients[0])
    take(world.patients[1])
    with pytest.raises(IntegrityError):
        db.execute(text("UPDATE tickets SET state = 'APPELE'"))
    db.rollback()


def test_queue_does_not_run_one_query_per_patient(client, staff, world, day, take, database):
    counts = []

    def measure():
        seen = []
        listener = lambda *a: seen.append(a[2])  # noqa: E731
        event.listen(database, "before_cursor_execute", listener)
        staff("get", f"/days/{day}/queue")
        event.remove(database, "before_cursor_execute", listener)
        counts.append(len(seen))

    take(world.patients[0])
    measure()
    for p in world.patients[1:]:
        take(p)
    measure()
    assert counts[0] == counts[1], counts


def test_weather_outage_is_silent_and_not_retried_at_once(db, world, clock, monkeypatch):
    calls = []

    def broken(*args, **kwargs):
        calls.append(args)
        raise external.httpx.ConnectTimeout("délai dépassé")

    monkeypatch.setattr(get_settings(), "external_apis_enabled", True)
    monkeypatch.setattr(external.httpx, "get", broken)
    external._failed_until.clear()
    near, far = db.get(Commune, world.near.id), db.get(Commune, world.far.id)
    assert external.weather_at(db, near, clock.now) is None
    assert external.weather_at(db, near, clock.now) is None
    assert external.travel_between(db, far, near, clock.now).approximate is True
    assert len(calls) == 2  # une météo, un trajet : pas de deuxième essai immédiat
    external._failed_until.clear()


def test_weather_is_cached(db, world, clock, monkeypatch):
    calls = []

    class Response:
        def raise_for_status(self): ...

        def json(self):
            now = {"temperature_2m": 12, "weather_code": 63, "wind_speed_10m": 8}
            return {"hourly": {"precipitation": [1.5, 2.0, None]}, "current": now}

    monkeypatch.setattr(get_settings(), "external_apis_enabled", True)
    monkeypatch.setattr(external.httpx, "get", lambda *a, **k: calls.append(a) or Response())
    near = db.get(Commune, world.near.id)
    assert external.weather_at(db, near, clock.now).rain_mm == 3.5
    assert external.weather_at(db, near, clock.now).rain_mm == 3.5
    assert len(calls) == 1


def test_risk_can_be_switched_off(staff, world, day, take, monkeypatch):
    monkeypatch.setattr(get_settings(), "risk_enabled", False)
    take(world.patients[0])
    assert staff("get", f"/days/{day}/queue")["tickets"][0]["risk"] is None


def test_specialty_csv_rejects_bad_lines_with_a_reason():
    report = parse(
        [
            "code;nom_fr;nom_ar;duree_controle;duree_consultation",
            "ORL; ORL ;أنف;10;20",
            "ORL;Doublon;أنف;10;20",
            "CARDIO;Cardiologie;قلب;dix;20",
            "DERMATO;;جلد;10;20",
            "PEDIA;Pédiatrie;أطفال;10;900",
        ]
    )
    assert [s["code"] for s in report.accepted] == ["ORL"]
    assert [line for line, _ in report.rejected] == [3, 4, 5, 6]


def test_email_is_unique_whatever_the_case(db, world):
    db.add(
        User(
            email="P1@test.dz",
            password_hash="x",
            role=Role.PATIENT,
            first_name="A",
            last_name="Copie",
        )
    )
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


def test_contract_file_matches_the_real_api():
    assert CONTRACT.read_text(encoding="utf-8") == render(), "Lancez : python export_contract.py"
