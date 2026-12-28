"""Plusieurs tickets pour un patient, et ticket vérifié avant d'entrer."""

from datetime import date, datetime, timedelta

import pytest

from app.models import PatientProfile
from tests.conftest import auth, ticket_body


@pytest.fixture
def second_day(client, world, clock):
    """Le second médecin du cabinet reçoit au même moment."""
    body = {"doctor_id": world.doctor2.id, "starts_at": clock.now.isoformat()}
    return client.post("/staff/days", json=body, headers=auth(world.secretary)).json()["id"]


@pytest.fixture
def take2(client, world, second_day):
    def _take(patient, at, expected=201, **extra):
        body = ticket_body(world.doctor2, at, **extra)
        r = client.post("/tickets", json=body, headers=auth(patient))
        assert r.status_code == expected, r.text
        return r.json()

    return _take


def test_a_patient_sees_all_his_tickets(client, world, take, take2, clock):
    p = world.patients[0]
    a = take(p, at=clock.now + timedelta(minutes=60))
    b = take2(p, clock.now + timedelta(minutes=180))
    mine = client.get("/tickets/mine", headers=auth(p)).json()
    assert {t["id"] for t in mine} == {a["id"], b["id"]}
    client.post(f"/tickets/{a['id']}/cancel", headers=auth(p))
    states = {t["id"]: t["state"] for t in client.get("/tickets/mine", headers=auth(p)).json()}
    assert states == {a["id"]: "ABSENT", b["id"]: "EN_ATTENTE"}  # l'autre n'est pas touché


@pytest.mark.parametrize("gap, warned", [(0, True), (30, True), (45, True), (50, False)])
def test_two_tickets_at_the_same_hour_ask_first(world, take, take2, clock, gap, warned):
    """Premier passage de 20 minutes, puis une demi-heure pour changer de médecin."""
    p, at = world.patients[0], clock.now + timedelta(minutes=60)
    take(p, at=at)
    second = at + timedelta(minutes=gap)
    if warned:
        assert take2(p, second, 409)["error"]["code"] == "TICKETS_OVERLAP"
        take2(p, second, overlap_ok=True)
    else:
        take2(p, second)


def test_five_open_tickets_at_most(client, world, staff, clock, day):
    p = world.patients[0]
    hours = [{"weekday": n, "opens": "09:00", "closes": "13:00"} for n in (0, 1, 2, 3, 6)]
    for doctor in (world.doctor, world.doctor2):
        staff("put", f"/doctors/{doctor.id}/week", {"hours": hours})
    codes = []
    for n in range(1, 4):
        for doctor, hour in ((world.doctor, 9), (world.doctor2, 11)):
            at = clock.now.replace(hour=hour) + timedelta(days=n)
            r = client.post("/tickets", json=ticket_body(doctor, at), headers=auth(p))
            codes.append(r.status_code)
    assert codes == [201] * 5 + [409] and r.json()["error"]["code"] == "TOO_MANY_OPEN"


def test_nobody_goes_in_without_a_checked_ticket(staff, world, day, take):
    a, b = take(world.patients[0]), take(world.patients[1])
    staff("put", f"/tickets/{a['id']}/arrival", {"arrived": True})
    refused = staff("post", f"/days/{day}/call-next", None, 409)
    assert refused["error"]["code"] == "NO_PATIENT_READY"
    # Le suivant est vérifié : il passe, le premier garde sa place.
    checked = staff("post", "/tickets/check-in", {"code": b["code"], "ticket_id": b["id"]})
    assert checked["ticket"]["verified_by"] == "QR_CODE" and checked["ticket"]["arrived_at"]
    q = staff("post", f"/days/{day}/call-next")
    assert {t["number"]: t["state"] for t in q["tickets"]} == {2: "APPELE", 1: "EN_ATTENTE"}


def test_a_code_opens_only_its_own_ticket(staff, world, take, clock):
    a, b = take(world.patients[0]), take(world.patients[1])
    wrong = {"code": b["code"], "ticket_id": a["id"]}
    assert staff("post", "/tickets/check-in", wrong, 409)["error"]["code"] == "WRONG_TICKET"
    assert staff("get", f"/tickets/{b['id']}")["ticket"]["arrived_at"] is None
    staff("post", "/tickets/check-in", {"code": "inconnu"}, 404)
    staff("post", "/tickets/check-in", {"code": a["code"]}, 403, who=world.other_secretary)
    staff("post", "/tickets/check-in", {"code": a["code"]}, 403, who=world.doctor)
    first = staff("post", "/tickets/check-in", {"code": a["code"]})["ticket"]["verified_at"]
    clock.advance(3)
    again = staff("post", "/tickets/check-in", {"code": a["code"]})["ticket"]["verified_at"]
    assert datetime.fromisoformat(again) == datetime.fromisoformat(
        first
    )  # relu deux fois : rien ne change
    staff("put", f"/tickets/{a['id']}/arrival", {"arrived": False})
    assert staff("get", f"/tickets/{a['id']}")["ticket"]["verified_at"] is None


def test_the_card_must_match_the_account(db, staff, world, take):
    p = world.patients[0]
    db.get(PatientProfile, p.id).birth_date = date(1990, 4, 2)
    db.commit()
    t = take(p)
    url = f"/tickets/{t['id']}/identity"
    for wrong in ({}, {"birth_date": "1990-04-03"}):
        assert staff("post", url, wrong, 409)["error"]["code"] == "WRONG_IDENTITY"
    done = staff("post", url, {"birth_date": "1990-04-02"})
    assert done["ticket"]["verified_by"] == "CARTE"


def test_a_person_added_at_the_desk_is_already_checked(staff, day):
    body = {"patient_name": "Ali Sans Compte", "motif": "CONTROLE", "arrived": True}
    t = staff("post", f"/days/{day}/tickets", body, 201)["ticket"]
    assert t["verified_by"] == "ACCUEIL"
    staff("post", f"/days/{day}/call-next")


def test_a_ticket_of_another_day_is_refused(client, staff, world, take, clock):
    t = take(world.patients[0])
    clock.advance(24 * 60)
    refused = staff("post", "/tickets/check-in", {"code": t["code"]}, 409)
    assert refused["error"]["code"] == "TICKET_OTHER_DAY"
