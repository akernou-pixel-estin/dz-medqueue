"""Échange de place, description, fichiers joints et photo de profil."""

import pytest

from tests.conftest import auth, ticket_body

MILD, SERIOUS = "Renouvellement d'ordonnance", "Forte fièvre qui empire"
PDF = b"%PDF-1.4 essai"
# Rien sur l'autre patient : ni nom, ni numéro, ni gravité.
EXCHANGE_FIELDS = {"id", "kind", "role", "new_estimate_at", "expires_at", "accepted", "asked"}
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40


@pytest.fixture
def pair(client, staff, world, take, clock):
    """Un premier patient, puis un cas léger suivi d'un cas sérieux déjà au cabinet."""
    take(world.patients[0], description="Douleur au genou, fièvre forte")
    mild = take(world.patients[1], description=MILD)
    serious = take(world.patients[2], description=SERIOUS)
    staff("post", "/tickets/check-in", {"code": serious["code"]})
    return mild, serious


def see(client, patient, ticket):
    return client.get(f"/tickets/{ticket['id']}", headers=auth(patient)).json()


def answer(client, patient, offer, accept):
    url = f"/exchanges/{offer['id']}/answer"
    return client.post(url, json={"accept": accept}, headers=auth(patient))


def order(staff, day):
    return [t["number"] for t in staff("get", f"/days/{day}/queue")["tickets"]]


def kinds(client, patient):
    return [n["kind"] for n in client.get("/notifications", headers=auth(patient)).json()]


def test_front_patient_accepts_and_both_are_told(client, staff, world, day, pair):
    mild, serious = pair
    front, back = world.patients[1], world.patients[2]
    asked, hoping = see(client, front, mild), see(client, back, serious)
    assert (asked["exchange"]["role"], hoping["exchange"]["role"]) == ("CEDER", "AVANCER")
    assert hoping["exchange"]["new_estimate_at"] == asked["estimated_at"]
    assert order(staff, day) == [1, 2, 3]  # rien ne bouge avant la réponse
    after = answer(client, front, asked["exchange"], True).json()
    assert order(staff, day) == [1, 3, 2]
    assert after["estimated_at"] == asked["exchange"]["new_estimate_at"]
    assert after["exchange"] is None
    assert kinds(client, front)[0] == "ECHANGE_CEDE"
    assert kinds(client, back)[0] == "ECHANGE_OBTENU"


def test_refusal_keeps_the_order_and_is_never_asked_again(client, staff, world, day, take, pair):
    mild, serious = pair
    offer = see(client, world.patients[1], mild)["exchange"]
    assert answer(client, world.patients[1], offer, False).status_code == 200
    assert order(staff, day) == [1, 2, 3]
    assert kinds(client, world.patients[2])[0] == "ECHANGE_SANS_SUITE"
    take(world.patients[3])  # un nouveau calcul ne relance pas la question
    assert see(client, world.patients[1], mild)["exchange"] is None
    assert answer(client, world.patients[1], offer, True).status_code == 409


def test_silence_keeps_the_order(client, staff, world, day, take, clock, pair):
    offer = see(client, world.patients[1], pair[0])["exchange"]
    clock.advance(16)
    assert see(client, world.patients[1], pair[0])["exchange"] is None
    late = answer(client, world.patients[1], offer, True)
    assert late.json()["error"]["code"] == "EXCHANGE_OVER"
    assert order(staff, day) == [1, 2, 3]


def test_only_the_front_patient_can_answer(client, world, pair):
    offer = see(client, world.patients[1], pair[0])["exchange"]
    for other in (world.patients[2], world.patients[0], world.secretary):
        assert answer(client, other, offer, True).status_code == 403


def test_patients_learn_nothing_about_each_other(client, world, pair):
    asked = see(client, world.patients[1], pair[0])
    assert set(asked["exchange"]) == EXCHANGE_FIELDS
    assert "severity" not in asked


def test_offer_ends_when_one_of_them_leaves(client, world, pair):
    mild, serious = pair
    offer = see(client, world.patients[1], mild)["exchange"]
    client.post(f"/tickets/{serious['id']}/cancel", headers=auth(world.patients[2]))
    assert see(client, world.patients[1], mild)["exchange"] is None
    assert answer(client, world.patients[1], offer, True).status_code == 409


def test_staff_sees_severity_with_its_reasons(staff, day, pair):
    tickets = staff("get", f"/days/{day}/queue")["tickets"]
    assert tickets[1]["severity"]["level"] == "FAIBLE" and tickets[1]["exchange"] == "CEDER"
    assert tickets[2]["severity"]["level"] == "FORTE"
    assert tickets[2]["severity"]["reasons"][0]["code"] == "FIEVRE"


