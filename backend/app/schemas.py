"""Formes des données échangées. Le contrat `docs/api/API_CONTRACT.yaml` en est tiré."""

from datetime import UTC, date, datetime, time
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.domain.enums import (
    AbsenceReason,
    Crowd,
    DayStatus,
    DoctorSignal,
    Equipment,
    ExchangeKind,
    ExchangeStatus,
    Intensity,
    LinkStatus,
    Motif,
    NotificationKind,
    Period,
    RiskLevel,
    Roads,
    Role,
    SeverityLevel,
    Team,
    TicketState,
    Transport,
    UrgencyDecision,
    UrgencyStatus,
    VerifiedBy,
    Weather,
)

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
# Mobile ou fixe algérien : 0550123456, 034201234 ou +213550123456.
Phone = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^(0|\+213)[2-7][0-9]{7,8}$")
]
PersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]
Minutes = Annotated[int, Field(ge=5, le=120)]
SymptomCode = Annotated[str, StringConstraints(pattern=r"^[A-Z_]{3,40}$")]


def _real_birth(v: date | None) -> date | None:
    today = datetime.now(UTC).date()
    if v is not None and not date(today.year - 120, 1, 1) <= v <= today:
        raise ValueError("Date de naissance impossible")
    return v


BirthDate = Annotated[date, AfterValidator(_real_birth)]
Symptoms = Annotated[list[SymptomCode], Field(max_length=10)]


def _strong(v: str) -> str:
    """Même règle que sous le champ, à l'écran. Les comptes d'avant gardent leur mot de passe."""
    kinds = (str.isupper, str.islower, str.isdigit, lambda c: not c.isalnum() and not c.isspace())
    if not all(any(kind(c) for c in v) for kind in kinds):
        raise ValueError("Il faut une majuscule, une minuscule, un chiffre et un signe")
    return v


Password = Annotated[str, Field(min_length=10, max_length=128), AfterValidator(_strong)]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Erreurs


class ErrorBody(BaseModel):
    code: str
    message: str
    fields: dict[str, str] | None = None


class ErrorOut(BaseModel):
    error: ErrorBody


class Health(BaseModel):
    status: Literal["ok"]


# --- Référentiels


class WilayaOut(Out):
    code: int
    name_fr: str
    name_ar: str


class CommuneOut(Out):
    id: int
    wilaya_code: int
    name_fr: str
    name_ar: str
    latitude: float
    longitude: float


class SpecialtyOut(Out):
    id: int
    code: str
    family: str
    name_fr: str
    name_ar: str
    control_minutes: int
    consultation_minutes: int


class SymptomOut(Out):
    """Symptôme à cocher. Les points ne sont pas montrés au patient."""

    code: str
    motif: Motif = Field(description="CONSULTATION ou CONTROLE : la liste où il apparaît")
    danger: bool
    name_fr: str
    name_en: str
    name_ar: str


class PracticeOut(Out):
    id: int
    name: str
    address: str
    commune: CommuneOut
    phone: str | None
    latitude: float
    longitude: float


# --- Comptes


class AccountIn(In):
    email: EmailStr
    password: Password
    first_name: PersonName
    last_name: PersonName
    phone: Phone

    @field_validator("email")
    @classmethod
    def lower(cls, v: str) -> str:
        return v.lower()


class RegisterIn(AccountIn):
    commune_id: int | None = None
    birth_date: BirthDate


class PracticeIn(In):
    name: Name
    address: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=200)]
    commune_id: int
    phone: Phone
    # Point posé sur la carte. Vide : le centre de la commune. Bornes de l'Algérie.
    latitude: Annotated[float, Field(ge=18, le=38)] | None = None
    longitude: Annotated[float, Field(ge=-9, le=12.5)] | None = None

    @model_validator(mode="after")
    def whole_position(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("La latitude et la longitude vont ensemble")
        return self


class DoctorRegisterIn(AccountIn):
    specialty_id: int
    order_number: Annotated[
        str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z0-9/ .-]{3,30}$")
    ] = Field(description="Numéro d'inscription à l'Ordre, déclaré par le médecin")
    practice: PracticeIn


class SecretaryRegisterIn(AccountIn):
    pass


class PasswordIn(In):
    current: Annotated[str, Field(min_length=1, max_length=128)]
    new: Password


class LoginIn(In):
    email: EmailStr
    password: Annotated[str, Field(min_length=1, max_length=128)]

    @field_validator("email")
    @classmethod
    def lower(cls, v: str) -> str:
        return v.lower()


