"""Choix du jour et de l'heure, semaine du cabinet, week-end et ajout sur place.

L'horloge des tests est au lundi 12 janvier 2026, 8 h UTC, donc 9 h à Alger.
"""

from datetime import datetime, timedelta

import pytest

from app.models import PatientProfile
from tests.conftest import auth, ticket_body

MONDAY, TUESDAY, FRIDAY = "2026-01-12", "2026-01-13", "2026-01-16"
USUAL = [
    {"weekday": n, "opens": "09:00", "closes": "13:00", "pause_at": None, "pause_minutes": None}
    for n in (6, 0, 1, 2, 3)
]


def local(day: str, hour: str) -> datetime:
    return datetime.fromisoformat(f"{day}T{hour}:00+01:00")


@pytest.fixture
def url(world):
    return f"/doctors/{world.doctor.id}"


@pytest.fixture
def week(staff, url):
    return staff("put", f"{url}/week", {"hours": USUAL})


@pytest.fixture
def agenda(client, url):
    def _get(patient, motif="CONSULTATION", **extra):
        body = {"motif": motif, "description": "Mal au dos", **extra}
        r = client.post(f"{url}/agenda", json=body, headers=auth(patient))
        assert r.status_code == 200, r.text
        return {d["day"]: d for d in r.json()["days"]}

    return _get


@pytest.fixture
def book(client, world):
    def _book(patient, at, expected=201, **extra):
        body = ticket_body(world.doctor, at, **extra)
        r = client.post("/tickets", json=body, headers=auth(patient))
        assert r.status_code == expected, r.text
        return r.json()

    return _book


def test_eight_days_are_shown_and_the_weekend_is_closed(week, agenda, world):
    days = agenda(world.patients[0])
    assert list(days) == [f"2026-01-{n}" for n in range(12, 20)]
    closed = [d for d, x in days.items() if x["status"] == "FERME"]
    assert closed == [FRIDAY, "2026-01-17"]
    assert len(days[TUESDAY]["times"]) == 10  # 12 consultations de 20 min, dont 2 gardées


def test_a_doctor_without_a_week_offers_nothing(client, agenda, world):
    assert {d["status"] for d in agenda(world.patients[0]).values()} == {"FERME"}
    d = client.get("/doctors", headers=auth(world.patients[0])).json()[0]
    assert (d["published"], d["next_slot_at"], d["is_full"]) == (False, None, False)


def test_today_leaves_time_for_the_journey(week, agenda, db, world, clock):
    far, p = agenda(world.patients[0]), world.patients[1]
    db.get(PatientProfile, p.id).commune_id = world.near.id
    db.commit()
    near = agenda(p)
    first = lambda d: datetime.fromisoformat(d[MONDAY]["times"][0])  # noqa: E731
    assert first(near) >= clock.now + timedelta(minutes=20)
    assert first(far) > first(near)
    # Demain, tout le monde a le temps : mêmes heures.
    assert far[TUESDAY]["times"] == near[TUESDAY]["times"]


def test_order_follows_the_chosen_hour_not_the_ticket_number(week, book, staff, world, clock):
    late = book(world.patients[0], local(TUESDAY, "11:00"))
    early = book(world.patients[1], local(TUESDAY, "09:20"))
    assert (late["number"], early["number"]) == (1, 2)
    assert early["people_ahead"] == 0 and early["day_open"] is False
    q = staff("get", f"/days/{late['day_id']}/queue")
    assert [t["number"] for t in q["tickets"]] == [2, 1]
    assert [t["estimated_at"] for t in q["tickets"]] == [early["planned_at"], late["planned_at"]]


def test_a_taken_hour_disappears_and_comes_back_after_a_cancel(client, week, book, agenda, world):
    p, other = world.patients[:2]
    at = local(TUESDAY, "09:20")
    t = book(p, at)
    offered = [datetime.fromisoformat(x) for x in agenda(other)[TUESDAY]["times"]]
    assert at not in offered and local(TUESDAY, "09:00") in offered
    refused = book(other, at + timedelta(minutes=10), 409)
    assert refused["error"]["code"] == "SLOT_TAKEN"
    client.post(f"/tickets/{t['id']}/cancel", headers=auth(p))
    book(other, at)


