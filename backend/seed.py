"""Données de démonstration, calées sur l'heure actuelle pour que la file soit vivante.

    python seed.py            crée ce qui manque ; ne touche pas à une file en cours
    python seed.py --reset    efface les journées et les tickets, puis les recrée

Toutes les personnes sont fictives. Le mot de passe vient de SEED_PASSWORD.
"""

import argparse
import csv
import os
import random
import sys
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db import get_engine
from app.domain.enums import (
    AbsenceReason,
    Intensity,
    LinkStatus,
    Motif,
    NotificationKind,
    Role,
    UrgencyStatus,
    VerifiedBy,
)
from app.domain.enums import TicketState as S
from app.models import (
    Commune,
    ConsultationDay,
    DayException,
    Exchange,
    Notification,
    PatientProfile,
    Practice,
    Specialty,
    StaffLink,
    StaffProfile,
    Ticket,
    TicketEvent,
    TicketFile,
    User,
    WeekHours,
    Wilaya,
)
from app.repositories import queries
from app.security import hash_password
from app.services import agenda, notify
from app.services.queue import refresh
from app.services.specialties import import_file
from app.services.state import ALGIERS, load

DATA = Path(__file__).parent / "app" / "data"

# email, prénom et nom, téléphone, commune, naissance, véhicule, visites honorées, absences
PATIENTS = [
    ("patient@demo.dz", "Samia Rahmani", "0550120001", "Amizour", "1949-04-12", False, 3, 0),
    ("nadia@demo.dz", "Nadia Kaci", "0550120002", "Béjaïa", "1987-09-03", True, 4, 0),
    ("lyes@demo.dz", "Lyes Mansouri", "0550120003", "El Kseur", "1994-01-22", True, 2, 0),
    ("karim@demo.dz", "Karim Bouaziz", "0550120004", "Akbou", "1990-11-30", False, 1, 2),
    ("yacine@demo.dz", "Yacine Touati", "0550120005", "Béjaïa", "1978-06-15", True, 5, 0),
    ("rachid@demo.dz", "Rachid Aït Ali", "0550120006", "Tichy", "1957-02-08", True, 2, 1),
    ("lina@demo.dz", "Lina Bensalem", "0550120007", "Sidi Aïch", "2001-07-19", None, 0, 0),
    ("omar@demo.dz", "Omar Hadjadj", "0550120008", "Kherrata", "1953-10-25", False, 0, 3),
    ("meriem@demo.dz", "Meriem Zidane", "0550120009", "Béjaïa", "1983-03-11", False, 3, 0),
    ("sofiane@demo.dz", "Sofiane Belkacem", "0550120010", "Aokas", "1969-12-05", True, 1, 1),
    # Pas de ticket aujourd'hui : une heure déjà choisie pour un autre jour.
    ("houria@demo.dz", "Houria Slimani", "0550120011", "Akbou", "1991-05-20", True, 0, 0),
]


def rows(name: str) -> list[dict]:
    text = (DATA / name).read_text(encoding="utf-8")
    return list(csv.DictReader(text.splitlines(), delimiter=";"))


def reference_data(db: Session) -> None:
    """Wilayas, communes et spécialités. Relançable : met à jour, sans doublon."""
    for r in rows("wilayas.csv"):
        values = {"name_fr": r["nom_fr"], "name_ar": r["nom_ar"]}
        db.execute(
            insert(Wilaya)
            .values(code=int(r["code"]), **values)
            .on_conflict_do_update(index_elements=["code"], set_=values)
        )
    lines = [
        {
            "wilaya_code": int(r["wilaya"]),
            "name_fr": r["nom_fr"],
            "name_ar": r["nom_ar"],
            "latitude": float(r["latitude"]),
            "longitude": float(r["longitude"]),
        }
        for r in rows("communes.csv")
    ]
    query = insert(Commune)
    changed = {k: query.excluded[k] for k in ("name_ar", "latitude", "longitude")}
    db.execute(query.on_conflict_do_update(constraint="uq_commune_in_wilaya", set_=changed), lines)
    db.commit()
    print(f"Communes : {db.scalar(select(func.count()).select_from(Commune))}")
    report = import_file(db, DATA / "specialites.csv")
    print(f"Spécialités : {len(report.accepted)} importées, {len(report.rejected)} rejetées")
    for line, reason in report.rejected:
        print(f"  ligne {line} : {reason}")