class ProfileIn(In):
    first_name: PersonName | None = None
    last_name: PersonName | None = None
    phone: Phone | None = None
    commune_id: int | None = None
    birth_date: BirthDate | None = None


class UserOut(Out):
    id: int
    email: str
    role: Role
    first_name: str
    last_name: str
    full_name: str
    phone: str | None
    photo_at: datetime | None
    commune: CommuneOut | None = None
    birth_date: date | None = None
    practice: PracticeOut | None = None
    specialty: SpecialtyOut | None = None
    verified: bool = Field(False, description="Médecin contrôlé par l'équipe DZ-MedQueue")


class SessionOut(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: UserOut


# --- Prise de ticket, côté patient


class MotifOffer(BaseModel):
    motif: Motif
    duration_minutes: int


class DoctorOut(BaseModel):
    """Médecin visible par les patients, avec sa journée ouverte s'il y en a une."""

    id: int
    full_name: str
    phone: str | None = Field(description="Numéro du médecin ; celui du cabinet est dans practice")
    photo_at: datetime | None
    specialty: SpecialtyOut | None
    practice: PracticeOut
    verified: bool
    published: bool = Field(description="Le cabinet a ouvert au moins un jour de la semaine")
    open_today: bool
    note: str | None = Field(description="Mot du cabinet pour aujourd'hui")
    waiting_count: int = Field(description="Patients qui attendent aujourd'hui")
    next_slot_at: datetime | None = Field(
        description="Première heure libre d'une consultation où ce patient peut être là"
    )
    is_full: bool = Field(description="Plus aucune heure libre de la semaine")
    motifs: list[MotifOffer]


class ReasonIn(In):
    """Ce qui amène le patient. Sert à trouver les heures assez longues."""

    motif: Motif
    symptoms: Symptoms = Field([], description="Codes de GET /symptoms")
    intensity: Intensity | None = None
    description: Description | None = Field(
        None, description="Facultatif si un symptôme est choisi"
    )


class AgendaDay(BaseModel):
    day: date
    status: DayStatus
    times: list[datetime] = Field(description="Heures libres, assez longues pour ce motif")
    near_times: list[datetime] = Field(
        description="Heures libres avant l'arrivée estimée du patient : s'il est déjà tout près"
    )
    taken: bool = Field(False, description="Ce patient a déjà un ticket ce jour-là")


class AgendaOut(BaseModel):
    """Aujourd'hui et les 7 jours suivants."""

    duration_minutes: int
    travel_minutes: int | None = Field(description="Trajet pris en compte pour aujourd'hui")
    days: list[AgendaDay]


def _aware(v: datetime) -> datetime:
    if v.tzinfo is None:
        raise ValueError("Le fuseau horaire est obligatoire")
    return v


Moment = Annotated[datetime, AfterValidator(_aware)]


class TicketIn(ReasonIn):
    doctor_id: int
    at: Moment = Field(description="Heure choisie dans l'agenda du médecin")
    has_vehicle: bool
    overlap_ok: bool = Field(
        False, description="Le patient sait qu'il a déjà un ticket à la même heure"
    )
    danger_checked: bool = Field(
        False, description="Le patient a lu les numéros de secours et dit ne pas être en danger"
    )

    @model_validator(mode="after")
    def some_reason(self):
        if not self.symptoms and not self.description:
            raise ValueError("Choisissez un symptôme, ou décrivez le problème")
        return self


class TravelOut(BaseModel):
    minutes: int = Field(description="Trajet normal")
    extra_minutes: int = Field(description="Ajouté à cause des conditions du jour")
    reasons: list[str] = Field(description="Conditions qui rallongent : PLUIE, GREVE…")
    km: float
    approximate: bool


class PositionIn(In):
    """Sert à calculer une distance, puis disparaît : les coordonnées ne sont pas enregistrées."""

    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class PositionOut(BaseModel):
    """Position partagée par le patient, de moins de 10 minutes."""

    km: float = Field(description="Distance estimée jusqu'au cabinet")
    minutes: int = Field(description="Trajet estimé, conditions du jour comprises")
    at: datetime


class FileOut(Out):
    id: int
    name: str
    media_type: str
    size: int


class ExchangeOut(BaseModel):
    """Échange proposé. Ne dit jamais qui est l'autre patient, ni pourquoi il est pressé."""

    id: int
    kind: ExchangeKind
    role: Literal["CEDER", "AVANCER"]
    new_estimate_at: datetime = Field(description="Heure de passage si l'échange se fait")
    expires_at: datetime
    accepted: int = Field(description="Urgence : nombre de patients qui ont dit oui")
    asked: int = Field(description="Urgence : nombre de patients interrogés")


class PatientTicketOut(BaseModel):
    """Vue du patient : aucune donnée sur les autres patients, ni sur le risque d'absence."""

    id: int
    number: int
    code: str
    state: TicketState
    motif: Motif
    urgency: UrgencyStatus
    absence_reason: AbsenceReason | None
    reopened: bool = Field(description="Fermée puis rouverte : on peut y reprendre une heure")
    day_id: int
    day: date
    day_open: bool = Field(description="La secrétaire a ouvert la journée")
    planned_at: datetime = Field(description="Heure choisie par le patient")
    doctor_id: int
    doctor_name: str
    doctor_phone: str | None
    practice: PracticeOut
    created_at: datetime
    called_at: datetime | None
    started_at: datetime | None
    finished_at: datetime | None
    on_the_way_at: datetime | None
    arrived_at: datetime | None
    verified_at: datetime | None = Field(description="QR code contrôlé à l'accueil")
    people_ahead: int | None
    people_behind: int | None = Field(description="Patients qui attendent après celui-ci")
    current_number: int | None = Field(description="Numéro appelé ou en consultation")
    estimated_at: datetime | None
    initial_estimate_at: datetime
    doctor_resumes_at: datetime | None
    day_note: str | None
    leave_at: datetime | None = Field(description="null si la commune est inconnue")
    travel: TravelOut | None
    position: PositionOut | None = Field(description="null sans partage, ou trop ancienne")
    description: str | None
    symptoms: list[SymptomOut]
    files: list[FileOut]
    exchange: ExchangeOut | None
    server_time: datetime


class ExchangeAnswerIn(In):
    accept: bool


class ReadIn(In):
    ids: list[int] | None = Field(None, max_length=200, description="Vide : tout marquer comme lu")


class NotificationOut(Out):
    id: int
    ticket_id: int | None
    kind: NotificationKind
    payload: dict[str, str | int | None]
    created_at: datetime
    read_at: datetime | None


# --- Cabinet


class DayConditions(In):
    """Ce que la secrétaire sait ce matin. Les effets sont calculés par le serveur."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    weather: Weather = Weather.NUAGES
    transport: Transport = Transport.NORMAUX
    roads: Roads = Roads.FLUIDES
    period: Period = Period.NORMALE
    crowd: Crowd = Crowd.NORMALE
    team: Team = Team.COMPLETE
    equipment: Equipment = Equipment.NORMAL


class EffectOut(Out):
    code: str
    percent: int


class DayOptions(In):
    ends_at: datetime | None = None
    pause_at: datetime | None = None
    pause_minutes: Annotated[int, Field(ge=5, le=180)] | None = None
    seats: Annotated[int, Field(ge=1, le=200)] | None = None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None

    @field_validator("ends_at", "pause_at")
    @classmethod
    def aware_option(cls, v: datetime | None) -> datetime | None:
        if v is not None and v.tzinfo is None:
            raise ValueError("Le fuseau horaire est obligatoire")
        return v

    @model_validator(mode="after")
    def whole_pause(self):
        if (self.pause_at is None) != (self.pause_minutes is None):
            raise ValueError("Une pause a une heure et une durée")
        return self


class DayIn(DayOptions):
    doctor_id: int | None = Field(None, description="Obligatoire pour une secrétaire")
    starts_at: datetime
    conditions: DayConditions = DayConditions()
    control_minutes: Minutes | None = None
    consultation_minutes: Minutes | None = None
    emergency_minutes: Minutes = 20
    max_tickets: Annotated[int, Field(ge=1, le=200)] = 40

    @field_validator("starts_at")
    @classmethod
    def aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("Le fuseau horaire est obligatoire")
        return v


class DayPatch(DayOptions):
    conditions: DayConditions | None = None
    control_minutes: Minutes | None = None
    consultation_minutes: Minutes | None = None
    emergency_minutes: Minutes | None = None
    max_tickets: Annotated[int, Field(ge=1, le=200)] | None = None


class DayAdviceIn(In):
    """Brouillon de la journée. Sans `conditions`, celles proposées par le serveur sont prises."""

    doctor_id: int | None = None
    starts_at: datetime
    ends_at: datetime | None = None
    pause_minutes: Annotated[int, Field(ge=0, le=180)] = 0
    conditions: DayConditions | None = None

    @field_validator("starts_at", "ends_at")
    @classmethod
    def aware(cls, v: datetime | None) -> datetime | None:
        if v is not None and v.tzinfo is None:
            raise ValueError("Le fuseau horaire est obligatoire")
        return v


class WeatherOut(BaseModel):
    weather: Weather
    temperature: float
    rain_mm: float


class DayAdviceOut(BaseModel):
    weather: WeatherOut | None = Field(description="Météo réelle. null : service indisponible")
    suggested: DayConditions
    travel_effects: list[EffectOut]
    duration_effects: list[EffectOut]
    control_minutes: int
    consultation_minutes: int
    max_tickets: int | None = Field(description="null sans heure de fin")


class DelayIn(In):
    """Un nombre de minutes, ou l'heure d'arrivée du médecin."""

    minutes: Annotated[int, Field(ge=0, le=480)] | None = Field(
        None, description="0 annule le retard annoncé"
    )
    arrives_at: datetime | None = None

    @model_validator(mode="after")
    def one_of(self):
        if (self.minutes is None) == (self.arrives_at is None):
            raise ValueError("Donnez les minutes, ou l'heure d'arrivée")
        if self.arrives_at is not None and self.arrives_at.tzinfo is None:
            raise ValueError("Le fuseau horaire est obligatoire")
        return self


class SignalIn(In):
    """FINI : j'ai fini avec ce patient. PRET : je peux recevoir le suivant."""

    signal: DoctorSignal


class CloseIn(In):
    force: bool = Field(False, description="Clôture même s'il reste des patients en attente")


class StaffMember(BaseModel):
    id: int
    full_name: str
    specialty: SpecialtyOut | None


class DayOut(BaseModel):
    id: int
    doctor: StaffMember
    day: date
    starts_at: datetime
    opened_at: datetime | None = Field(description="null : préparée, pas encore ouverte")
    closed_at: datetime | None
    control_minutes: int
    consultation_minutes: int
    emergency_minutes: int
    max_tickets: int
    resume_at: datetime | None
    ends_at: datetime | None
    pause_at: datetime | None
    pause_minutes: int | None
    seats: int | None
    note: str | None
    conditions: DayConditions
    travel_effects: list[EffectOut]
    duration_effects: list[EffectOut]
    signal: DoctorSignal | None = Field(description="Dernier signal du médecin, sans suite encore")
    signal_at: datetime | None


class RiskReasonOut(Out):
    code: str = Field(description="HABITUEL, ABSENCES, CANICULE, METEO_AGE, EN_ROUTE…")
    points: int = Field(description="Points de pourcentage ajoutés ou retirés")
    value: float | None


class RiskOut(Out):
    level: RiskLevel
    score: int = Field(description="Probabilité d'absence, en pour cent")
    reasons: list[RiskReasonOut]


class SeverityReasonOut(Out):
    code: str
    points: int
    source: Literal["CHOISI", "LU", "PROFIL"] = Field(
        description="Coché par le patient, lu par l'IA dans son texte, ou tiré de son profil"
    )


class SeverityOut(Out):
    """Gravité sur 100 : symptômes cochés, texte et profil. Aide au tri, pas un diagnostic."""

    level: SeverityLevel
    score: int
    danger: bool
    reasons: list[SeverityReasonOut]


class RequestOut(BaseModel):
    """Question posée à un patient de devant, et sa réponse."""

    id: int
    ticket_id: int
    number: int
    patient_name: str
    status: ExchangeStatus
    can_record: bool = Field(description="Le cabinet peut noter une réponse donnée de vive voix")
    expires_at: datetime


class StaffTicketOut(BaseModel):
    id: int
    day_id: int
    number: int
    patient_id: int | None
    patient_name: str
    patient_phone: str | None
    motif: Motif
    urgency: UrgencyStatus
    description: str | None
    symptoms: list[SymptomOut]
    intensity: Intensity | None
    has_vehicle: bool | None
    priority: bool = Field(description="Danger immédiat : passe sans attendre l'accord des autres")
    requests: list[RequestOut] = Field(description="Urgence : réponses des patients de devant")
    photo_at: datetime | None
    severity: SeverityOut | None = Field(description="null sans symptôme ni description")
    exchange: Literal["CEDER", "AVANCER"] | None = Field(
        description="Un échange attend la réponse du patient de devant"
    )
    state: TicketState
    absence_reason: AbsenceReason | None
    absence_excused: bool
    duration_minutes: int
    created_at: datetime
    planned_at: datetime
    on_the_way_at: datetime | None
    arrived_at: datetime | None
    verified_at: datetime | None
    verified_by: VerifiedBy | None
    called_at: datetime | None
    started_at: datetime | None
    finished_at: datetime | None
    people_ahead: int | None
    estimated_at: datetime | None
    initial_estimate_at: datetime
    previous_ticket_id: int | None
    position: PositionOut | None = Field(description="Partagée par le patient, sinon null")
    risk: RiskOut | None = Field(description="null si désactivé, sans compte, ou ticket terminé")


class QueueOut(BaseModel):
    day: DayOut
    tickets: list[StaffTicketOut] = Field(
        description="Patient actuel, puis file dans l'ordre de passage, puis tickets finis"
    )
    next_ticket_id: int | None = Field(description="Ticket que « Appeler le suivant » choisira")
    expected_end_at: datetime
    weather: WeatherOut | None
    server_time: datetime


class WalkInIn(In):
    """Ticket créé au cabinet : pour un patient connu, ou pour une personne sans compte."""

    patient_id: int | None = None
    patient_name: Name | None = None
    patient_phone: Phone | None = None
    motif: Motif
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = (
        None
    )
    symptoms: Symptoms = []
    intensity: Intensity | None = None
    arrived: bool = True
    immediate: bool = Field(False, description="Urgence vitale : passe sans demander aux autres")


class BookingIn(WalkInIn):
    """Heure réservée par la secrétaire pour une personne qui n'est pas au cabinet."""

    at: Moment


class HoursIn(In):
    """Heures locales, à Alger."""

    opens: time
    closes: time
    pause_at: time | None = None
    pause_minutes: Annotated[int, Field(ge=5, le=180)] | None = None

    @model_validator(mode="after")
    def real_hours(self):
        if any(t and t.tzinfo for t in (self.opens, self.closes, self.pause_at)):
            raise ValueError("Donnez l'heure locale, sans fuseau")
        if self.opens >= self.closes:
            raise ValueError("La fermeture doit être après l'ouverture")
        if (self.pause_at is None) != (self.pause_minutes is None):
            raise ValueError("Une pause a une heure et une durée")
        if self.pause_at and not self.opens < self.pause_at < self.closes:
            raise ValueError("La pause doit être pendant la journée")
        return self


class WeekdayIn(HoursIn):
    weekday: Literal[0, 1, 2, 3, 6] = Field(description="0 : lundi. Vendredi et samedi : non")


class WeekIn(In):
    hours: list[WeekdayIn] = Field(description="Jours absents de la liste : fermés")

    @field_validator("hours")
    @classmethod
    def once(cls, v: list[WeekdayIn]) -> list[WeekdayIn]:
        if len({h.weekday for h in v}) != len(v):
            raise ValueError("Un jour ne peut être donné qu'une fois")
        return v


class OpeningIn(In):
    day: date
    opens: time
    closes: time

    @model_validator(mode="after")
    def real_hours(self):
        HoursIn(opens=self.opens, closes=self.closes)
        return self


class ClosingIn(In):
    day: date
    force: bool = Field(False, description="Ferme même si des patients ont pris une heure")


class WeekdayOut(BaseModel):
    weekday: int
    opens: time
    closes: time
    pause_at: time | None
    pause_minutes: int | None


class WeekRequest(BaseModel):
    """Demande d'ouverture d'un vendredi ou d'un samedi."""

    id: int
    status: LinkStatus
    opens: time
    closes: time
    asked_by: str


class WeekDayOut(BaseModel):
    day: date
    status: DayStatus
    day_id: int | None
    opened: bool = Field(description="Journée déjà ouverte par la secrétaire")
    starts_at: datetime | None
    ends_at: datetime | None
    booked: int = Field(description="Patients attendus ce jour-là")
    free: int = Field(description="Consultations encore possibles")
    closed_by_hand: bool = Field(description="Fermeture exceptionnelle, qui peut être annulée")
    request: WeekRequest | None


class WeekOut(BaseModel):
    doctor: StaffMember
    hours: list[WeekdayOut]
    days: list[WeekDayOut]


class TransitionIn(In):
    to: Literal[TicketState.EN_CONSULTATION, TicketState.TERMINE, TicketState.ABSENT]
    excused: bool = Field(
        False, description="Absence justifiée : elle ne compte pas dans le risque"
    )


class ArrivalIn(In):
    arrived: bool


class CheckInIn(In):
    code: Annotated[str, Field(min_length=1, max_length=64)]
    ticket_id: int | None = Field(
        None, description="Patient attendu : le code d'une autre personne est refusé"
    )


class IdentityIn(In):
    birth_date: date | None = Field(
        None, description="Lue sur la pièce d'identité, obligatoire si le patient a un compte"
    )


class UrgencyIn(In):
    decision: UrgencyDecision


class AnswerIn(In):
    accept: bool


class DurationIn(In):
    duration_minutes: Minutes


class EventOut(Out):
    from_state: TicketState | None
    to_state: TicketState
    at: datetime
    actor_name: str | None


class TicketDetailOut(BaseModel):
    ticket: StaffTicketOut
    events: list[EventOut]
    commune: CommuneOut | None
    age: int | None
    photo_at: datetime | None
    files: list[FileOut]
    honoured_visits: int
    missed_visits: int


class PatientOut(BaseModel):
    id: int
    full_name: str
    phone: str | None
    commune: CommuneOut | None
    honoured_visits: int
    missed_visits: int
    last_visit_at: datetime | None
    photo_at: datetime | None


class VisitOut(BaseModel):
    ticket_id: int
    doctor_name: str
    motif: Motif
    urgency: UrgencyStatus
    state: TicketState
    absence_reason: AbsenceReason | None
    absence_excused: bool
    description: str | None
    symptoms: list[SymptomOut]
    severity: SeverityLevel | None
    created_at: datetime
    wait_minutes: int | None
    consultation_minutes: int | None
    file_count: int


class PatientRecordOut(BaseModel):
    """Tout ce que ce cabinet sait d'un patient. Rien ne vient d'un autre médecin."""

    id: int
    full_name: str
    phone: str | None
    photo_at: datetime | None
    commune: CommuneOut | None
    age: int | None
    first_visit_at: datetime | None
    last_visit_at: datetime | None
    honoured_visits: int
    missed_visits: int
    excused_visits: int = Field(description="Annulées, justifiées, ou journée clôturée")
    average_consultation_minutes: int | None
    visits: list[VisitOut]


class DirectoryDoctor(BaseModel):
    id: int
    full_name: str
    phone: str | None
    photo_at: datetime | None
    specialty: SpecialtyOut | None
    practice: PracticeOut
    verified: bool
    link: LinkStatus | None


class LinkPerson(BaseModel):
    id: int
    full_name: str
    phone: str | None
    photo_at: datetime | None
    specialty: SpecialtyOut | None
    practice: PracticeOut | None


class LinkOut(BaseModel):
    id: int
    status: LinkStatus
    person: LinkPerson
    created_at: datetime


class LinkIn(In):
    doctor_id: int


class MessageIn(In):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    doctor_id: int | None = Field(None, description="Obligatoire pour une secrétaire")


class HourPoint(BaseModel):
    at: datetime
    waiting: int


class StatsOut(BaseModel):
    """Calculé depuis les tickets réels. null : pas encore de donnée."""

    total: int
    served: int
    waiting: int
    absent: int
    cancelled: int
    average_wait_minutes: int | None = Field(
        description="De l'arrivée au cabinet à la consultation"
    )
    average_consultation_minutes: int | None
    planned_consultation_minutes: int | None
    queue_evolution: list[HourPoint]


class HistoryDay(BaseModel):
    day: date
    served: int
    absent: int
    cancelled: int
    average_wait_minutes: int | None


class BusyHour(BaseModel):
    weekday: int = Field(description="0 : lundi")
    hour: int
    average: float = Field(description="Arrivées en moyenne, ce jour-là à cette heure-là")


class MotifStats(BaseModel):
    motif: Motif
    served: int
    planned_minutes: int | None
    real_minutes: int | None


class PeriodTotals(BaseModel):
    days: int
    served: int
    absent: int
    cancelled: int
    average_wait_minutes: int | None
    absence_rate: float | None


class PracticeStatsOut(BaseModel):
    """Bilan d'une période, comparé à la période de même durée juste avant."""

    since: date
    now: PeriodTotals
    before: PeriodTotals
    days: list[HistoryDay]
    busy_hours: list[BusyHour]
    motifs: list[MotifStats]
    new_patients: int
    returning_patients: int
    exchanges_accepted: int
    exchanges_asked: int
