"""Un jour fermé puis rouvert : le patient l'apprend, le voit et peut y reprendre une heure."""

from datetime import datetime, timedelta

import pytest

from tests.conftest import auth, ticket_body

MONDAY, TUESDAY = "2026-01-12", "2026-01-13"


@pytest.fixture
def url(world):
    return f"/doctors/{world.doctor.id}"


@pytest.fixture
def week(staff, url):
    hours = [{"weekday": n, "opens": "09:00", "closes": "13:00"} for n in (6, 0, 1, 2, 3)]
    return staff("put", f"{url}/week", {"hours": hours})


@pytest.fixture
def seen(client, url):
    def _seen(patient, day):
        body = {"motif": "CONSULTATION", "description": "Mal au dos"}
        r = client.post(f"{url}/agenda", json=body, headers=auth(patient))
        return next(d for d in r.json()["days"] if d["day"] == day)

    return _seen


@pytest.fixture
def book(client, world):
    def _book(patient, at, expected=201):
        body = ticket_body(world.doctor, datetime.fromisoformat(at))
        r = client.post("/tickets", json=body, headers=auth(patient))
        assert r.status_code == expected, r.text
        return r.json()

    return _book


@pytest.fixture
def told(client):
    def _told(patient):
        notes = client.get("/notifications", headers=auth(patient)).json()
        return [n["kind"] for n in notes].count("JOURNEE_ROUVERTE")

    return _told


def test_the_patient_of_a_closed_date_is_told_when_it_opens_again(
    client, week, staff, url, seen, book, told, world
):
    p, other = world.patients[:2]
    at = seen(p, TUESDAY)["times"][0]
    old = book(p, at)
    ticket = lambda: client.get(f"/tickets/{old['id']}", headers=auth(p)).json()  # noqa: E731
    staff("post", f"{url}/closings", {"day": TUESDAY, "force": True})
    assert ticket()["reopened"] is False and told(p) == 0
    staff("delete", f"{url}/exceptions/{TUESDAY}")
    assert ticket()["reopened"] is True
    assert (told(p), told(other)) == (1, 0)
    book(p, at)  # l'heure perdue est de nouveau libre


def test_a_day_ended_then_opened_again_the_same_evening(
    client, world, staff, seen, book, told, day, clock
):
    p = world.patients[0]
    old = book(p, clock.now.isoformat())
    staff("post", f"/days/{day}/close", {"force": True})
    assert seen(p, MONDAY)["status"] == "FERME"
    clock.advance(30)
    body = {"doctor_id": world.doctor.id, "starts_at": clock.now.isoformat()}
    staff("post", "/days", body, 201)
    assert seen(p, MONDAY)["status"] == "OUVERT" and told(p) == 1
    assert client.get(f"/tickets/{old['id']}", headers=auth(p)).json()["reopened"] is True


def test_too_far_is_not_the_same_as_full(client, world, staff, seen, book, clock):
    """Ouvert ce soir pour 40 minutes : le trajet est plus long, mais il reste de la place."""
    p = world.patients[0]
    ends = clock.now + timedelta(minutes=40)
    body = {
        "doctor_id": world.doctor.id,
        "starts_at": clock.now.isoformat(),
        "ends_at": ends.isoformat(),
    }
    staff("post", "/days", body, 201)
    monday = seen(p, MONDAY)
    assert (monday["status"], monday["times"], len(monday["near_times"])) == ("OUVERT", [], 2)
    d = client.get("/doctors", headers=auth(p)).json()[0]
    assert (d["is_full"], d["next_slot_at"]) == (False, None)
    book(p, monday["near_times"][1])  # déjà près du cabinet
    book(world.patients[1], monday["near_times"][0])
    assert seen(world.patients[2], MONDAY)["status"] == "COMPLET"