# nom, adresse, commune, téléphone, latitude, longitude. Cabinets fictifs, numéros factices.
PRACTICES = [
    ("Cabinet Soummam", "12 rue de la Liberté", "Béjaïa", "034000001", 36.7528, 5.0660),
    ("Cabinet Akbou Centre", "3 rue du Marché", "Akbou", "034000002", 36.4589, 4.5372),
    ("Cabinet Ihaddaden", "8 cité Ihaddaden", "Béjaïa", "034000003", 36.7402, 5.0441),
    ("Cabinet des Oliviers", "21 rue des Oliviers", "Amizour", "034000004", 36.6441, 4.9032),
    ("Cabinet El Kseur", "5 avenue de la Gare", "El Kseur", "034000005", 36.6803, 4.8551),
    ("Clinique du Rivage", "2 boulevard du Front de mer", "Tichy", "034000006", 36.6690, 5.1625),
    ("Cabinet Sidi Ahmed", "14 rue des Frères", "Béjaïa", "034000007", 36.7601, 5.0782),
    ("Centre médical Kherrata", "6 rue de l'Hôpital", "Kherrata", "034000008", 36.4942, 5.2801),
    ("Cabinet Aokas Plage", "9 route nationale", "Aokas", "034000009", 36.6385, 5.2501),
    ("Cabinet Tassili", "31 rue Didouche", "Béjaïa", "034000010", 36.7489, 5.0823),
]
# email, prénom, nom, rôle, cabinet, spécialité
STAFF = [
    ("medecin@demo.dz", "Amel", "Benali", Role.MEDECIN, 0, "GENERALISTE"),
    ("cardio@demo.dz", "Farid", "Ouali", Role.MEDECIN, 0, "CARDIOLOGIE"),
    ("secretaire@demo.dz", "Hassina", "Merad", Role.SECRETAIRE, 0, None),
    ("medecin.akbou@demo.dz", "Nabil", "Cherif", Role.MEDECIN, 1, "PEDIATRIE"),
    ("secretaire.akbou@demo.dz", "Kahina", "Slimani", Role.SECRETAIRE, 1, None),
    ("dermato@demo.dz", "Lila", "Hamzaoui", Role.MEDECIN, 2, "DERMATOLOGIE"),
    ("medecin.amizour@demo.dz", "Mokrane", "Idir", Role.MEDECIN, 3, "GENERALISTE"),
    ("ophtalmo@demo.dz", "Sabrina", "Aouchiche", Role.MEDECIN, 4, "OPHTALMOLOGIE"),
    ("dentiste@demo.dz", "Yanis", "Belaid", Role.MEDECIN, 5, "DENTISTE"),
    ("gyneco@demo.dz", "Nassima", "Ziani", Role.MEDECIN, 6, "GYNECOLOGIE"),
    ("orl@demo.dz", "Hamid", "Boudjemaa", Role.MEDECIN, 7, "ORL"),
    ("orthopediste@demo.dz", "Salim", "Khelifi", Role.MEDECIN, 8, "ORTHOPEDIE"),
    ("neuro@demo.dz", "Dalila", "Amrane", Role.MEDECIN, 9, "NEUROLOGIE"),
    ("psychiatre@demo.dz", "Rym", "Haddad", Role.MEDECIN, 9, "PSYCHIATRIE"),
]
# secrétaire, médecin : rattachements déjà acceptés
LINKS = [
    ("secretaire@demo.dz", "medecin@demo.dz"),
    ("secretaire@demo.dz", "cardio@demo.dz"),
    ("secretaire.akbou@demo.dz", "medecin.akbou@demo.dz"),
]
# Médecins avec une file ouverte : email, nombre de patients, début dans tant de minutes
OPEN_NOW = [
    ("medecin.akbou@demo.dz", 6, -60),
    ("dermato@demo.dz", 3, -40),
    ("ophtalmo@demo.dz", 9, -120),
    ("dentiste@demo.dz", 2, -30),
    ("gyneco@demo.dz", 5, -75),
    ("orl@demo.dz", 0, 30),
]


