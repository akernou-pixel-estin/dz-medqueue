"""Parcours de la file, de la requête HTTP jusqu'à PostgreSQL."""

from datetime import datetime

from tests.conftest import auth


def by_number(queue: dict) -> dict:
    return {t["number"]: t for t in queue["tickets"]}


def minutes_after(clock_start: datetime, iso: str) -> int:
    return round((datetime.fromisoformat(iso) - clock_start).total_seconds() / 60)


def test_patient_takes_a_ticket_and_sees_a_realistic_time(client, world, take, clock):
    first = take(world.patients[0])
    second = take(world.patients[1], "CONTROLE")
    assert (first["number"], first["people_ahead"]) == (1, 0)
    assert (second["number"], second["people_ahead"]) == (2, 1)
    assert minutes_after(clock.now, second["estimated_at"]) == 20
    # Le code du QR est aléatoire et ne contient rien sur le patient.
    assert len(second["code"]) >= 20 and second["code"] != first["code"]
    assert second["travel"]["approximate"] is True  # OSRM coupé : trajet estimé
    assert second["travel"]["reasons"] == []  # météo inconnue : jamais inventée


def test_same_patient_cannot_hold_two_tickets(world, take):
    take(world.patients[0])
    assert take(world.patients[0], expected=409)["error"]["code"] == "TICKET_ALREADY_OPEN"


def test_full_consultation_then_cascade(staff, world, day, take, clock):
    a, b, c = (take(p) for p in world.patients[:3])
    start = clock.now
    staff("post", "/tickets/check-in", {"code": a["code"]})
    q = staff("post", f"/days/{day}/call-next")
    assert by_number(q)[1]["state"] == "APPELE"
    staff("post", f"/tickets/{a['id']}/transitions", {"to": "EN_CONSULTATION"})
    clock.advance(35)  # 15 minutes de plus que prévu
    q = staff("post", f"/tickets/{a['id']}/transitions", {"to": "TERMINE"})
    times = {n: minutes_after(start, t["estimated_at"]) for n, t in by_number(q).items() if n > 1}
    assert times == {2: 35, 3: 55}
    assert [t["number"] for t in q["tickets"]] == [2, 3, 1]


def test_absence_recalculates_and_notifies_the_next_patients(client, staff, world, take, clock):
    a, b = take(world.patients[0]), take(world.patients[1])
    staff("post", "/tickets/check-in", {"code": b["code"]})
    q = staff("post", f"/tickets/{a['id']}/transitions", {"to": "ABSENT"})
    assert minutes_after(clock.now, by_number(q)[2]["estimated_at"]) == 0
    inbox = client.get("/notifications", headers=auth(world.patients[1])).json()
    assert inbox[0]["kind"] == "HEURE_MODIFIEE" and inbox[0]["ticket_id"] == b["id"]


def test_illegal_transitions_are_refused(staff, world, take):
    t = take(world.patients[0])
    url = f"/tickets/{t['id']}/transitions"
    for to in ("EN_CONSULTATION", "TERMINE"):
        assert staff("post", url, {"to": to}, 409)["error"]["code"] == "ILLEGAL_TRANSITION"
    staff("post", url, {"to": "ABSENT"})
    for to in ("EN_CONSULTATION", "TERMINE", "ABSENT"):
        staff("post", url, {"to": to}, 409)
    staff("post", url, {"to": "APPELE"}, 422)  # l'appel passe par « suivant »


def test_present_patient_goes_first_and_the_late_one_keeps_the_place(
    client, staff, world, day, take
):
    late, present = take(world.patients[0]), take(world.patients[1])
    assert staff("post", f"/days/{day}/call-next", None, 409)["error"]["code"] == "NO_PATIENT_READY"
    staff("post", "/tickets/check-in", {"code": present["code"]})
    q = by_number(staff("post", f"/days/{day}/call-next"))
    assert (q[2]["state"], q[1]["state"]) == ("APPELE", "EN_ATTENTE")
    assert q[1]["people_ahead"] == 1
    kinds = [
        n["kind"] for n in client.get("/notifications", headers=auth(world.patients[0])).json()
    ]
    assert "PATIENT_SUIVANT_APPELE" in kinds and "ABSENT" not in kinds
    again = staff("post", f"/days/{day}/call-next", None, 409)
    assert again["error"]["code"] == "CONSULTATION_IN_PROGRESS"
    assert late["id"] != present["id"]


