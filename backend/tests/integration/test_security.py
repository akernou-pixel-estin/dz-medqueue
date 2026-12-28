from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.config import get_settings
from tests.conftest import PASSWORD, auth


def test_register_login_and_me(client, world):
    body = {
        "email": "Nouveau@Test.dz",
        "password": "Un-mot-de-passe-1",
        "first_name": "Nouveau",
        "last_name": "Patient",
        "phone": "0661234567",
        "birth_date": "1990-05-04",
    }
    r = client.post("/auth/register", json=body)
    assert r.status_code == 201 and r.json()["user"]["role"] == "PATIENT"
    assert client.post("/auth/register", json=body).status_code == 409
    r = client.post("/auth/login", json={"email": "nouveau@test.dz", "password": body["password"]})
    token = {"Authorization": f"Bearer {r.json()['access_token']}"}
    assert client.get("/auth/me", headers=token).json()["email"] == "nouveau@test.dz"
    assert "password" not in r.text and "argon2" not in r.text


def test_nobody_can_register_as_staff(client, world):
    body = {
        "email": "x@test.dz",
        "password": "Un-mot-de-passe-1",
        "first_name": "X",
        "last_name": "Y",
        "phone": "0661234567",
        "birth_date": "1990-05-04",
        "role": "MEDECIN",
    }
    assert client.post("/auth/register", json=body).status_code == 422


def test_wrong_password_then_rate_limit(client, world):
    bad = {"email": "p1@test.dz", "password": "faux"}
    for _ in range(5):
        r = client.post("/auth/login", json=bad)
        assert (r.status_code, r.json()["error"]["code"]) == (401, "INVALID_CREDENTIALS")
    assert client.post("/auth/login", json={**bad, "password": PASSWORD}).status_code == 429


def test_expired_or_forged_tokens_are_refused(client, world):
    past = datetime.now(UTC) - timedelta(minutes=1)
    claims = {"sub": str(world.doctor.id), "exp": past}
    expired = jwt.encode(claims, get_settings().jwt_secret, "HS256")
    claims["exp"] = past + timedelta(hours=1)
    forged = jwt.encode(claims, "une-autre-cle-de-signature-0123456789", "HS256")
    unsigned = jwt.encode(claims, None, "none")
    for token in (expired, forged, unsigned, b"n'importe-quoi".hex()):
        r = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 401


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/staff/days"),
        ("GET", "/staff/days/1/queue"),
        ("POST", "/staff/days/1/call-next"),
        ("GET", "/staff/patients"),
        ("GET", "/staff/stats"),
        ("GET", "/staff/tickets/by-code/abc"),
    ],
)
def test_staff_routes_refuse_visitors_and_patients(client, world, day, method, path):
    assert client.request(method, path).status_code == 401
    assert client.request(method, path, headers=auth(world.patients[0])).status_code == 403


def test_a_patient_never_reaches_another_patients_ticket(client, world, take):
    t = take(world.patients[0])
    other = auth(world.patients[1])
    assert client.get(f"/tickets/{t['id']}", headers=other).status_code == 403
    assert client.post(f"/tickets/{t['id']}/cancel", headers=other).status_code == 403
    assert client.get("/tickets/mine", headers=other).json() == []
    assert client.get("/notifications", headers=other).json() == []


def test_a_practice_never_reaches_another_practice(client, staff, world, day, take):
    t = take(world.patients[0])
    other = world.other_secretary
    staff("get", f"/days/{day}/queue", None, 403, who=other)
    staff("post", f"/days/{day}/call-next", None, 403, who=other)
    staff("get", f"/tickets/{t['id']}", None, 403, who=other)
    staff("get", f"/tickets/by-code/{t['code']}", None, 403, who=other)
    assert staff("get", "/patients", who=other) == []
    assert staff("get", "/days", who=other) == []


def test_a_doctor_only_manages_their_own_day(staff, world, day):
    staff("get", f"/days/{day}/queue", who=world.doctor)
    staff("get", f"/days/{day}/queue", None, 403, who=world.doctor2)


def test_qr_code_gives_the_ticket_to_the_right_staff_only(client, staff, world, take):
    t = take(world.patients[0])
    assert staff("get", f"/tickets/by-code/{t['code']}")["ticket"]["id"] == t["id"]
    staff("get", "/tickets/by-code/inconnu", None, 404)
    assert client.get(f"/staff/tickets/by-code/{t['code']}").status_code == 401


def test_cors_allows_only_the_frontend(client, world):
    def preflight(origin):
        return client.options(
            "/auth/login", headers={"Origin": origin, "Access-Control-Request-Method": "POST"}
        ).headers.get("access-control-allow-origin")

    assert preflight("http://localhost:5190") == "http://localhost:5190"
    assert preflight("https://autre-site.example") is None


def test_errors_have_one_shape(client, world):
    for r in (
        client.get("/route-inconnue"),
        client.get("/auth/me"),
        client.post("/auth/login", json={"email": "pas-un-email"}),
    ):
        assert set(r.json()["error"]) >= {"code", "message"}


def test_one_address_cannot_try_many_accounts(client, world):
    codes = [
        client.post("/auth/login", json={"email": f"x{i}@test.dz", "password": "Un-mot-de-passe-1"})
        for i in range(31)
    ]
    assert [r.status_code for r in codes[-2:]] == [401, 429]


def test_registration_is_limited(client, world):
    body = {
        "email": "a@test.dz",
        "password": "Un-mot-de-passe-1",
        "first_name": "Ali",
        "last_name": "B",
        "phone": "0550000000",
        "birth_date": "1990-05-04",
    }
    codes = [client.post("/auth/register", json=body).status_code for _ in range(11)]
    assert (codes[0], codes[1], codes[-1]) == (201, 409, 429)


def test_forged_address_does_not_reset_the_limit(client, world, monkeypatch):
    monkeypatch.setattr(get_settings(), "trusted_proxy_hops", 1)
    bad = {"email": "p1@test.dz", "password": "x" * 12}
    codes = [
        client.post(
            "/auth/login", json=bad, headers={"X-Forwarded-For": f"10.0.0.{i}, 41.1.1.1"}
        ).status_code
        for i in range(6)
    ]
    assert codes[-1] == 429
    other = client.post("/auth/login", json=bad, headers={"X-Forwarded-For": "41.2.2.2"})
    assert other.status_code == 401


def test_answers_are_not_cached(client):
    r = client.get("/health")
    assert (r.headers["cache-control"], r.headers["x-content-type-options"]) == (
        "no-store",
        "nosniff",
    )