def accounts(db: Session, password: str) -> None:
    """Crée seulement ce qui manque : relancer le script ne modifie aucun compte existant."""
    known = set(db.scalars(select(User.email)))
    practices = {p.name: p for p in db.scalars(select(Practice))}
    bejaia = select(Commune).where(Commune.wilaya_code == 6)
    communes = {c.name_fr: c.id for c in db.scalars(bejaia)}
    specialties = {s.code: s.id for s in db.scalars(select(Specialty))}
    for name, address, commune, phone, latitude, longitude in PRACTICES:
        if name in practices:
            continue
        practices[name] = Practice(
            name=name,
            address=address,
            commune_id=communes[commune],
            phone=phone,
            latitude=latitude,
            longitude=longitude,
        )
        db.add(practices[name])

    hashed = hash_password(password)
    for i, (email, first, last, role, place, specialty) in enumerate(STAFF, 1):
        practice = practices[PRACTICES[place][0]]
        mobile = f"06610000{i:02}"  # chacun a son numéro, différent de celui du cabinet
        if email in known:
            # Ancienne démonstration : tout le monde avait un numéro de cabinet.
            shared = ("034120000", PRACTICES[place][3])
            old = (User.email == email, User.phone.in_(shared))
            db.execute(update(User).where(*old).values(phone=mobile))
            continue
        if specialty and specialty not in specialties:
            sys.exit(f"Spécialité inconnue dans specialites.csv : {specialty}")
        db.add(
            User(
                email=email,
                password_hash=hashed,
                role=role,
                first_name=first,
                last_name=last,
                phone=mobile,
                staff=StaffProfile(
                    practice=practice,
                    specialty_id=specialties.get(specialty),
                    verified_at=datetime.now(UTC),
                ),
            )
        )
    for email, name, phone, commune, born, *_ in PATIENTS:
        birth_date = date.fromisoformat(born)
        if email in known:
            # Compte créé avant ce champ : il est complété, rien n'est remplacé.
            mine = select(User.id).where(User.email == email).scalar_subquery()
            db.execute(
                update(PatientProfile)
                .where(PatientProfile.user_id == mine, PatientProfile.birth_date.is_(None))
                .values(birth_date=birth_date)
            )
            continue
        first, last = name.split(" ", 1)
        db.add(
            User(
                email=email,
                password_hash=hashed,
                role=Role.PATIENT,
                first_name=first,
                last_name=last,
                phone=phone,
                patient=PatientProfile(commune_id=communes[commune], birth_date=birth_date),
            )
        )
    db.flush()
    ids = {email: id for id, email in db.execute(select(User.id, User.email))}
    linked = {(k.secretary_id, k.doctor_id) for k in db.scalars(select(StaffLink))}
    for secretary, doctor in LINKS:
        pair = (ids[secretary], ids[doctor])
        if pair not in linked:
            moment = datetime.now(UTC)
            db.add(
                StaffLink(
                    secretary_id=pair[0],
                    doctor_id=pair[1],
                    status=LinkStatus.ACCEPTE,
                    created_at=moment,
                    answered_at=moment,
                )
            )
    db.commit()


# Semaine habituelle : dimanche à jeudi. Cinq horaires différents suffisent à varier les cabinets.
WORKDAYS = (6, 0, 1, 2, 3)
HOURS = [
    (time(8, 30), time(16, 30), time(12, 30), 45),
    (time(9), time(15), None, None),
    (time(8), time(14), None, None),
    (time(10), time(17), time(13), 60),
    (time(9), time(13), None, None),
]
FULL = "medecin.amizour@demo.dz"  # une seule matinée par semaine, déjà prise
NO_WEEK = "psychiatre@demo.dz"  # n'a pas encore publié sa semaine


def demo_weeks(db: Session, now: datetime) -> None:
    """Donne une semaine aux médecins de démonstration qui n'en ont pas."""
    ready = set(db.scalars(select(WeekHours.doctor_id)))
    ids = {email: id for id, email in db.execute(select(User.id, User.email))}
    doctors = [e for e, _, _, role, *_ in STAFF if role is Role.MEDECIN and e != NO_WEEK]
    for i, email in enumerate(doctors):
        if ids[email] in ready:
            continue
        opens, closes, pause_at, pause_minutes = HOURS[i % len(HOURS)]
        days = WORKDAYS
        if email == FULL:
            days, opens, closes = (next_workdays(now)[0].weekday(),), time(9), time(10)
            pause_at = pause_minutes = None
        for weekday in days:
            db.add(
                WeekHours(
                    doctor_id=ids[email],
                    weekday=weekday,
                    opens=opens,
                    closes=closes,
                    pause_at=pause_at,
                    pause_minutes=pause_minutes,
                )
            )
    db.flush()