def test_one_ticket_a_day_per_doctor_and_seven_days_at_most(week, book, agenda, world):
    p = world.patients[0]
    assert book(p, local("2026-01-20", "09:00"), 409)["error"]["code"] == "DAY_CLOSED"
    assert book(p, local(FRIDAY, "09:00"), 409)["error"]["code"] == "DAY_CLOSED"
    assert book(p, local(TUESDAY, "12:50"), 409)["error"]["code"] == "SLOT_TAKEN"  # finit trop tard
    book(p, local(TUESDAY, "09:00"))
    again = book(p, local(TUESDAY, "11:00"), 409)
    assert again["error"]["code"] == "TICKET_ALREADY_OPEN"
    # Le jour déjà pris le dit, au lieu de proposer des heures refusées ensuite.
    days = agenda(p)
    assert days[TUESDAY]["taken"] and days[TUESDAY]["times"] == []
    book(p, local("2026-01-14", "09:00"))  # un autre jour : permis


def test_a_full_week_is_said_clearly(client, staff, url, book, agenda, world):
    one = [{**USUAL[0], "weekday": 1, "opens": "09:00", "closes": "09:20"}]
    staff("put", f"{url}/week", {"hours": one})
    book(world.patients[0], local(TUESDAY, "09:00"))
    p = world.patients[1]
    assert agenda(p)[TUESDAY]["status"] == "COMPLET"
    d = client.get("/doctors", headers=auth(p)).json()[0]
    assert (d["published"], d["is_full"], d["next_slot_at"]) == (True, True, None)


def test_two_slots_are_kept_for_serious_cases_then_given_back(
    week, agenda, book, staff, url, world, clock
):
    p = world.patients[0]
    normal = agenda(p)[TUESDAY]["times"]
    strong = {"symptoms": ["FIEVRE", "VOMISSEMENTS"], "intensity": "FORTE"}
    severe = agenda(p, **strong)[TUESDAY]["times"]
    kept = sorted(set(severe) - set(normal))
    assert len(kept) == 2
    assert book(p, datetime.fromisoformat(kept[0]), 409)["error"]["code"] == "SLOT_TAKEN"
    book(world.patients[1], datetime.fromisoformat(kept[0]), **strong)
    # Moins de deux heures avant, le créneau resté libre est pour tout le monde.
    clock.now = datetime.fromisoformat(kept[1]) - timedelta(minutes=110)
    today = staff("post", f"{url}/agenda", {"motif": "CONSULTATION"})["days"][0]
    assert kept[1] in today["times"]


# --- Vendredi et samedi


def test_a_friday_opens_only_when_the_doctor_agrees(client, week, staff, url, agenda, world):
    ask = {"day": FRIDAY, "opens": "09:00", "closes": "12:00"}
    p = world.patients[0]
    staff("post", f"{url}/openings", ask, 403, who=world.doctor)
    w = staff("post", f"{url}/openings", ask, 201)
    friday = next(d for d in w["days"] if d["day"] == FRIDAY)
    assert friday["status"] == "DEMANDE" and agenda(p)[FRIDAY]["status"] == "FERME"
    assert staff("post", f"{url}/openings", ask, 409)["error"]["code"] == "OPENING_ASKED"

    note = client.get("/notifications", headers=auth(world.doctor)).json()[0]
    assert note["kind"] == "OUVERTURE_DEMANDE"
    answer = f"/openings/{note['payload']['opening_id']}"
    staff("put", answer, {"accept": True}, 403)  # la secrétaire ne répond pas à sa place
    staff("put", answer, {"accept": True}, 404, who=world.doctor2)
    staff("put", answer, {"accept": True}, who=world.doctor)
    assert agenda(p)[FRIDAY]["status"] == "OUVERT"
    assert staff("put", answer, {"accept": False}, 409, who=world.doctor)
    inbox = client.get("/notifications", headers=auth(world.secretary)).json()
    assert inbox[0]["kind"] == "OUVERTURE_ACCEPTEE"