def test_danger_signs_come_before_the_ticket(client, world, day, take, clock):
    p = world.patients[0]
    text = "J'ai très mal à la poitrine"
    body = ticket_body(world.doctor, clock.now, description=text)
    r = client.post("/tickets", json=body, headers=auth(p))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "DANGER_SIGNS")
    assert client.get("/tickets/mine", headers=auth(p)).json() == []
    take(p, description=text, danger_checked=True)


def test_vehicle_is_required(client, world, day, clock):
    body = ticket_body(world.doctor, clock.now, "CONTROLE")
    del body["has_vehicle"]
    r = client.post("/tickets", json=body, headers=auth(world.patients[0]))
    assert set(r.json()["error"]["fields"]) == {"has_vehicle"}


def send(client, user, ticket, data=PDF, name="analyse.pdf"):
    url = f"/tickets/{ticket['id']}/files"
    return client.post(url, files={"file": (name, data)}, headers=auth(user))


def test_file_is_readable_by_the_doctor_only(client, world, take):
    owner, other = world.patients[:2]
    ticket = take(owner)
    file = send(client, owner, ticket).json()
    assert (file["name"], file["media_type"], file["size"]) == (
        "analyse.pdf",
        "application/pdf",
        14,
    )
    assert send(client, other, ticket).status_code == 403
    url = f"/staff/tickets/{ticket['id']}/files/{file['id']}"
    r = client.get(url, headers=auth(world.doctor))
    assert (r.status_code, r.content, r.headers["content-type"]) == (200, PDF, "application/pdf")
    assert r.headers["x-content-type-options"] == "nosniff"
    for refused in (world.secretary, world.doctor2, world.other_secretary, other):
        assert client.get(url, headers=auth(refused)).status_code == 403


def test_file_type_size_and_number_are_checked(client, world, take):
    p = world.patients[0]
    ticket = take(p)
    assert send(client, p, ticket, b"<script>alert(1)</script>", "photo.png").status_code == 415
    assert send(client, p, ticket, PDF + b"0" * 5 * 1024 * 1024).status_code == 413
    assert send(client, p, ticket, PDF + b"0" * 9 * 1024 * 1024).status_code == 413
    ids = [send(client, p, ticket).json()["id"] for _ in range(3)]
    assert send(client, p, ticket).json()["error"]["code"] == "TOO_MANY_FILES"
    url = f"/tickets/{ticket['id']}/files/{ids[0]}"
    assert client.delete(url, headers=auth(world.patients[1])).status_code == 403
    assert client.delete(url, headers=auth(p)).status_code == 204
    assert send(client, p, ticket).status_code == 201


def test_old_files_are_erased(client, staff, world, take, day, clock):
    p = world.patients[0]
    ticket = take(p)
    send(client, p, ticket)
    staff("post", f"/days/{day}/close", {"force": True})
    clock.advance(31 * 24 * 60)
    body = {"doctor_id": world.doctor.id, "starts_at": clock.now.isoformat()}
    staff("post", "/days", body, 201)
    assert see(client, p, ticket)["files"] == []


def test_photo_is_visible_to_the_right_people(client, world, take):
    p, other = world.patients[:2]
    r = client.put("/auth/me/photo", files={"file": ("moi.png", PNG)}, headers=auth(p))
    assert r.json()["photo_at"] is not None
    url = f"/users/{p.id}/photo"
    assert client.get(url, headers=auth(p)).content == PNG
    assert client.get(url, headers=auth(other)).status_code == 404
    assert client.get(url, headers=auth(world.secretary)).status_code == 404
    take(p)  # devient patient du cabinet
    assert client.get(url, headers=auth(world.secretary)).status_code == 200
    assert client.get(url, headers=auth(world.other_secretary)).status_code == 404
    assert client.delete("/auth/me/photo", headers=auth(p)).json()["photo_at"] is None
    bad = client.put("/auth/me/photo", files={"file": ("x.png", PDF)}, headers=auth(p))
    assert bad.status_code == 415


def test_name_is_split_and_doctors_keep_their_title(client, world):
    p = world.patients[0]
    body = {"first_name": "Samia", "last_name": "Aït Ali"}
    assert (
        client.patch("/auth/me", json=body, headers=auth(p)).json()["full_name"] == "Samia Aït Ali"
    )
    r = client.patch("/auth/me", json=body, headers=auth(world.doctor)).json()
    assert r["full_name"] == "Dr Samia Aït Ali"


def test_search_data_has_a_phone_and_a_position(client, world):
    found = client.get("/doctors", headers=auth(world.patients[0])).json()[0]["practice"]
    # Sans position précise, le centre de la commune est utilisé.
    assert (found["latitude"], found["longitude"], found["phone"]) == (36.75, 5.05, None)