def next_workdays(now: datetime) -> list[date]:
    today = now.astimezone(ALGIERS).date()
    ahead = (today + timedelta(days=n) for n in range(1, 7))
    return [d for d in ahead if d.weekday() in WORKDAYS]


VEHICLES = {email: vehicle for email, _, _, _, _, vehicle, *_ in PATIENTS}


def add_ticket(
    db: Session, day: ConsultationDay, number: int, who, motif: Motif, **fields
) -> Ticket:
    """`who` est un compte patient, ou un nom pour une personne sans compte."""
    account = who if isinstance(who, User) else None
    created = fields.pop("created_at")
    called = fields.get("called_at")
    if fields.pop("verified", True) and (here := fields.get("arrived_at")):
        fields |= {
            "verified_at": here,
            "verified_by": VerifiedBy.QR_CODE if account else VerifiedBy.ACCUEIL,
        }
    estimate = fields.pop("estimate", called or created + timedelta(minutes=30))
    minutes = {Motif.CONTROLE: day.control_minutes, Motif.CONSULTATION: day.consultation_minutes}
    t = Ticket(
        day_id=day.id,
        number=number,
        rank=number * 100,
        planned_at=estimate,
        code=os.urandom(12).hex(),
        patient_id=account.id if account else None,
        patient_name=account.full_name if account else who,
        patient_phone=account.phone if account else None,
        has_vehicle=VEHICLES.get(account.email) if account else None,
        motif=motif,
        duration_minutes=minutes.get(motif, day.emergency_minutes),
        created_at=created,
        initial_estimate_at=estimate,
        notified_estimate_at=estimate,
        **fields,
    )
    db.add(t)
    db.flush()
    steps = [(S.EN_ATTENTE, created)]
    if t.called_at:
        steps.append((S.APPELE, t.called_at))
    if t.started_at:
        steps.append((S.EN_CONSULTATION, t.started_at))
    if t.finished_at:
        steps.append((t.state, t.finished_at))
    previous = None
    for state, at in steps:
        db.add(TicketEvent(ticket_id=t.id, from_state=previous, to_state=state, at=at))
        previous = state
    return t


def new_day(
    db: Session, doctor: User, starts_at: datetime, closed_at=None, **options
) -> ConsultationDay:
    specialty = doctor.staff.specialty
    day = ConsultationDay(
        doctor_id=doctor.id,
        day=starts_at.astimezone(ALGIERS).date(),
        starts_at=starts_at,
        opened_at=starts_at,
        closed_at=closed_at,
        control_minutes=specialty.control_minutes,
        consultation_minutes=specialty.consultation_minutes,
        emergency_minutes=20,
        max_tickets=40,
        **options,
    )
    db.add(day)
    db.flush()
    return day


def closing(now: datetime, minutes: int) -> datetime:
    """Une démonstration lancée le soir ne déborde pas sur le lendemain."""
    midnight = now.astimezone(ALGIERS).replace(hour=23, minute=55)
    return min(now + timedelta(minutes=minutes), midnight)


