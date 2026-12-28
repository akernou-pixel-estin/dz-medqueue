"""La secrétaire tient la file, le médecin prévient et ajuste. Symptômes et risque par l'API."""

from datetime import date

import pytest

from tests.conftest import auth, ticket_body


def arrive(staff, ticket):
    staff("post", "/tickets/check-in", {"code": ticket["code"]})


def test_the_doctor_cannot_drive_the_queue(client, staff, world, day, take, clock):
    t = take(world.patients[0])
    arrive(staff, t)
    refused = [
        ("post", "/days", {"starts_at": clock.now.isoformat()}),
        ("post", f"/days/{day}/close", {"force": True}),
        ("post", f"/days/{day}/call-next", None),
        ("post", f"/days/{day}/tickets", {"patient_name": "Ali", "motif": "CONTROLE"}),
        ("post", f"/tickets/{t['id']}/transitions", {"to": "ABSENT"}),
        ("post", f"/tickets/{t['id']}/reissue", None),
        ("put", f"/tickets/{t['id']}/arrival", {"arrived": False}),
        ("patch", f"/days/{day}", {"conditions": {"weather": "SOLEIL"}}),
        ("patch", f"/days/{day}", {"seats": 4}),
    ]
    for method, path, body in refused:
        staff(method, path, body, expected=403, who=world.doctor)
    assert staff("get", f"/days/{day}/queue")["tickets"][0]["state"] == "EN_ATTENTE"


def test_the_doctor_adjusts_what_is_his(staff, world, day, take):
    t = take(world.patients[0])
    change = {"consultation_minutes": 25, "max_tickets": 12, "note": "Venez à jeun"}
    q = staff("patch", f"/days/{day}", change, who=world.doctor)
    assert (q["day"]["max_tickets"], q["tickets"][0]["duration_minutes"]) == (12, 25)
    staff("put", f"/tickets/{t['id']}/duration", {"duration_minutes": 40}, who=world.doctor)


def test_signal_reaches_the_secretary_and_ends_with_her_action(client, staff, world, day, take):
    def signal(kind, expected=200):
        return staff("post", f"/days/{day}/signal", {"signal": kind}, expected, world.doctor)

    first = take(world.patients[0])
    arrive(staff, first)
    signal("FINI", 409)  # personne en consultation
    assert signal("PRET")["day"]["signal"] == "PRET"
    signal("PRET")  # répété : un seul message
    told = client.get("/notifications", headers=auth(world.secretary)).json()
    assert [n["kind"] for n in told].count("CABINET_SIGNAL") == 1
    assert staff("post", f"/days/{day}/call-next")["day"]["signal"] is None
    url = f"/tickets/{first['id']}/transitions"
    staff("post", url, {"to": "EN_CONSULTATION"})
    assert signal("FINI")["tickets"][0]["state"] == "EN_CONSULTATION"  # la file n'a pas bougé
    assert staff("post", url, {"to": "TERMINE"})["day"]["signal"] is None
    staff("post", f"/days/{day}/signal", {"signal": "PRET"}, expected=403)


def test_symptoms_depend_on_the_specialty(client):
    def codes(specialty):
        return {s["code"] for s in client.get(f"/symptoms?specialty={specialty}").json()}

    assert "PALPITATIONS" in codes("CARDIOLOGIE") - codes("NEUROLOGIE")
    assert "MIGRAINE" in codes("NEUROLOGIE") - codes("CARDIOLOGIE")
    assert codes("INCONNUE") == codes("GENERALISTE")
    assert "points" not in client.get("/symptoms").json()[0]


def test_a_ticket_with_chosen_symptoms_needs_no_text(staff, world, day, take):
    extra = {"symptoms": ["FIEVRE", "TOUX"], "intensity": "FORTE", "description": None}
    mine = take(world.patients[0], **extra)
    assert [s["code"] for s in mine["symptoms"]] == ["FIEVRE", "TOUX"]
    assert "severity" not in mine
    t = staff("get", f"/days/{day}/queue")["tickets"][0]
    assert t["severity"]["score"] == 58 and t["severity"]["level"] == "FORTE"
    assert {r["source"] for r in t["severity"]["reasons"]} == {"CHOISI"}


@pytest.mark.parametrize(
    "extra, code",
    [
        ({"description": None}, "VALIDATION_ERROR"),
        ({"symptoms": ["INVENTE"]}, "UNKNOWN_SYMPTOM"),
        ({"symptoms": ["TOUX"] * 11}, "VALIDATION_ERROR"),
        ({"symptoms": ["ETOUFFEMENT"]}, "DANGER_SIGNS"),
    ],
)
def test_wrong_or_dangerous_reasons_stop_before_the_ticket(client, world, day, clock, extra, code):
    body = ticket_body(world.doctor, clock.now, **extra)
    r = client.post("/tickets", json=body, headers=auth(world.patients[0]))
    assert r.json()["error"]["code"] == code
    assert client.get("/tickets/mine", headers=auth(world.patients[0])).json() == []


def test_age_and_heat_reach_the_risk(client, db, staff, world, day, take):
    world.patients[0].patient.birth_date = date(1950, 5, 1)
    db.commit()
    take(world.patients[0])
    staff("patch", f"/days/{day}", {"conditions": {"weather": "CANICULE"}})
    risk = staff("get", f"/days/{day}/queue")["tickets"][0]["risk"]
    assert risk["level"] == "ELEVE"
    assert {"CANICULE", "METEO_AGE", "METEO_A_PIED"} <= {r["code"] for r in risk["reasons"]}


def test_the_patient_knows_how_many_are_before_and_behind(client, staff, world, day, take):
    first, second, _ = (take(p) for p in world.patients[:3])

    def see(patient, ticket):
        t = client.get(f"/tickets/{ticket['id']}", headers=auth(patient)).json()
        return t["people_ahead"], t["people_behind"]

    assert see(world.patients[1], second) == (1, 1)
    arrive(staff, first)
    staff("post", f"/days/{day}/call-next")
    assert see(world.patients[1], second) == (1, 1)
    staff("post", f"/tickets/{first['id']}/transitions", {"to": "ABSENT"})
    assert see(world.patients[1], second) == (0, 1)


def test_birth_date_is_asked_and_must_be_possible(client, world):
    body = {
        "email": "age@test.dz",
        "password": "Motdepasse-solide-1",
        "first_name": "Ali",
        "last_name": "Y",
        "phone": "0661234567",
    }
    assert client.post("/auth/register", json=body).status_code == 422
    wrong = {**body, "birth_date": "2090-01-01"}
    assert client.post("/auth/register", json=wrong).status_code == 422
    ok = client.post("/auth/register", json={**body, "birth_date": "1958-03-02"})
    assert ok.json()["user"]["birth_date"] == "1958-03-02"
