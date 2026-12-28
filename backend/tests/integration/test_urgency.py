"""Urgence : personne n'est dépassé sans son accord, sauf danger immédiat décidé par le cabinet."""

import pytest

from tests.conftest import auth


@pytest.fixture
def line(take, world):
    """Trois patients, puis une urgence déclarée."""
    front = [take(p, description="Contrôle") for p in world.patients[:3]]
    urgent = take(world.patients[3], "URGENCE", description="Mal au ventre")
    return front, urgent


def order(staff, day):
    tickets = staff("get", f"/days/{day}/queue")["tickets"]
    return [t["number"] for t in tickets if t["state"] == "EN_ATTENTE"]


def decide(staff, ticket, decision, expected=200):
    return staff("put", f"/tickets/{ticket['id']}/urgency", {"decision": decision}, expected)


def reply(client, patient, ticket, accept):
    mine = client.get(f"/tickets/{ticket['id']}", headers=auth(patient)).json()
    url = f"/exchanges/{mine['exchange']['id']}/answer"
    return client.post(url, json={"accept": accept}, headers=auth(patient))


def kinds(client, user):
    return [n["kind"] for n in client.get("/notifications", headers=auth(user)).json()]


def test_everyone_in_front_is_asked_and_nobody_moves_yet(client, staff, world, day, line):
    front, urgent = line
    queue = decide(staff, urgent, "ACCORD")
    asked = next(t for t in queue["tickets"] if t["number"] == 4)["requests"]
    assert [(r["number"], r["status"]) for r in asked] == [(n, "PROPOSE") for n in (1, 2, 3)]
    assert order(staff, day) == [1, 2, 3, 4]
    for patient in world.patients[:3]:
        assert kinds(client, patient)[0] == "URGENCE_DEMANDE"
    seen = client.get(f"/tickets/{front[0]['id']}", headers=auth(world.patients[0])).json()
    assert (seen["exchange"]["kind"], seen["exchange"]["role"]) == ("URGENCE", "CEDER")


def test_urgent_patient_moves_past_each_neighbour_who_accepts(client, staff, world, day, line):
    front, urgent = line
    decide(staff, urgent, "ACCORD")
    # Le premier dit oui : l'urgence ne peut pas encore avancer, deux personnes sont entre eux.
    reply(client, world.patients[0], front[0], True)
    assert order(staff, day) == [1, 2, 3, 4]
    reply(client, world.patients[2], front[2], True)
    assert order(staff, day) == [1, 2, 4, 3]
    reply(client, world.patients[1], front[1], True)
    assert order(staff, day) == [4, 1, 2, 3]
    assert kinds(client, world.patients[0])[0] == "URGENCE_CEDE"
    assert kinds(client, world.patients[3])[0] == "URGENCE_AVANCE"
    assert kinds(client, world.secretary)[0] == "CABINET_ACCORD"


def test_a_refusal_blocks_the_way(client, staff, world, day, line):
    front, urgent = line
    decide(staff, urgent, "ACCORD")
    reply(client, world.patients[1], front[1], False)
    reply(client, world.patients[0], front[0], True)
    reply(client, world.patients[2], front[2], True)
    assert order(staff, day) == [1, 2, 4, 3]
    # Redemander ne dérange pas celui qui a déjà refusé.
    decide(staff, urgent, "ACCORD")
    seen = client.get(f"/tickets/{front[1]['id']}", headers=auth(world.patients[1])).json()
    assert seen["exchange"] is None


def test_silence_keeps_the_place_and_can_be_asked_again(client, staff, world, day, line, clock):
    front, urgent = line
    decide(staff, urgent, "ACCORD")
    clock.advance(6)
    queue = staff("get", f"/days/{day}/queue")
    asked = next(t for t in queue["tickets"] if t["number"] == 4)["requests"]
    assert {r["status"] for r in asked} == {"SANS_REPONSE"}
    assert order(staff, day) == [1, 2, 3, 4]
    decide(staff, urgent, "ACCORD")
    assert reply(client, world.patients[2], front[2], True).status_code == 200
    assert order(staff, day) == [1, 2, 4, 3]


def test_immediate_danger_goes_first_without_waiting(client, staff, world, day, line):
    _, urgent = line
    decide(staff, urgent, "ACCORD")
    queue = decide(staff, urgent, "IMMEDIATE")
    assert order(staff, day) == [4, 1, 2, 3]
    assert queue["tickets"][0]["priority"] and queue["tickets"][0]["requests"] == []
    assert kinds(client, world.patients[0])[0] == "URGENCE_DEVANT"
    seen = client.get("/tickets/mine", headers=auth(world.patients[0])).json()[0]
    assert seen["exchange"] is None
    decide(staff, urgent, "REFUS", 409)


def test_desk_records_the_answer_of_someone_present_only(client, staff, world, day, take):
    away = take(world.patients[0])
    body = {"patient_name": "Personne Présente", "motif": "CONSULTATION"}
    staff("post", f"/days/{day}/tickets", body, 201)
    urgent = take(world.patients[1], "URGENCE")
    asked = decide(staff, urgent, "ACCORD")["tickets"][2]["requests"]
    assert [r["can_record"] for r in asked] == [False, True]
    staff("put", f"/exchanges/{asked[0]['id']}", {"accept": True}, 403)
    staff("put", f"/exchanges/{asked[1]['id']}", {"accept": True}, 403, world.other_secretary)
    staff("put", f"/exchanges/{asked[1]['id']}", {"accept": True})
    assert order(staff, day) == [1, 3, 2]
    staff("post", "/tickets/check-in", {"code": away["code"]})
    staff("put", f"/exchanges/{asked[0]['id']}", {"accept": True})
    assert order(staff, day) == [3, 1, 2]


def test_one_urgency_never_overtakes_another(client, staff, world, day, line, take):
    _, first = line
    second = take(world.patients[4], "URGENCE")
    decide(staff, first, "ACCORD")
    queue = decide(staff, second, "ACCORD")
    assert queue["tickets"][4]["requests"] == []


def test_desk_can_declare_an_urgency_the_patient_did_not_mention(client, staff, world, day, line):
    front, _ = line
    queue = decide(staff, front[1], "ACCORD")
    ticket = next(t for t in queue["tickets"] if t["number"] == 2)
    assert (ticket["motif"], ticket["urgency"]) == ("URGENCE", "VALIDEE")
    assert [r["number"] for r in ticket["requests"]] == [1]


def test_only_the_asked_patient_can_answer(client, staff, world, line):
    front, urgent = line
    decide(staff, urgent, "ACCORD")
    mine = client.get(f"/tickets/{front[0]['id']}", headers=auth(world.patients[0])).json()
    url = f"/exchanges/{mine['exchange']['id']}/answer"
    for other in (world.patients[1], world.patients[3], world.secretary):
        assert client.post(url, json={"accept": True}, headers=auth(other)).status_code == 403


def test_leaving_opens_the_way(client, staff, world, day, line):
    front, urgent = line
    decide(staff, urgent, "ACCORD")
    reply(client, world.patients[1], front[1], True)
    client.post(f"/tickets/{front[2]['id']}/cancel", headers=auth(world.patients[2]))
    assert order(staff, day) == [1, 4, 2]
    assert "CABINET_ANNULE" in kinds(client, world.doctor)