def history(db: Session, doctor: User, people: dict[str, User], now: datetime) -> None:
    """Trente journées passées, avec le bon nombre de visites et d'absences par patient."""
    rng = random.Random(7)
    visits = []
    for email, *_, honoured, missed in PATIENTS:
        visits += [(people[email], True)] * honoured + [(people[email], False)] * missed
    walk_ins = ["Fatima S.", "Ahmed B.", "Zohra M.", "Mourad T.", "Djamila H.", "Idir K."]
    visits += [(rng.choice(walk_ins), rng.random() > 0.1) for _ in range(230)]
    rng.shuffle(visits)
    midnight = now.astimezone(ALGIERS).replace(hour=0, minute=0, second=0, microsecond=0)
    # Du dimanche au jeudi, comme un vrai cabinet.
    past = [n for n in range(1, 60) if (midnight - timedelta(days=n)).weekday() not in (4, 5)]
    for index in range(30):
        start = midnight - timedelta(days=past[index]) + timedelta(hours=8, minutes=30)
        day = new_day(db, doctor, start, closed_at=start + timedelta(hours=6))
        cursor, seen = start, set()
        for number, (who, came) in enumerate(visits[index::30], start=1):
            if isinstance(who, User) and who.id in seen:
                who = who.full_name  # deux passages le même jour restent lisibles
            elif isinstance(who, User):
                seen.add(who.id)
            motif = rng.choice([Motif.CONTROLE, Motif.CONSULTATION, Motif.CONSULTATION])
            created = start - timedelta(minutes=rng.randint(5, 90)) + timedelta(minutes=number * 9)
            if not came:
                add_ticket(
                    db,
                    day,
                    number,
                    who,
                    motif,
                    created_at=created,
                    called_at=cursor,
                    finished_at=cursor + timedelta(minutes=4),
                    state=S.ABSENT,
                    absence_reason=AbsenceReason.NON_PRESENTE,
                )
                cursor += timedelta(minutes=4)
                continue
            base = day.control_minutes if motif is Motif.CONTROLE else day.consultation_minutes
            length = timedelta(minutes=max(5, base + rng.randint(-5, 9)))
            add_ticket(
                db,
                day,
                number,
                who,
                motif,
                created_at=min(created, cursor),
                arrived_at=max(
                    min(created, cursor), cursor - timedelta(minutes=rng.randint(6, 40))
                ),
                called_at=cursor,
                started_at=cursor + timedelta(minutes=1),
                finished_at=cursor + length,
                state=S.TERMINE,
            )
            cursor += length + timedelta(minutes=1)


def live_day(db: Session, doctor: User, people: dict[str, User], now: datetime) -> None:
    """La matinée en cours du Dr Benali : une consultation, une urgence à valider, une file."""

    def ago(minutes: int) -> datetime:
        return now - timedelta(minutes=minutes)

    def ahead(minutes: int) -> datetime:
        return now + timedelta(minutes=minutes)

    day = new_day(
        db,
        doctor,
        ago(95),
        ends_at=closing(now, 300),
        seats=8,
        note="Apportez vos anciennes ordonnances.",
        conditions={"weather": "PLUIE", "crowd": "MARCHE"},
    )
    C, K, U = Motif.CONSULTATION, Motif.CONTROLE, Motif.URGENCE
    done = [
        ("Fatima Saïdi", K, 120, 105, 95, 84),
        ("Ahmed Brahimi", C, 118, 100, 83, 60),
        ("Zohra Meziane", C, 112, 88, 59, 37),
    ]
    for number, (name, motif, created, arrived, called, end) in enumerate(done, start=1):
        add_ticket(
            db,
            day,
            number,
            name,
            motif,
            created_at=ago(created),
            arrived_at=ago(arrived),
            called_at=ago(called),
            started_at=ago(called - 1),
            finished_at=ago(end),
            state=S.TERMINE,
        )
    add_ticket(
        db,
        day,
        4,
        "Mourad Tahar",
        K,
        created_at=ago(100),
        called_at=ago(36),
        finished_at=ago(31),
        state=S.ABSENT,
        absence_reason=AbsenceReason.NON_PRESENTE,
    )
    add_ticket(
        db,
        day,
        5,
        people["nadia@demo.dz"],
        C,
        created_at=ago(96),
        arrived_at=ago(40),
        called_at=ago(13),
        started_at=ago(12),
        state=S.EN_CONSULTATION,
        symptoms=["MAL_DOS"],
        description="Depuis dix jours, pire le matin",
    )
    # email, motif, pris il y a, arrivé il y a, parti il y a, passage prévu dans,
    # symptômes cochés, intensité, description
    weak, middle, strong = Intensity.LEGERE, Intensity.MOYENNE, Intensity.FORTE
    waiting = [
        ("lyes@demo.dz", C, 90, 22, None, 5, ["GORGE", "FIEVRE"], middle, "Depuis deux jours"),
        ("karim@demo.dz", C, 84, None, None, 20, ["MAL_DOS"], weak, "Quand je porte du poids"),
        ("patient@demo.dz", C, 70, None, None, 42, ["ORDONNANCE"], None, None),
        ("yacine@demo.dz", C, 66, 9, None, 66, ["FIEVRE"], strong, "Ça empire depuis hier"),
        ("rachid@demo.dz", C, 52, None, 6, 74, ["VERTIGES"], None, "Je suis diabétique"),
        ("lina@demo.dz", C, 41, None, None, 86, [], None, "J'ai une toux, pas de fièvre"),
        ("omar@demo.dz", K, 30, None, None, 106, ["C_RESULTATS"], None, None),
    ]
    for number, (email, motif, created, arrived, left, estimate, codes, force, about) in enumerate(
        waiting, start=6
    ):
        add_ticket(
            db,
            day,
            number,
            people[email],
            motif,
            created_at=ago(created),
            arrived_at=ago(arrived) if arrived else None,
            on_the_way_at=ago(left) if left else None,
            estimate=ahead(estimate),
            state=S.EN_ATTENTE,
            symptoms=codes,
            intensity=force,
            description=about,
            verified=email != "yacine@demo.dz",  # assis, mais son QR code n'est pas encore lu
        )
    add_ticket(
        db,
        day,
        13,
        people["meriem@demo.dz"],
        U,
        created_at=ago(6),
        arrived_at=ago(4),
        estimate=ahead(116),
        state=S.EN_ATTENTE,
        urgency=UrgencyStatus.A_VALIDER,
        symptoms=["FIEVRE", "MAL_VENTRE"],
        intensity=Intensity.FORTE,
        description="Depuis hier soir",
    )
    ticket = db.scalar(select(Ticket).where(Ticket.day_id == day.id, Ticket.number == 8))
    db.add(
        Notification(
            user_id=ticket.patient_id,
            ticket_id=ticket.id,
            kind=NotificationKind.TICKET_CREE,
            payload={"number": 8, "new": ticket.initial_estimate_at.isoformat()},
            created_at=ticket.created_at,
        )
    )
    state = load(db, day.id, now)
    by_number = {t.number: t for t in state.tickets}
    for number, kind in (
        (10, NotificationKind.CABINET_EN_ROUTE),
        (13, NotificationKind.CABINET_URGENCE),
    ):
        notify.desk(db, state, kind, None, by_number[number])
    for user_id in queries.secretaries_of(db, doctor.id):
        text = "Je prends dix minutes entre deux patients pour un appel."
        notify.person(
            db, user_id, NotificationKind.CABINET_MESSAGE, now, name=doctor.full_name, text=text
        )
    # La file propose elle-même un échange : la patiente de démonstration peut y répondre.
    refresh(db, load(db, day.id, now))


