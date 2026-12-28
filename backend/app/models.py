"""Tables. Les règles que PostgreSQL peut garantir sont écrites ici sous forme de contraintes."""

from datetime import date, datetime, time
from enum import StrEnum

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy import Enum as SqlEnum
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.domain.enums import (
    AbsenceReason,
    DoctorSignal,
    ExceptionKind,
    ExchangeKind,
    ExchangeStatus,
    Intensity,
    LinkStatus,
    Motif,
    NotificationKind,
    Role,
    TicketState,
    UrgencyStatus,
    VerifiedBy,
)

TZ = DateTime(timezone=True)


def enum_column(enum: type[StrEnum], name: str) -> SqlEnum:
    """Texte lisible en base, avec une contrainte CHECK sur les valeurs."""
    return SqlEnum(enum, name=name, native_enum=False, create_constraint=True, length=32)


class Wilaya(Base):
    """Les 69 wilayas de la loi n° 26-06 du 4 avril 2026. Le code officiel sert d'identifiant."""

    __tablename__ = "wilayas"

    code: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    name_fr: Mapped[str] = mapped_column(String(80), unique=True)
    name_ar: Mapped[str] = mapped_column(String(80))


class Commune(Base):
    __tablename__ = "communes"
    # Le même nom existe dans plusieurs wilayas, jamais deux fois dans la même.
    __table_args__ = (UniqueConstraint("wilaya_code", "name_fr", name="uq_commune_in_wilaya"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    wilaya_code: Mapped[int] = mapped_column(ForeignKey("wilayas.code"))
    name_fr: Mapped[str] = mapped_column(String(80))
    name_ar: Mapped[str] = mapped_column(String(80))
    latitude: Mapped[float]
    longitude: Mapped[float]


class Specialty(Base):
    """Importée depuis le CSV. Donne les durées par défaut d'une journée."""

    __tablename__ = "specialties"
    __table_args__ = (
        CheckConstraint("control_minutes BETWEEN 5 AND 120", name="ck_specialty_control"),
        CheckConstraint("consultation_minutes BETWEEN 5 AND 120", name="ck_specialty_consultation"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True)
    # Pour regrouper une longue liste : cœur, yeux et tête, chirurgie…
    family: Mapped[str] = mapped_column(String(20), default="GENERALE")
    name_fr: Mapped[str] = mapped_column(String(80))
    name_ar: Mapped[str] = mapped_column(String(80))
    control_minutes: Mapped[int]
    consultation_minutes: Mapped[int]


class Practice(Base):
    __tablename__ = "practices"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    address: Mapped[str] = mapped_column(String(200))
    commune_id: Mapped[int] = mapped_column(ForeignKey("communes.id"), index=True)
    phone: Mapped[str | None] = mapped_column(String(20))
    # Position sur la carte. Vide : le centre de la commune est utilisé.
    latitude: Mapped[float | None]
    longitude: Mapped[float | None]

    commune: Mapped[Commune] = relationship()


FULL_NAME = (
    "trim(CASE WHEN role = 'MEDECIN' THEN 'Dr ' ELSE '' END || first_name || ' ' || last_name)"
)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("email = lower(email)", name="ck_user_email_lower"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(enum_column(Role, "ck_user_role"))
    first_name: Mapped[str] = mapped_column(String(60))
    last_name: Mapped[str] = mapped_column(String(60))
    # Calculé par PostgreSQL : toujours en accord avec le prénom et le nom.
    full_name: Mapped[str] = mapped_column(String(130), Computed(FULL_NAME, persisted=True))
    # Date de la photo de profil. Vide : pas de photo. L'image est dans `user_photos`.
    photo_at: Mapped[datetime | None] = mapped_column(TZ)
    phone: Mapped[str | None] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(TZ, server_default=func.now())
    # Dernier changement de mot de passe : les sessions ouvertes avant ne valent plus rien.
    password_at: Mapped[datetime | None] = mapped_column(TZ)

    patient: Mapped["PatientProfile | None"] = relationship(back_populates="user")
    staff: Mapped["StaffProfile | None"] = relationship(back_populates="user")


class PatientProfile(Base):
    """La commune est facultative : sans elle, pas d'heure de départ conseillée."""

    __tablename__ = "patient_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    commune_id: Mapped[int | None] = mapped_column(ForeignKey("communes.id"), index=True)
    # Vide pour un compte ancien. Sert aux calculs de gravité et de risque.
    birth_date: Mapped[date | None]

    user: Mapped[User] = relationship(back_populates="patient")
    commune: Mapped[Commune | None] = relationship()


class UserPhoto(Base):
    """À part, pour ne jamais charger l'image avec le compte."""

    __tablename__ = "user_photos"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    media_type: Mapped[str] = mapped_column(String(40))
    data: Mapped[bytes] = mapped_column(LargeBinary)


class StaffProfile(Base):
    """Médecin ou secrétaire. Seul un médecin a une spécialité.

    Le cabinet d'une secrétaire est facultatif : ses droits viennent de `StaffLink`.
    """

    __tablename__ = "staff_profiles"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    practice_id: Mapped[int | None] = mapped_column(ForeignKey("practices.id"), index=True)
    specialty_id: Mapped[int | None] = mapped_column(ForeignKey("specialties.id"), index=True)
    # Numéro déclaré à l'inscription. `verified_at` : contrôlé par l'équipe DZ-MedQueue.
    order_number: Mapped[str | None] = mapped_column(String(30))
    verified_at: Mapped[datetime | None] = mapped_column(TZ)

    user: Mapped[User] = relationship(back_populates="staff")
    practice: Mapped[Practice | None] = relationship()
    specialty: Mapped[Specialty | None] = relationship()


class StaffLink(Base):
    """Une secrétaire travaille pour un médecin. Seul le statut ACCEPTE donne des droits."""

    __tablename__ = "staff_links"
    __table_args__ = (UniqueConstraint("secretary_id", "doctor_id", name="uq_staff_link"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    secretary_id: Mapped[int] = mapped_column(ForeignKey("staff_profiles.user_id"))
    doctor_id: Mapped[int] = mapped_column(ForeignKey("staff_profiles.user_id"), index=True)
    status: Mapped[LinkStatus] = mapped_column(
        enum_column(LinkStatus, "ck_link_status"), default=LinkStatus.EN_ATTENTE
    )
    created_at: Mapped[datetime] = mapped_column(TZ)
    answered_at: Mapped[datetime | None] = mapped_column(TZ)

    secretary: Mapped[StaffProfile] = relationship(foreign_keys=[secretary_id])
    doctor: Mapped[StaffProfile] = relationship(foreign_keys=[doctor_id])


class WeekHours(Base):
    """Semaine habituelle d'un médecin. Vendredi et samedi : seulement par `DayException`."""

    __tablename__ = "week_hours"
    __table_args__ = (
        CheckConstraint("weekday IN (0, 1, 2, 3, 6)", name="ck_week_no_weekend"),
        CheckConstraint("opens < closes", name="ck_week_hours"),
        CheckConstraint("(pause_at IS NULL) = (pause_minutes IS NULL)", name="ck_week_pause"),
    )

    doctor_id: Mapped[int] = mapped_column(ForeignKey("staff_profiles.user_id"), primary_key=True)
    weekday: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)  # 0 : lundi
    # Heures locales, à Alger.
    opens: Mapped[time]
    closes: Mapped[time]
    pause_at: Mapped[time | None]
    pause_minutes: Mapped[int | None]


class DayException(Base):
    """Un vendredi ouvert avec l'accord du médecin, ou un jour habituel fermé par le cabinet."""

    __tablename__ = "day_exceptions"
    __table_args__ = (
        UniqueConstraint("doctor_id", "day", name="uq_exception_per_day"),
        CheckConstraint(
            "(kind = 'OUVERTURE') = (opens IS NOT NULL AND closes IS NOT NULL AND opens < closes)",
            name="ck_exception_hours",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    doctor_id: Mapped[int] = mapped_column(ForeignKey("staff_profiles.user_id"))
    day: Mapped[date]
    kind: Mapped[ExceptionKind] = mapped_column(enum_column(ExceptionKind, "ck_exception_kind"))
    status: Mapped[LinkStatus] = mapped_column(enum_column(LinkStatus, "ck_exception_status"))
    opens: Mapped[time | None]
    closes: Mapped[time | None]
    asked_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(TZ)
    answered_at: Mapped[datetime | None] = mapped_column(TZ)

    asked_by: Mapped[User] = relationship()


class ConsultationDay(Base):
    """Préparée au premier ticket pris à l'avance, puis ouverte par la secrétaire le jour même."""

    __tablename__ = "consultation_days"
    __table_args__ = (
        Index(
            "uq_day_open_per_doctor",
            "doctor_id",
            unique=True,
            postgresql_where=text("closed_at IS NULL AND opened_at IS NOT NULL"),
        ),
        Index(
            "uq_day_per_doctor",
            "doctor_id",
            "day",
            unique=True,
            postgresql_where=text("closed_at IS NULL"),
        ),
        CheckConstraint("control_minutes BETWEEN 5 AND 120", name="ck_day_control"),
        CheckConstraint("consultation_minutes BETWEEN 5 AND 120", name="ck_day_consultation"),
        CheckConstraint("emergency_minutes BETWEEN 5 AND 120", name="ck_day_emergency"),
        CheckConstraint("max_tickets BETWEEN 1 AND 200", name="ck_day_max_tickets"),
        CheckConstraint("pause_minutes BETWEEN 5 AND 180", name="ck_day_pause"),
        CheckConstraint("(pause_at IS NULL) = (pause_minutes IS NULL)", name="ck_day_pause_whole"),
        CheckConstraint("seats BETWEEN 1 AND 200", name="ck_day_seats"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    doctor_id: Mapped[int] = mapped_column(ForeignKey("staff_profiles.user_id"), index=True)
    day: Mapped[date]
    starts_at: Mapped[datetime] = mapped_column(TZ)
    opened_at: Mapped[datetime | None] = mapped_column(TZ)
    closed_at: Mapped[datetime | None] = mapped_column(TZ)
    control_minutes: Mapped[int]
    consultation_minutes: Mapped[int]
    emergency_minutes: Mapped[int]
    max_tickets: Mapped[int]
    # Retard annoncé : la file reprend à cette heure.
    resume_at: Mapped[datetime | None] = mapped_column(TZ)
    # Fin souhaitée : au-delà, les patients ne peuvent plus prendre de ticket en ligne.
    ends_at: Mapped[datetime | None] = mapped_column(TZ)
    pause_at: Mapped[datetime | None] = mapped_column(TZ)
    pause_minutes: Mapped[int | None]
    # Places assises dans la salle d'attente.
    seats: Mapped[int | None]
    # Mot du cabinet, lu par les patients.
    note: Mapped[str | None] = mapped_column(String(200))
    # Conditions du jour : météo, transports, équipe… Leurs effets sont dans domain/conditions.py.
    conditions: Mapped[dict] = mapped_column(JSON, default=dict)
    # Dernier signal du médecin, effacé dès que la secrétaire fait avancer la file.
    signal: Mapped[DoctorSignal | None] = mapped_column(enum_column(DoctorSignal, "ck_day_signal"))
    signal_at: Mapped[datetime | None] = mapped_column(TZ)

    doctor: Mapped[StaffProfile] = relationship()


ACTIVE_STATES = "state IN ('APPELE', 'EN_CONSULTATION')"
OPEN_STATES = "state IN ('EN_ATTENTE', 'APPELE', 'EN_CONSULTATION')"


class Ticket(Base):
    __tablename__ = "tickets"
    __table_args__ = (
        UniqueConstraint("day_id", "number", name="uq_ticket_number"),
        # Un seul patient appelé ou en consultation à la fois.
        Index(
            "uq_ticket_active_per_day", "day_id", unique=True, postgresql_where=text(ACTIVE_STATES)
        ),
        # Un patient ne peut pas avoir deux tickets en cours dans la même journée.
        Index(
            "uq_ticket_open_per_patient",
            "day_id",
            "patient_id",
            unique=True,
            postgresql_where=text(OPEN_STATES),
        ),
        Index("ix_ticket_patient_created", "patient_id", "created_at"),
        CheckConstraint("duration_minutes BETWEEN 5 AND 120", name="ck_ticket_duration"),
        CheckConstraint(
            "(state = 'ABSENT') = (absence_reason IS NOT NULL)", name="ck_ticket_absence_reason"
        ),
        CheckConstraint(
            "(motif = 'URGENCE') = (urgency <> 'AUCUNE')", name="ck_ticket_urgency_motif"
        ),
        CheckConstraint(
            "(verified_at IS NULL) = (verified_by IS NULL)", name="ck_ticket_verified_whole"
        ),
        # Personne n'entre chez le médecin sans ticket vérifié, même si le code se trompe.
        CheckConstraint(
            "started_at IS NULL OR verified_at IS NOT NULL", name="ck_ticket_verified_first"
        ),
        CheckConstraint("(gps_km IS NULL) = (gps_at IS NULL)", name="ck_ticket_gps_whole"),
        CheckConstraint("gps_km >= 0", name="ck_ticket_gps_km"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    day_id: Mapped[int] = mapped_column(ForeignKey("consultation_days.id"))
    number: Mapped[int]
    # Heure choisie par le patient, ou trou donné par l'accueil. C'est elle qui fait l'ordre.
    planned_at: Mapped[datetime] = mapped_column(TZ)
    # Départage deux tickets à la même heure, après un échange accepté.
    rank: Mapped[int]
    # Seul contenu du QR code : aléatoire, sans information personnelle.
    code: Mapped[str] = mapped_column(String(32), unique=True)
    # Vide quand la secrétaire crée le ticket d'un patient sans compte.
    patient_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    patient_name: Mapped[str] = mapped_column(String(120))
    patient_phone: Mapped[str | None] = mapped_column(String(20))
    # Ticket absent que celui-ci remplace. Unique : un absent n'est repris qu'une fois.
    previous_ticket_id: Mapped[int | None] = mapped_column(ForeignKey("tickets.id"), unique=True)

    motif: Mapped[Motif] = mapped_column(enum_column(Motif, "ck_ticket_motif"))
    duration_minutes: Mapped[int]
    urgency: Mapped[UrgencyStatus] = mapped_column(
        enum_column(UrgencyStatus, "ck_ticket_urgency"), default=UrgencyStatus.AUCUNE
    )
    # Danger immédiat : le cabinet le fait passer sans attendre l'accord des patients de devant.
    priority: Mapped[bool] = mapped_column(default=False)
    # Ce que le patient a écrit. Sert à estimer la gravité, recalculée à la lecture.
    description: Mapped[str | None] = mapped_column(String(500))
    # Codes choisis dans la liste de la spécialité (app/data/symptomes.csv).
    symptoms: Mapped[list[str]] = mapped_column(JSON, default=list)
    intensity: Mapped[Intensity | None] = mapped_column(
        enum_column(Intensity, "ck_ticket_intensity")
    )
    has_vehicle: Mapped[bool | None]

    state: Mapped[TicketState] = mapped_column(
        enum_column(TicketState, "ck_ticket_state"), default=TicketState.EN_ATTENTE
    )
    absence_reason: Mapped[AbsenceReason | None] = mapped_column(
        enum_column(AbsenceReason, "ck_ticket_absence")
    )
    absence_excused: Mapped[bool] = mapped_column(default=False)

    created_at: Mapped[datetime] = mapped_column(TZ)
    on_the_way_at: Mapped[datetime | None] = mapped_column(TZ)
    arrived_at: Mapped[datetime | None] = mapped_column(TZ)
    verified_at: Mapped[datetime | None] = mapped_column(TZ)
    verified_by: Mapped[VerifiedBy | None] = mapped_column(
        enum_column(VerifiedBy, "ck_ticket_verified_by")
    )
    # Position partagée : la dernière distance au cabinet, jamais les coordonnées.
    gps_km: Mapped[float | None]
    gps_at: Mapped[datetime | None] = mapped_column(TZ)
    called_at: Mapped[datetime | None] = mapped_column(TZ)
    started_at: Mapped[datetime | None] = mapped_column(TZ)
    finished_at: Mapped[datetime | None] = mapped_column(TZ)

    # Première heure annoncée, puis dernière heure communiquée au patient.
    initial_estimate_at: Mapped[datetime] = mapped_column(TZ)
    notified_estimate_at: Mapped[datetime] = mapped_column(TZ)

    day: Mapped[ConsultationDay] = relationship()
    patient: Mapped[User | None] = relationship()
    events: Mapped[list["TicketEvent"]] = relationship(
        back_populates="ticket", order_by="TicketEvent.id"
    )
    files: Mapped[list["TicketFile"]] = relationship(order_by="TicketFile.id")


class TicketFile(Base):
    """Document joint par le patient, lisible par son médecin seulement. Effacé après 30 jours."""

    __tablename__ = "ticket_files"

    id: Mapped[int] = mapped_column(primary_key=True)
    ticket_id: Mapped[int] = mapped_column(ForeignKey("tickets.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    media_type: Mapped[str] = mapped_column(String(40))
    size: Mapped[int]
    data: Mapped[bytes] = mapped_column(LargeBinary, deferred=True)
    created_at: Mapped[datetime] = mapped_column(TZ)


class Exchange(Base):
    """Demande faite à un patient (`giver`) de laisser passer celui qui le suit (`receiver`).

    ECHANGE : entre deux voisins, et un ticket n'est sollicité qu'une fois.
    URGENCE : posée à chaque patient devant une urgence acceptée par le cabinet.
    """

    __tablename__ = "exchanges"
    __table_args__ = (
        CheckConstraint("giver_id <> receiver_id", name="ck_exchange_two_tickets"),
        Index(
            "uq_exchange_pending_receiver",
            "receiver_id",
            unique=True,
            postgresql_where=text("status = 'PROPOSE' AND kind = 'ECHANGE'"),
        ),
        Index(
            "uq_exchange_giver_once",
            "giver_id",
            unique=True,
            postgresql_where=text("kind = 'ECHANGE'"),
        ),
        UniqueConstraint("giver_id", "receiver_id", "kind", name="uq_exchange_pair"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    day_id: Mapped[int] = mapped_column(ForeignKey("consultation_days.id"), index=True)
    kind: Mapped[ExchangeKind] = mapped_column(
        enum_column(ExchangeKind, "ck_exchange_kind"), default=ExchangeKind.ECHANGE
    )
    giver_id: Mapped[int] = mapped_column(ForeignKey("tickets.id"))
    receiver_id: Mapped[int] = mapped_column(ForeignKey("tickets.id"))
    status: Mapped[ExchangeStatus] = mapped_column(
        enum_column(ExchangeStatus, "ck_exchange_status"), default=ExchangeStatus.PROPOSE
    )
    created_at: Mapped[datetime] = mapped_column(TZ)
    expires_at: Mapped[datetime] = mapped_column(TZ)
    answered_at: Mapped[datetime | None] = mapped_column(TZ)
    # Réponse donnée de vive voix et notée par le cabinet. Vide : le patient a répondu lui-même.
    recorded_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))


class TicketEvent(Base):
    """Historique des changements d'état : qui, quand, de quoi vers quoi."""

    __tablename__ = "ticket_events"

    id: Mapped[int] = mapped_column(primary_key=True)
    ticket_id: Mapped[int] = mapped_column(ForeignKey("tickets.id"), index=True)
    from_state: Mapped[TicketState | None] = mapped_column(
        enum_column(TicketState, "ck_event_from")
    )
    to_state: Mapped[TicketState] = mapped_column(enum_column(TicketState, "ck_event_to"))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    at: Mapped[datetime] = mapped_column(TZ)

    ticket: Mapped[Ticket] = relationship(back_populates="events")


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("ix_notification_user", "user_id", "id"),
        Index("ix_notification_ticket", "ticket_id", "kind"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    # Vide pour un message qui ne parle pas d'un ticket (rattachement, mot du médecin…).
    ticket_id: Mapped[int | None] = mapped_column(ForeignKey("tickets.id"))
    kind: Mapped[NotificationKind] = mapped_column(enum_column(NotificationKind, "ck_notif_kind"))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(TZ)
    read_at: Mapped[datetime | None] = mapped_column(TZ)


class TravelCache(Base):
    """Trajets entre communes, demandés une seule fois au service OSRM."""

    __tablename__ = "travel_cache"

    origin_id: Mapped[int] = mapped_column(ForeignKey("communes.id"), primary_key=True)
    destination_id: Mapped[int] = mapped_column(ForeignKey("communes.id"), primary_key=True)
    km: Mapped[float]
    minutes: Mapped[int]
    fetched_at: Mapped[datetime] = mapped_column(TZ)


class WeatherSnapshot(Base):
    """Dernière météo connue d'une commune, réutilisée pendant 30 minutes."""

    __tablename__ = "weather_snapshots"

    commune_id: Mapped[int] = mapped_column(ForeignKey("communes.id"), primary_key=True)
    rain_mm: Mapped[float]
    code: Mapped[int | None]
    temperature: Mapped[float | None]
    wind_kmh: Mapped[float | None]
    fetched_at: Mapped[datetime] = mapped_column(TZ)
