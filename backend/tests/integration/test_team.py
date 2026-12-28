"""Comptes du cabinet, rattachement, messages, journée et dossier patient."""

from datetime import timedelta

from app.models import WeatherSnapshot
from tests.conftest import PASSWORD, auth

PERSON = {"password": "Un-mot-de-passe-1", "first_name": "Rym", "last_name": "Saadi"}
PERSON |= {"phone": "0661234567"}


def bearer(session):
    return {"Authorization": f"Bearer {session['access_token']}"}


def new_doctor(client, world, **practice):
    place = {"name": "Cabinet Neuf", "address": "3 rue Neuve", "commune_id": world.near.id}
    place |= {"phone": "034123456", **practice}
    body = {**PERSON, "email": "neuf@test.dz", "order_number": "06/1234"}
    body |= {"specialty_id": world.specialty.id, "practice": place}
    return client.post("/auth/register/doctor", json=body)


def new_secretary(client, email="sec@test.dz"):
    r = client.post("/auth/register/secretary", json={**PERSON, "email": email})
    assert r.status_code == 201, r.text
    return r.json()


def test_doctor_registers_with_a_practice_and_is_not_verified_yet(client, world):
    r = new_doctor(client, world, latitude=36.75, longitude=5.06)
    assert r.status_code == 201, r.text
    user = r.json()["user"]
    assert (user["role"], user["full_name"], user["verified"]) == ("MEDECIN", "Dr Rym Saadi", False)
    assert user["practice"]["latitude"] == 36.75
    listed = client.get("/doctors", headers=auth(world.patients[0])).json()
    assert next(d for d in listed if d["id"] == user["id"])["verified"] is False


def test_doctor_registration_is_checked(client, world):
    assert new_doctor(client, world, commune_id=9999).status_code == 404
    assert new_doctor(client, world, latitude=36.75).status_code == 422
    assert new_doctor(client, world, latitude=48.8, longitude=2.3).status_code == 422


def test_secretary_sees_nothing_before_the_doctor_accepts(client, world, day):
    session = new_secretary(client)
    me, doctor = bearer(session), auth(world.doctor)
    assert client.get("/staff/days", headers=me).json() == []
    assert client.get(f"/staff/days/{day}/queue", headers=me).status_code == 403

    found = client.get("/staff/directory?search=generale medecin2", headers=me).json()
    assert [d["id"] for d in found] == [world.doctor2.id]
    body = {"doctor_id": world.doctor.id}
    assert client.post("/staff/links", json=body, headers=me).status_code == 201
    assert client.post("/staff/links", json=body, headers=me).status_code == 409
    assert client.get(f"/staff/days/{day}/queue", headers=me).status_code == 403

    asked = client.get("/staff/links", headers=doctor).json()
    link = next(k for k in asked if k["status"] == "EN_ATTENTE")
    assert client.get("/notifications", headers=doctor).json()[0]["kind"] == "LIEN_DEMANDE"
    url = f"/staff/links/{link['id']}"
    # Ni la secrétaire elle-même, ni un autre médecin ne peuvent accepter.
    assert client.put(url, json={"accept": True}, headers=me).status_code == 403
    assert client.put(url, json={"accept": True}, headers=auth(world.doctor2)).status_code == 404
    assert client.put(url, json={"accept": True}, headers=doctor).status_code == 200
    assert client.get(f"/staff/days/{day}/queue", headers=me).status_code == 200

    assert client.delete(url, headers=doctor).status_code == 200
    assert client.get(f"/staff/days/{day}/queue", headers=me).status_code == 403


def test_refused_secretary_keeps_no_access(client, world, day):
    me = bearer(new_secretary(client))
    client.post("/staff/links", json={"doctor_id": world.doctor.id}, headers=me)
    link = client.get("/staff/links", headers=me).json()[0]
    client.put(f"/staff/links/{link['id']}", json={"accept": False}, headers=auth(world.doctor))
    assert client.get("/staff/links", headers=me).json()[0]["status"] == "REFUSE"
    assert client.get("/staff/days", headers=me).json() == []


def test_messages_reach_only_the_team(client, world):
    send = {"text": "Pause de dix minutes"}
    assert client.post("/staff/messages", json=send, headers=auth(world.doctor)).status_code == 204
    note = client.get("/notifications", headers=auth(world.secretary)).json()[0]
    assert (note["kind"], note["payload"]["text"]) == ("CABINET_MESSAGE", send["text"])
    assert client.get("/notifications", headers=auth(world.other_secretary)).json() == []
    body = {**send, "doctor_id": world.doctor.id}
    url = "/staff/messages"
    assert client.post(url, json=body, headers=auth(world.other_secretary)).status_code == 403
    client.post("/notifications/read", headers=auth(world.secretary))
    note = client.get("/notifications", headers=auth(world.secretary)).json()[0]
    assert note["read_at"] is not None