def test_emergency_waits_for_validation_then_goes_first(staff, world, day, take):
    take(world.patients[0])
    urgent = take(world.patients[1], "URGENCE", description="Fièvre")
    assert urgent["urgency"] == "A_VALIDER" and urgent["people_ahead"] == 1
    q = staff("put", f"/tickets/{urgent['id']}/urgency", {"decision": "IMMEDIATE"})
    assert [t["number"] for t in q["tickets"]] == [2, 1]
    again = staff("put", f"/tickets/{urgent['id']}/urgency", {"decision": "REFUS"}, 409)
    assert again["error"]["code"] == "URGENCY_ALREADY_DECIDED"


def test_returning_absent_patient_gets_a_new_ticket_at_the_end(staff, world, take):
    a = take(world.patients[0])
    take(world.patients[1])
    staff("post", f"/tickets/{a['id']}/transitions", {"to": "ABSENT"})
    q = by_number(staff("post", f"/tickets/{a['id']}/reissue", None, 201))
    assert q[1]["state"] == "ABSENT"
    assert q[3]["state"] == "EN_ATTENTE" and q[3]["previous_ticket_id"] == a["id"]
    assert q[3]["people_ahead"] == 1


def test_doctor_delay_moves_everyone_and_ends_at_the_next_call(
    client, staff, world, day, take, clock
):
    a = take(world.patients[0])
    before = client.get(f"/tickets/{a['id']}", headers=auth(world.patients[0])).json()
    q = staff("put", f"/days/{day}/delay", {"minutes": 30}, who=world.doctor)
    assert minutes_after(clock.now, by_number(q)[1]["estimated_at"]) == 30
    after = client.get(f"/tickets/{a['id']}", headers=auth(world.patients[0])).json()
    moved = datetime.fromisoformat(after["leave_at"]) - datetime.fromisoformat(before["leave_at"])
    assert moved.total_seconds() == 30 * 60
    inbox = client.get("/notifications", headers=auth(world.patients[0])).json()
    assert inbox[0]["kind"] == "MEDECIN_EN_RETARD"
    staff("post", "/tickets/check-in", {"code": a["code"]})
    assert staff("post", f"/days/{day}/call-next")["day"]["resume_at"] is None


def test_duration_change_moves_the_queue(staff, world, day, take, clock):
    a = take(world.patients[0])
    take(world.patients[1])
    q = staff("put", f"/tickets/{a['id']}/duration", {"duration_minutes": 45})
    assert minutes_after(clock.now, by_number(q)[2]["estimated_at"]) == 45
    q = by_number(staff("patch", f"/days/{day}", {"consultation_minutes": 15}))
    # La durée réglée à la main pour le premier patient est gardée.
    assert (q[1]["duration_minutes"], q[2]["duration_minutes"]) == (45, 15)


def test_patient_cancel_is_not_counted_as_a_missed_visit(client, staff, world, day, take):
    t = take(world.patients[0])
    r = client.post(f"/tickets/{t['id']}/cancel", headers=auth(world.patients[0]))
    assert r.json()["state"] == "ABSENT"
    detail = staff("get", f"/tickets/{t['id']}")
    assert detail["missed_visits"] == 0 and detail["ticket"]["absence_excused"] is True
    s = staff("get", f"/days/{day}/stats")
    assert (s["absent"], s["cancelled"]) == (0, 1)


def test_risk_is_visible_to_staff_with_reasons_and_never_changes_the_order(staff, world, day, take):
    p = world.patients[0]
    for _ in range(3):
        t = take(p)
        staff("post", f"/tickets/{t['id']}/transitions", {"to": "ABSENT"})
    take(p)
    mine = take(world.patients[1])
    waiting = staff("get", f"/days/{day}/queue")["tickets"][:2]
    assert [t["number"] for t in waiting] == [4, 5]
    assert waiting[0]["risk"]["level"] == "ELEVE"
    reasons = {r["code"]: r["value"] for r in waiting[0]["risk"]["reasons"]}
    assert reasons["ABSENCES"] == 3 and "HABITUEL" in reasons
    # Un nouveau patient part du taux du cabinet, sans porter les absences d'un autre.
    other = waiting[1]["risk"]
    assert "ABSENCES" not in {r["code"] for r in other["reasons"]}
    assert other["score"] < waiting[0]["risk"]["score"]
    assert "risk" not in mine


