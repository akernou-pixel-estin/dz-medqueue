"""Position partagée : utile au cabinet, effacée ensuite, et sans effet sur l'ordre."""

from datetime import timedelta

import pytest
from sqlalchemy import text

from app.models import Ticket
from tests.conftest import auth
from tests.integration.test_queue_api import by_number

AT_HOME = {"latitude": 36.46, "longitude": 4.53}  # Akbou, à plus de 50 km
AT_THE_DOOR = {"latitude": 36.7502, "longitude": 5.0501}


@pytest.fixture
def share(client):
    def _share(patient, ticket, place, expected=200):
        r = client.put(f"/tickets/{ticket['id']}/position", json=place, headers=auth(patient))
        assert r.status_code == expected, r.text
        return r.json()

    return _share


def seen(staff, day, number=1):
    return by_number(staff("get", f"/days/{day}/queue"))[number]


def test_far_with_little_time_raises_the_risk(staff, world, day, take, share):
    p = world.patients[0]
    ticket = take(p)
    before = seen(staff, day)
    assert before["position"] is None
    mine = share(p, ticket, AT_HOME)
    after = seen(staff, day)
    assert after["position"]["km"] > 50 and after["position"]["minutes"] > 60
    assert after["risk"]["score"] > before["risk"]["score"]
    assert "TROP_LOIN" in {r["code"] for r in after["risk"]["reasons"]}
    # Le patient voit son trajet, jamais son risque.
    assert mine["position"]["minutes"] == after["position"]["minutes"]
    assert "risk" not in mine and mine["leave_at"]


def test_near_lowers_the_risk_and_the_order_never_changes(staff, world, day, take, share):
    first, second = world.patients[0], world.patients[1]
    take(first)
    ticket = take(second)
    before = staff("get", f"/days/{day}/queue")
    share(second, ticket, AT_THE_DOOR)
    after = staff("get", f"/days/{day}/queue")
    assert [t["id"] for t in after["tickets"]] == [t["id"] for t in before["tickets"]]
    assert after["next_ticket_id"] == before["next_ticket_id"]
    assert by_number(after)[2]["risk"]["score"] < by_number(before)[2]["risk"]["score"]


def test_an_old_position_is_ignored(staff, world, day, take, share, clock):
    p = world.patients[0]
    share(p, take(p), AT_HOME)
    clock.advance(11)
    now = seen(staff, day)
    assert now["position"] is None
    assert "TROP_LOIN" not in {r["code"] for r in now["risk"]["reasons"]}


def test_it_is_erased_on_demand_on_arrival_and_after_cancelling(
    client, db, staff, world, day, take, share
):
    def kept(ticket):
        db.expire_all()
        t = db.get(Ticket, ticket["id"])
        return (t.gps_km, t.gps_at) != (None, None)

    one, two, three = (world.patients[i] for i in range(3))
    tickets = [take(p) for p in (one, two, three)]
    for p, t in zip((one, two, three), tickets, strict=True):
        share(p, t, AT_HOME)
        assert kept(t)
    client.delete(f"/tickets/{tickets[0]['id']}/position", headers=auth(one))
    staff("put", f"/tickets/{tickets[1]['id']}/arrival", {"arrived": True})
    client.post(f"/tickets/{tickets[2]['id']}/cancel", headers=auth(three))
    assert not any(kept(t) for t in tickets)
    share(two, tickets[1], AT_HOME, expected=409)


def test_nobody_else_can_send_it_and_coordinates_are_never_stored(client, db, world, take, share):
    p, other = world.patients[0], world.patients[1]
    ticket = take(p)
    share(other, ticket, AT_HOME, expected=403)
    share(p, ticket, {"latitude": 120, "longitude": 0}, expected=422)
    r = client.put(f"/tickets/{ticket['id']}/position", json=AT_HOME, headers=auth(world.secretary))
    assert r.status_code == 403
    columns = db.execute(
        text("SELECT column_name FROM information_schema.columns WHERE table_name = 'tickets'")
    ).scalars()
    assert not {"latitude", "longitude"} & set(columns)


def test_not_before_the_day(staff, world, take, share, clock):
    hours = [{"weekday": n, "opens": "09:00", "closes": "13:00"} for n in (0, 1, 2, 3, 6)]
    staff("put", f"/doctors/{world.doctor.id}/week", {"hours": hours})
    p = world.patients[0]
    ticket = take(p, at=clock.now.replace(hour=9) + timedelta(days=1))
    share(p, ticket, AT_HOME, expected=409)


def test_weak_passwords_are_refused(client):
    base = {
        "email": "neuf@test.dz",
        "first_name": "Neuf",
        "last_name": "Test",
        "phone": "0550000009",
        "birth_date": "1990-01-01",
    }
    for bad in ("Court-1", "sans-majuscule-1", "SANS-MINUSCULE-1", "Sans-Chiffre", "SansSigne123"):
        r = client.post("/auth/register", json={**base, "password": bad})
        assert r.status_code == 422, bad
        assert bad not in r.text
    ok = client.post("/auth/register", json={**base, "password": "Un-bon-mot-2-passe"})
    assert ok.status_code == 201, ok.text