def test_password_change_closes_old_sessions(client, world):
    p = world.patients[0]
    old = client.post("/auth/login", json={"email": p.email, "password": PASSWORD}).json()
    stale = {"Authorization": auth(p)["Authorization"]}
    bad = {"current": "faux", "new": "Nouveau-mot-de-passe-1"}
    r = client.post("/auth/me/password", json=bad, headers=bearer(old))
    assert r.json()["error"]["code"] == "WRONG_PASSWORD"
    import time

    time.sleep(1.1)  # les jetons sont datés à la seconde
    good = {"current": PASSWORD, "new": "Nouveau-mot-de-passe-1"}
    new = client.post("/auth/me/password", json=good, headers=bearer(old)).json()
    assert client.get("/auth/me", headers=stale).status_code == 401
    assert client.get("/auth/me", headers=bearer(new)).status_code == 200


def body_for(world, clock, **extra):
    start = clock.now
    return {"doctor_id": world.doctor.id, "starts_at": start.isoformat(), **extra}


def test_day_advice_explains_its_numbers(staff, world, clock, db):
    chosen = {"weather": "PLUIE", "transport": "GREVE", "team": "REDUITE"}
    end = (clock.now + timedelta(hours=5)).isoformat()
    body = body_for(world, clock, ends_at=end, pause_minutes=60, conditions=chosen)
    advice = staff("post", "/day-advice", body)
    assert (advice["control_minutes"], advice["consultation_minutes"]) == (11, 22)
    assert advice["max_tickets"] == int(240 / 16.5)
    assert {e["code"] for e in advice["travel_effects"]} == {"PLUIE", "GREVE"}
    assert advice["weather"] is None  # météo coupée : jamais inventée
    snapshot = WeatherSnapshot(commune_id=world.near.id, fetched_at=clock.now, code=95)
    snapshot.rain_mm, snapshot.temperature, snapshot.wind_kmh = 6, 14, 30
    db.add(snapshot)
    db.commit()
    suggested = staff("post", "/day-advice", body_for(world, clock))["suggested"]
    assert (suggested["weather"], suggested["period"]) == ("ORAGE", "FERIE")  # 12 janvier


def test_day_conditions_change_the_departure(client, staff, world, clock):
    chosen = {"weather": "PLUIE", "transport": "GREVE"}
    note = "Entrée par la cour"
    body = body_for(world, clock, conditions=chosen, note=note, seats=6)
    day = staff("post", "/days", body, 201)
    assert day["conditions"]["transport"] == "GREVE" and day["seats"] == 6
    ticket = {"doctor_id": world.doctor.id, "motif": "CONTROLE", "description": "Contrôle"}
    seen = {}
    for patient, car in ((world.patients[0], True), (world.patients[1], False)):
        ticket["at"] = (clock.now + timedelta(minutes=30 * len(seen))).isoformat()
        r = client.post("/tickets", json={**ticket, "has_vehicle": car}, headers=auth(patient))
        seen[car] = r.json()["travel"]
        assert r.json()["day_note"] == note
    assert seen[True]["reasons"] == ["PLUIE"]
    assert set(seen[False]["reasons"]) == {"PLUIE", "GREVE"}


def test_pause_and_end_time(client, staff, world, clock, take, day):
    at = lambda m: (clock.now + timedelta(minutes=m)).isoformat()  # noqa: E731
    first, second = take(world.patients[0]), take(world.patients[1])
    change = {"pause_at": at(10), "pause_minutes": 30, "ends_at": at(90)}
    queue = staff("patch", f"/days/{day}", change)
    # Le médecin finit avec le premier (20 min), fait sa pause (30 min), puis reprend.
    assert queue["tickets"][1]["estimated_at"][:16] == at(50)[:16]
    assert (first["number"], second["number"]) == (1, 2)
    take(world.patients[2])
    assert take(world.patients[3], expected=409)["error"]["code"] == "SLOT_TAKEN"
    staff("patch", f"/days/{day}", {"pause_at": at(500), "pause_minutes": 30}, 422)
    cleared = {"pause_at": None, "pause_minutes": None, "ends_at": None}
    assert staff("patch", f"/days/{day}", cleared)["day"]["pause_at"] is None


def test_delay_by_arrival_time_tells_everyone(client, staff, world, clock, take, day):
    take(world.patients[0])
    arrives = (clock.now + timedelta(minutes=7)).isoformat()
    queue = staff("put", f"/days/{day}/delay", {"arrives_at": arrives})
    assert queue["tickets"][0]["estimated_at"][:16] == arrives[:16]
    inbox = client.get("/notifications", headers=auth(world.patients[0])).json()
    assert inbox[0]["kind"] == "MEDECIN_EN_RETARD"  # même pour sept minutes
    assert (
        client.get("/notifications", headers=auth(world.doctor)).json()[0]["kind"]
        == "CABINET_RETARD"
    )
    late = (clock.now + timedelta(hours=9)).isoformat()
    staff("put", f"/days/{day}/delay", {"arrives_at": late}, 422)
    staff("put", f"/days/{day}/delay", {"arrives_at": arrives, "minutes": 5}, 422)
    staff("put", f"/days/{day}/delay", {"minutes": 0})