def quiet_day(db: Session, doctor: User, people: dict[str, User], now: datetime) -> None:
    """Un second médecin, avec une file courte."""
    day = new_day(db, doctor, now + timedelta(minutes=20), ends_at=closing(now, 320))
    for number, (who, arrived) in enumerate(
        [(people["sofiane@demo.dz"], None), ("Djamila Hamdi", now)], start=1
    ):
        add_ticket(
            db,
            day,
            number,
            who,
            Motif.CONSULTATION,
            created_at=now - timedelta(minutes=15),
            arrived_at=arrived,
            state=S.EN_ATTENTE,
            estimate=day.starts_at + timedelta(minutes=30 * (number - 1)),
        )


def busy_places(db: Session, people: dict[str, User], now: datetime) -> None:
    """D'autres cabinets ouverts, avec des personnes sans compte dans leur file."""
    names = ["Fatiha L.", "Said M.", "Ouerdia B.", "Tahar K.", "Malika A.", "Belaid F."]
    names += ["Zahia C.", "Nacer D.", "Houria T."]
    for email, count, minutes in OPEN_NOW:
        start = now + timedelta(minutes=minutes)
        day = new_day(db, people[email], start, ends_at=closing(now, 360))
        turn = max(now, day.starts_at)
        for number, name in enumerate(names[:count], start=1):
            add_ticket(
                db,
                day,
                number,
                name,
                Motif.CONSULTATION if number % 3 else Motif.CONTROLE,
                estimate=turn,
                created_at=now - timedelta(minutes=50 - number * 5),
                arrived_at=now - timedelta(minutes=2) if number % 2 else None,
                state=S.EN_ATTENTE,
            )
            turn += timedelta(minutes=day.consultation_minutes)