def test_a_refused_friday_stays_closed_and_can_be_asked_again(week, staff, url, agenda, world):
    ask = {"day": FRIDAY, "opens": "09:00", "closes": "12:00"}
    find = lambda w: next(d for d in w["days"] if d["day"] == FRIDAY)  # noqa: E731
    request = find(staff("post", f"{url}/openings", ask, 201))["request"]
    w = staff("put", f"/openings/{request['id']}", {"accept": False}, who=world.doctor)
    assert (find(w)["status"], find(w)["request"]["status"]) == ("FERME", "REFUSE")
    again = find(staff("post", f"{url}/openings", ask, 201))
    assert again["status"] == "DEMANDE"
    assert find(staff("delete", f"{url}/exceptions/{FRIDAY}"))["request"] is None


def test_the_weekend_cannot_be_opened_by_accident(staff, url, world, clock):
    weekend = {**USUAL[0], "weekday": 4}
    staff("put", f"{url}/week", {"hours": [weekend]}, 422)
    ask = {"day": TUESDAY, "opens": "09:00", "closes": "12:00"}
    assert staff("post", f"{url}/openings", ask, 422)["error"]["code"] == "NOT_WEEKEND"
    clock.now = local(FRIDAY, "09:00")
    body = {"doctor_id": world.doctor.id, "starts_at": clock.now.isoformat()}
    assert staff("post", "/days", body, 409)["error"]["code"] == "WEEKEND_CLOSED"


# --- Semaine et fermetures


def test_only_the_right_people_touch_the_week(client, week, staff, url, world):
    staff("get", f"{url}/week", expected=403, who=world.other_secretary)
    staff("put", f"{url}/week", {"hours": []}, 403, who=world.doctor2)
    staff("post", f"{url}/closings", {"day": TUESDAY}, 403, who=world.doctor)
    r = client.get(f"/staff{url}/week", headers=auth(world.patients[0]))
    assert r.status_code == 403


def test_booked_patients_keep_their_hour_when_the_week_changes(week, staff, url, book, world):
    t = book(world.patients[0], local(TUESDAY, "12:00"))
    shorter = [{**h, "closes": "12:00"} for h in USUAL]
    refused = staff("put", f"{url}/week", {"hours": shorter}, 409)
    assert refused["error"]["code"] == "DAY_HAS_PATIENTS"
    staff("put", f"{url}/week", {"hours": [h for h in USUAL if h["weekday"] != 1]}, 409)
    longer = staff("put", f"{url}/week", {"hours": [{**h, "closes": "15:00"} for h in USUAL]})
    tuesday = longer["days"][1]
    assert tuesday["day_id"] == t["day_id"] and tuesday["booked"] == 1
    assert datetime.fromisoformat(tuesday["ends_at"]) == local(TUESDAY, "15:00")


def test_closing_a_date_tells_its_patients_and_can_be_undone(
    client, week, staff, url, book, agenda, world
):
    p = world.patients[0]
    t = book(p, local(TUESDAY, "10:00"))
    body = {"day": TUESDAY}
    refused = staff("post", f"{url}/closings", body, 409)
    assert refused["error"]["code"] == "PATIENTS_WAITING"
    assert agenda(world.patients[1])[TUESDAY]["status"] == "OUVERT"  # le refus n'a rien changé
    staff("post", f"{url}/closings", {**body, "force": True})
    mine = client.get(f"/tickets/{t['id']}", headers=auth(p)).json()
    assert (mine["state"], mine["absence_reason"]) == ("ABSENT", "JOURNEE_CLOTUREE")
    assert client.get("/notifications", headers=auth(p)).json()[0]["payload"]["day"] == TUESDAY
    assert agenda(p)[TUESDAY]["status"] == "FERME"
    staff("delete", f"{url}/exceptions/{TUESDAY}")
    book(p, local(TUESDAY, "10:00"))


def test_the_secretary_opens_the_prepared_day(week, staff, book, world, clock):
    t = book(world.patients[0], local(TUESDAY, "09:20"))
    day = t["day_id"]
    assert staff("get", "/days") == []
    clock.now = local(TUESDAY, "08:50")
    not_yet = staff("post", f"/days/{day}/call-next", None, 409)
    assert not_yet["error"]["code"] == "DAY_NOT_OPEN"
    body = {
        "doctor_id": world.doctor.id,
        "starts_at": local(TUESDAY, "09:00").isoformat(),
        "ends_at": local(TUESDAY, "13:00").isoformat(),
        "consultation_minutes": 30,
    }
    opened = staff("post", "/days", body, 201)
    assert opened["id"] == day
    q = staff("get", f"/days/{day}/queue")["tickets"][0]
    assert (q["duration_minutes"], q["estimated_at"]) == (30, t["planned_at"])