def test_patient_record_is_complete_and_private(client, staff, world, clock, take, day):
    ticket = take(world.patients[0], description="Toux")
    staff("post", "/tickets/check-in", {"code": ticket["code"]})
    clock.advance(5)
    staff("post", f"/days/{day}/call-next")
    staff("post", f"/tickets/{ticket['id']}/transitions", {"to": "EN_CONSULTATION"})
    clock.advance(12)
    staff("post", f"/tickets/{ticket['id']}/transitions", {"to": "TERMINE"})
    again = take(world.patients[0], description="Contrôle")
    client.post(f"/tickets/{again['id']}/cancel", headers=auth(world.patients[0]))
    url = f"/patients/{world.patients[0].id}"
    record = staff("get", url)
    assert (record["honoured_visits"], record["excused_visits"]) == (1, 1)
    assert record["average_consultation_minutes"] == 12
    assert [v["description"] for v in record["visits"]] == ["Contrôle", "Toux"]
    assert record["visits"][1]["wait_minutes"] == 5
    for other in (world.other_secretary, world.doctor2):
        staff("get", url, None, 404, other)


def test_report_compares_two_periods(staff, world, clock, take, day):
    ticket = take(world.patients[0])
    staff("post", f"/tickets/{ticket['id']}/transitions", {"to": "ABSENT"})
    report = staff("get", "/stats?days=7")
    assert (report["now"]["absent"], report["before"]["served"]) == (1, 0)
    assert report["now"]["absence_rate"] == 1.0
    staff("get", "/stats?days=3", None, 422)


def test_communes_are_filtered_by_wilaya(client, world):
    assert client.get("/wilayas").json()[0]["code"] == 6
    assert len(client.get("/communes?wilaya=6").json()) == 7
    assert client.get("/communes?wilaya=16").json() == []
    assert client.get("/communes").status_code == 422


def test_a_notice_is_read_one_by_one_and_only_by_its_owner(client, world):
    for text in ("Un", "Deux"):
        client.post("/staff/messages", json={"text": text}, headers=auth(world.doctor))
    two, one = client.get("/notifications", headers=auth(world.secretary)).json()[:2]
    assert two["payload"]["from_id"] == world.doctor.id
    body = {"ids": [one["id"]]}
    client.post("/notifications/read", json=body, headers=auth(world.other_secretary))
    assert client.get("/notifications", headers=auth(world.secretary)).json()[1]["read_at"] is None
    client.post("/notifications/read", json=body, headers=auth(world.secretary))
    two, one = client.get("/notifications", headers=auth(world.secretary)).json()[:2]
    assert one["read_at"] is not None and two["read_at"] is None


def test_a_request_can_be_answered_from_its_notice(client, world):
    me = auth(world.other_secretary)
    client.post("/staff/links", json={"doctor_id": world.doctor.id}, headers=me)
    note = client.get("/notifications", headers=auth(world.doctor)).json()[0]
    assert note["kind"] == "LIEN_DEMANDE"
    url = f"/staff/links/{note['payload']['link_id']}"
    # La secrétaire ne s'accepte pas elle-même : c'était le blocage de deux comptes mélangés.
    assert client.put(url, json={"accept": True}, headers=me).status_code == 403
    assert client.put(url, json={"accept": True}, headers=auth(world.doctor)).status_code == 200


def test_each_number_is_the_one_its_owner_typed(client, world):
    """Le cabinet, le médecin et la secrétaire ont chacun leur numéro, visible au bon endroit."""
    doctor, secretary = auth(world.doctor), auth(world.secretary)
    client.patch("/auth/me", json={"phone": "0555112233"}, headers=doctor)
    client.patch("/auth/me", json={"phone": "0666112233"}, headers=secretary)
    mine = client.get("/auth/me", headers=doctor).json()
    place = {**mine["practice"], "commune_id": mine["practice"]["commune"]["id"]}
    fields = ("name", "address", "commune_id")
    client.put(
        "/auth/me/practice",
        json={**{k: place[k] for k in fields}, "phone": "034556677"},
        headers=doctor,
    )
    doctors = client.get("/doctors", headers=auth(world.patients[0])).json()
    seen = next(d for d in doctors if d["id"] == world.doctor.id)
    assert (seen["phone"], seen["practice"]["phone"]) == ("0555112233", "034556677")
    link = client.get("/staff/links", headers=doctor).json()[0]
    assert link["person"]["phone"] == "0666112233"
    # Le numéro de la secrétaire reste au cabinet.
    assert "0666112233" not in str(doctors)


def test_a_refused_request_can_be_sent_again(client, world):
    me = auth(world.other_secretary)
    body = {"doctor_id": world.doctor.id}
    link = client.post("/staff/links", json=body, headers=me).json()[0]
    assert client.post("/staff/links", json=body, headers=me).status_code == 409
    url = f"/staff/links/{link['id']}"
    client.put(url, json={"accept": False}, headers=auth(world.doctor))
    again = client.post("/staff/links", json=body, headers=me)
    assert (again.status_code, again.json()[0]["status"]) == (201, "EN_ATTENTE")
    assert client.put(url, json={"accept": True}, headers=auth(world.doctor)).status_code == 200