def coming_days(db: Session, people: dict[str, User], now: datetime) -> None:
    """Des heures déjà prises dans les jours qui viennent, et un vendredi demandé."""
    benali, full = people["medecin@demo.dz"], people[FULL]
    heart = people["cardio@demo.dz"]
    first, second, *_ = next_workdays(now)
    plan = [
        (benali, first, 0, people["houria@demo.dz"], Motif.CONTROLE),
        (heart, second, 60, people["houria@demo.dz"], Motif.CONSULTATION),
        (benali, first, 40, "Djamel Ferhat", Motif.CONSULTATION),
        (benali, first, 100, "Tahar Kaced", Motif.CONSULTATION),
        (benali, second, 20, "Nawal Issad", Motif.CONTROLE),
        (benali, second, 60, "Ouerdia Boudjit", Motif.CONSULTATION),
    ]
    plan += [
        (full, first, n * 20, name, Motif.CONSULTATION)
        for n, name in enumerate(["Fatiha L.", "Said M.", "Malika A."])
    ]
    numbers: dict[int, int] = {}
    for doctor, date_, minutes, who, motif in plan:
        state = agenda.week(db, doctor.staff, now).state_on(date_)
        if state is None:
            continue  # la semaine de ce médecin a été changée depuis
        if state.day.id is None:
            db.add(state.day)
            db.flush()
        numbers[state.day.id] = numbers.get(state.day.id, 0) + 1
        add_ticket(
            db,
            state.day,
            numbers[state.day.id],
            who,
            motif,
            created_at=now - timedelta(hours=3),
            estimate=state.day.starts_at + timedelta(minutes=minutes),
            state=S.EN_ATTENTE,
        )
    today = now.astimezone(ALGIERS).date()
    friday = today + timedelta(days=(4 - today.weekday()) % 7 or 7)
    hours = agenda.Hours(time(9), time(12))
    agenda.ask_opening(db, benali.staff, people["secretaire@demo.dz"], friday, hours, now)


def clear_demo(db: Session) -> None:
    """Efface les journées des médecins de démonstration. Les vrais comptes gardent tout."""
    demo = select(User.id).where(User.email.endswith("@demo.dz"))
    days = select(ConsultationDay.id).where(ConsultationDay.doctor_id.in_(demo))
    tickets = select(Ticket.id).where(Ticket.day_id.in_(days))
    db.execute(update(Ticket).where(Ticket.id.in_(tickets)).values(previous_ticket_id=None))
    given, moved = Exchange.giver_id.in_(tickets), Exchange.receiver_id.in_(tickets)
    db.execute(delete(Exchange).where(given | moved))
    db.execute(delete(TicketFile).where(TicketFile.ticket_id.in_(tickets)))
    mine, linked = Notification.user_id.in_(demo), Notification.ticket_id.in_(tickets)
    db.execute(delete(Notification).where(mine | linked))
    db.execute(delete(TicketEvent).where(TicketEvent.ticket_id.in_(tickets)))
    db.execute(delete(Ticket).where(Ticket.day_id.in_(days)))
    db.execute(delete(ConsultationDay).where(ConsultationDay.doctor_id.in_(demo)))
    db.execute(delete(DayException).where(DayException.doctor_id.in_(demo)))
    db.execute(delete(WeekHours).where(WeekHours.doctor_id.in_(demo)))


def main() -> None:
    load_dotenv()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reset", action="store_true", help="recrée les journées et les tickets")
    args = parser.parse_args()
    password = os.environ.get("SEED_PASSWORD", "")
    if len(password) < 10:
        sys.exit("SEED_PASSWORD doit être défini dans .env (10 caractères au moins).")

    now = datetime.now(UTC)
    with Session(get_engine(), expire_on_commit=False) as db:
        reference_data(db)
        accounts(db, password)
        if args.reset:
            clear_demo(db)
        demo_weeks(db, now)
        if not args.reset and db.scalar(select(func.count()).select_from(ConsultationDay)):
            db.commit()
            print(
                "Des journées existent déjà : rien n’est modifié. Option --reset pour les refaire."
            )
            return
        people = {u.email: u for u in db.scalars(select(User))}
        history(db, people["medecin@demo.dz"], people, now)
        live_day(db, people["medecin@demo.dz"], people, now)
        quiet_day(db, people["cardio@demo.dz"], people, now)
        busy_places(db, people, now)
        coming_days(db, people, now)
        db.commit()
        print(f"Tickets créés : {db.scalar(select(func.count()).select_from(Ticket))}")


if __name__ == "__main__":
    main()