def test_walk_in_and_closing_the_day(staff, day):
    body = {"patient_name": "Personne Sans Compte", "motif": "URGENCE"}
    t = staff("post", f"/days/{day}/tickets", body, 201)["ticket"]
    assert t["urgency"] == "VALIDEE" and t["risk"] is None
    assert staff("post", f"/days/{day}/close", {}, 409)["error"]["code"] == "PATIENTS_WAITING"
    q = staff("post", f"/days/{day}/close", {"force": True})
    assert q["tickets"][0]["absence_reason"] == "JOURNEE_CLOTUREE"
    staff("post", f"/days/{day}/tickets", body, 409)


def test_day_stats_come_from_real_timestamps(staff, day, clock):
    body = {"patient_name": "Personne", "motif": "CONTROLE"}
    t = staff("post", f"/days/{day}/tickets", body, 201)["ticket"]
    clock.advance(12)
    staff("post", f"/days/{day}/call-next")
    staff("post", f"/tickets/{t['id']}/transitions", {"to": "EN_CONSULTATION"})
    clock.advance(9)
    staff("post", f"/tickets/{t['id']}/transitions", {"to": "TERMINE"})
    s = staff("get", f"/days/{day}/stats")
    assert (s["served"], s["average_wait_minutes"], s["average_consultation_minutes"]) == (1, 12, 9)
    assert staff("get", "/stats")["now"]["served"] == 1


def test_cancelled_tickets_free_their_place_but_not_forever(client, staff, world, day, take):
    staff("patch", f"/days/{day}", {"max_tickets": 1})
    me = world.patients[0]
    for _ in range(3):
        t = take(me)
        client.post(f"/tickets/{t['id']}/cancel", headers=auth(me))
    assert take(me, expected=409)["error"]["code"] == "TOO_MANY_TICKETS"
    take(world.patients[1])
    assert take(world.patients[2], expected=409)["error"]["code"] == "DAY_FULL"


def test_forgotten_open_day_is_hidden_from_patients_but_can_be_closed(
    client, staff, world, day, take, clock
):
    clock.advance(24 * 60)
    take(world.patients[0], expected=409)
    doctors = client.get("/doctors", headers=auth(world.patients[0])).json()
    assert not any(d["open_today"] or d["published"] for d in doctors)
    staff("post", f"/days/{day}/close", {"force": True})


def test_absent_walk_in_is_reissued_only_once(staff, day):
    t = staff("post", f"/days/{day}/tickets", {"patient_name": "Ali", "motif": "CONTROLE"}, 201)
    ticket_id = t["ticket"]["id"]
    staff("post", f"/tickets/{ticket_id}/transitions", {"to": "ABSENT"})
    staff("post", f"/tickets/{ticket_id}/reissue", None, 201)
    again = staff("post", f"/tickets/{ticket_id}/reissue", None, 409)
    assert again["error"]["code"] == "TICKET_ALREADY_REISSUED"


def test_refused_emergency_follows_consultation_duration(staff, world, day, take):
    t = take(world.patients[0], "URGENCE")
    staff("put", f"/tickets/{t['id']}/urgency", {"decision": "REFUS"})
    q = staff("patch", f"/days/{day}", {"emergency_minutes": 40, "consultation_minutes": 25})
    assert q["tickets"][0]["duration_minutes"] == 25


def test_called_patient_cannot_cancel_to_erase_the_absence(client, staff, world, day, take):
    t = take(world.patients[0])
    staff("post", "/tickets/check-in", {"code": t["code"]})
    staff("post", f"/days/{day}/call-next")
    r = client.post(f"/tickets/{t['id']}/cancel", headers=auth(world.patients[0]))
    assert r.status_code == 409


def test_overtaken_patient_is_told_once(client, staff, world, day, take):
    take(world.patients[0])
    for p in world.patients[1:3]:
        t = take(p)
        staff("post", "/tickets/check-in", {"code": t["code"]})
        staff("post", f"/days/{day}/call-next")
        staff("post", f"/tickets/{t['id']}/transitions", {"to": "EN_CONSULTATION"})
        staff("post", f"/tickets/{t['id']}/transitions", {"to": "TERMINE"})
    inbox = client.get("/notifications", headers=auth(world.patients[0])).json()
    assert [n["kind"] for n in inbox].count("PATIENT_SUIVANT_APPELE") == 1


def test_patient_list_ignores_cancellation_as_a_visit(client, staff, world, take):
    t = take(world.patients[0])
    client.post(f"/tickets/{t['id']}/cancel", headers=auth(world.patients[0]))
    row = staff("get", "/patients?search=Patient")[0]
    assert (row["last_visit_at"], row["missed_visits"]) == (None, 0)