def test_future_day_never_appears_in_the_report_nor_accepts_a_departure(
    client, week, staff, book, world
):
    p = world.patients[0]
    t = book(p, local(TUESDAY, "09:20"))
    r = client.post(f"/tickets/{t['id']}/on-my-way", headers=auth(p))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "DAY_NOT_OPEN")
    assert staff("get", "/stats")["days"] == []
    # Retiré avant le jour venu : une annulation, jamais une absence.
    staff("post", f"/tickets/{t['id']}/transitions", {"to": "ABSENT"})
    detail = staff("get", f"/tickets/{t['id']}")
    assert detail["ticket"]["absence_reason"] == "ANNULE_PAR_PATIENT"
    assert detail["missed_visits"] == 0


# --- Sur place


def walk_in(staff, day, name, motif="CONSULTATION", expected=201, **extra):
    body = {"patient_name": name, "motif": motif, **extra}
    return staff("post", f"/days/{day}/tickets", body, expected)


def test_a_walk_in_takes_the_first_gap_and_delays_nobody(staff, world, day, book, clock):
    start = clock.now
    a = book(world.patients[0], start)
    b = book(world.patients[1], start + timedelta(minutes=30))  # trou de 10 min devant lui
    short = walk_in(staff, day, "Contrôle Court", "CONTROLE")["ticket"]
    long = walk_in(staff, day, "Longue Visite")["ticket"]
    after = lambda t: datetime.fromisoformat(t["planned_at"]) - start  # noqa: E731
    assert (after(short), after(long)) == (timedelta(minutes=20), timedelta(minutes=50))
    q = {t["id"]: t["estimated_at"] for t in staff("get", f"/days/{day}/queue")["tickets"]}
    assert (q[a["id"]], q[b["id"]]) == (a["planned_at"], b["planned_at"])


def test_a_walk_in_never_jumps_someone_already_there(staff, world, day, book, clock):
    early = book(world.patients[0], clock.now + timedelta(hours=2))
    staff("post", "/tickets/check-in", {"code": early["code"]})
    new = walk_in(staff, day, "Arrivé Après")["ticket"]
    q = staff("get", f"/days/{day}/queue")
    assert [t["id"] for t in q["tickets"]] == [early["id"], new["id"]]
    assert datetime.fromisoformat(q["tickets"][0]["estimated_at"]) == clock.now


def test_no_room_before_closing_except_for_an_emergency(staff, day, clock):
    ends = (clock.now + timedelta(minutes=20)).isoformat()
    staff("patch", f"/days/{day}", {"ends_at": ends})
    walk_in(staff, day, "Dernière Place")
    refused = walk_in(staff, day, "Trop Tard", expected=409)
    assert refused["error"]["code"] == "NO_ROOM_TODAY"
    walk_in(staff, day, "Urgence Vitale", "URGENCE", immediate=True)


def test_the_secretary_books_for_someone_on_the_phone(week, staff, url, world):
    body = {"motif": "CONTROLE"}
    offered = staff("post", f"{url}/agenda", body)["days"][1]["times"]
    who = {"patient_name": "Au Téléphone", "patient_phone": "0550123456"}
    t = staff("post", f"{url}/tickets", {**body, **who, "at": offered[0]}, 201)["ticket"]
    assert (t["planned_at"], t["arrived_at"]) == (offered[0], None)
    taken = staff("post", f"{url}/tickets", {**body, **who, "at": offered[0]}, 409)
    assert taken["error"]["code"] == "SLOT_TAKEN"


# --- Le jour même


def test_present_patients_move_up_after_an_absence_the_others_keep_their_hour(
    staff, world, day, take, clock
):
    a, b, c = (take(p) for p in world.patients[:3])
    staff("post", "/tickets/check-in", {"code": b["code"]})
    q = staff("post", f"/tickets/{a['id']}/transitions", {"to": "ABSENT"})
    times = {t["id"]: t["estimated_at"] for t in q["tickets"]}
    assert datetime.fromisoformat(times[b["id"]]) == clock.now
    assert datetime.fromisoformat(times[c["id"]]) == clock.now + timedelta(minutes=40)
