"""Prépare les réponses : ce que voit le patient, et ce que voit le cabinet."""

from dataclasses import asdict, replace
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from app.config import get_settings
from app.domain import agenda as agenda_rules
from app.domain import conditions as rules
from app.domain import symptoms
from app.domain.enums import (
    AbsenceReason,
    ExceptionKind,
    ExchangeKind,
    ExchangeStatus,
    Motif,
    TicketState,
    UrgencyStatus,
    Weather,
)
from app.domain.risk import RiskInput, RiskWeights, assess
from app.domain.state_machine import FINAL
from app.domain.travel import (
    ARRIVAL_MARGIN,
    LIVE_FOR,
    approximate_route,
    live_minutes,
    recommended_departure,
    straight_km,
)
from app.models import Commune, ConsultationDay, Exchange, StaffProfile, Ticket, User
from app.repositories import queries
from app.schemas import (
    AgendaDay,
    AgendaOut,
    DayConditions,
    DayOut,
    DoctorOut,
    EventOut,
    ExchangeOut,
    MotifOffer,
    PatientTicketOut,
    PositionOut,
    QueueOut,
    ReasonIn,
    RequestOut,
    RiskOut,
    SeverityOut,
    StaffMember,
    StaffTicketOut,
    TicketDetailOut,
    TravelOut,
    WeatherOut,
    WeekDayOut,
    WeekdayOut,
    WeekOut,
    WeekRequest,
)
from app.services import agenda, external
from app.services.accounts import practice_out
from app.services.places import can_record, is_live, people_to_ask
from app.services.queue import duration_of, is_severe
from app.services.state import ALGIERS, QueueState, age_of, load, rate, severity_of

HISTORY = timedelta(days=365)


def staff_member(doctor: StaffProfile) -> StaffMember:
    return StaffMember(
        id=doctor.user_id, full_name=doctor.user.full_name, specialty=doctor.specialty
    )


def conditions_of(saved: dict | None) -> rules.Conditions:
    """Les conditions enregistrées. Une journée ancienne n'en a pas : tout est normal."""
    return rules.Conditions(**DayConditions.model_validate(saved or {}).model_dump())


def weather_out(db: Session, commune: Commune, now: datetime) -> WeatherOut | None:
    w = external.weather_at(db, commune, now)
    if w is None:
        return None
    return WeatherOut(
        weather=rules.weather_from_code(w.code, w.wind_kmh, w.temperature),
        temperature=w.temperature,
        rain_mm=w.rain_mm,
    )


def real_conditions(day: ConsultationDay, weather: WeatherOut | None) -> rules.Conditions:
    """Le choix du matin, sauf si la météo mesurée est devenue vraiment mauvaise."""
    chosen = conditions_of(day.conditions)
    if weather is None or chosen.weather in rules.WET:
        return chosen
    if weather.rain_mm >= RiskWeights().heavy_rain_mm:
        return replace(chosen, weather=Weather.PLUIE)
    if weather.temperature >= rules.HEATWAVE:
        return replace(chosen, weather=Weather.CANICULE)
    return chosen


def day_out(day: ConsultationDay) -> DayOut:
    chosen = conditions_of(day.conditions)
    travel, duration = rules.effects(chosen)
    return DayOut(
        id=day.id,
        doctor=staff_member(day.doctor),
        day=day.day,
        starts_at=day.starts_at,
        opened_at=day.opened_at,
        closed_at=day.closed_at,
        control_minutes=day.control_minutes,
        consultation_minutes=day.consultation_minutes,
        emergency_minutes=day.emergency_minutes,
        max_tickets=day.max_tickets,
        resume_at=day.resume_at,
        ends_at=day.ends_at,
        pause_at=day.pause_at,
        pause_minutes=day.pause_minutes,
        seats=day.seats,
        note=day.note,
        conditions=DayConditions.model_validate(chosen),
        travel_effects=travel,
        duration_effects=duration,
        signal=day.signal,
        signal_at=day.signal_at,
    )


# --- Cabinet


def _distances(db: Session, tickets: list[Ticket], practice: Commune) -> dict[int, float]:
    """Distance de chaque commune au cabinet, depuis le cache ou à vol d'oiseau. Aucun appel."""
    communes = {
        t.patient.patient.commune
        for t in tickets
        if t.patient and t.patient.patient and t.patient.patient.commune
    }
    known = queries.known_distances(db, practice.id, [c.id for c in communes])
    result = {}
    for c in communes:
        straight = straight_km(c.latitude, c.longitude, practice.latitude, practice.longitude)
        result[c.id] = (
            3.0 if c.id == practice.id else known.get(c.id, approximate_route(straight)[0])
        )
    return result


def _position(t: Ticket, today: rules.Conditions, now: datetime) -> PositionOut | None:
    """Position partagée par le patient, tant qu'elle est récente et qu'il n'est pas arrivé."""
    if t.gps_at is None or t.arrived_at or now - t.gps_at > LIVE_FOR:
        return None
    factor = rules.travel_factor(today, t.has_vehicle)
    return PositionOut(km=t.gps_km, minutes=live_minutes(t.gps_km, factor), at=t.gps_at)


def _behind_minutes(state: QueueState, t: Ticket, live: PositionOut | None) -> int:
    """Minutes qui manquent pour arriver avant son tour, trajet en cours compris."""
    slot = state.slots.get(t.id)
    if live is None or slot is None:
        return 0
    arrives = live.at + timedelta(minutes=live.minutes)
    return max(0, round((arrives - max(slot.estimated_at, state.now)).total_seconds() / 60))


def _late_minutes(state: QueueState, t: Ticket, km: float | None, today: rules.Conditions) -> int:
    """Minutes passées depuis l'heure où ce patient aurait dû partir. 0 : il a encore le temps."""
    slot = state.slots.get(t.id)
    if km is None or slot is None or t.arrived_at or t.on_the_way_at:
        return 0
    travel = max(10, round(km / 40 * 60))
    leave = recommended_departure(
        slot.estimated_at, travel, rules.travel_factor(today, t.has_vehicle)
    )
    return max(0, round((state.now - leave).total_seconds() / 60))


def _risks(db: Session, state: QueueState, weather: WeatherOut | None) -> dict[int, RiskOut]:
    if not get_settings().risk_enabled:
        return {}
    concerned = [t for t in state.tickets if t.state not in FINAL and t.patient_id]
    if not concerned:
        return {}
    practice = state.day.doctor.practice
    history = queries.attendance(
        db, practice.id, {t.patient_id for t in concerned}, state.now - HISTORY
    )
    distances = _distances(db, concerned, practice.commune)
    today = real_conditions(state.day, weather)
    honoured_here, missed_here = queries.practice_attendance(db, practice.id, state.now - HISTORY)
    date_here = state.now.astimezone(ALGIERS).date()
    risks = {}
    for t in concerned:
        honoured, missed = history.get(t.patient_id, (0, 0))
        profile = t.patient.patient
        km = distances.get(profile.commune_id) if profile else None
        slot = state.slots.get(t.id)
        live = _position(t, today, state.now)
        shift = (slot.estimated_at - t.initial_estimate_at).total_seconds() / 60 if slot else 0
        result = assess(
            RiskInput(
                practice_missed=missed_here,
                practice_visits=honoured_here + missed_here,
                missed=missed,
                honoured=honoured,
                age=age_of(t.patient, date_here),
                has_vehicle=t.has_vehicle,
                distance_km=km,
                weather=today.weather,
                temperature=weather.temperature if weather else None,
                rain_mm=weather.rain_mm if weather else None,
                transport=today.transport,
                roads=today.roads,
                period=today.period,
                motif=t.motif,
                shift_minutes=round(shift),
                late_minutes=_late_minutes(state, t, live.km if live else km, today),
                on_the_way=t.on_the_way_at is not None,
                live_km=live.km if live else None,
                behind_minutes=_behind_minutes(state, t, live),
                arrived=t.arrived_at is not None,
            )
        )
        risks[t.id] = RiskOut.model_validate(result)
    return risks


def _staff_ticket(
    state: QueueState,
    t: Ticket,
    risk: RiskOut | None,
    offers: list[Exchange],
    today: rules.Conditions,
) -> StaffTicketOut:
    slot = state.slots.get(t.id)
    severity = severity_of(t)
    return StaffTicketOut(
        id=t.id,
        day_id=t.day_id,
        number=t.number,
        patient_id=t.patient_id,
        patient_name=t.patient_name,
        patient_phone=t.patient_phone,
        motif=t.motif,
        urgency=t.urgency,
        description=t.description,
        symptoms=symptoms.chosen(t.symptoms),
        intensity=t.intensity,
        has_vehicle=t.has_vehicle,
        severity=SeverityOut.model_validate(severity) if severity else None,
        exchange=_role(state, t, offers),
        priority=t.priority,
        requests=_requests(state, t, offers),
        photo_at=t.patient.photo_at if t.patient else None,
        state=t.state,
        absence_reason=t.absence_reason,
        absence_excused=t.absence_excused,
        duration_minutes=t.duration_minutes,
        created_at=t.created_at,
        planned_at=t.planned_at,
        on_the_way_at=t.on_the_way_at,
        arrived_at=t.arrived_at,
        verified_at=t.verified_at,
        verified_by=t.verified_by,
        called_at=t.called_at,
        started_at=t.started_at,
        finished_at=t.finished_at,
        people_ahead=slot.people_ahead if slot else None,
        estimated_at=slot.estimated_at if slot else None,
        initial_estimate_at=t.initial_estimate_at,
        previous_ticket_id=t.previous_ticket_id,
        position=_position(t, today, state.now),
        risk=risk,
    )


def _role(state: QueueState, t: Ticket, offers: list[Exchange]) -> str | None:
    """Place de ce ticket dans un échange entre voisins qui attend une réponse."""
    for o in offers:
        mine = o.kind is ExchangeKind.ECHANGE and t.id in (o.giver_id, o.receiver_id)
        if mine and is_live(o, state):
            return "CEDER" if t.id == o.giver_id else "AVANCER"
    return None


def _requests(state: QueueState, t: Ticket, offers: list[Exchange]) -> list[RequestOut]:
    """Pour une urgence encore en attente : qui a dit oui, qui a dit non, qui n'a pas répondu."""
    if t.state is not TicketState.EN_ATTENTE or t.priority:
        return []
    result = []
    for o in offers:
        mine = o.kind is ExchangeKind.URGENCE and o.receiver_id == t.id
        if not mine or o.status is ExchangeStatus.ANNULE:
            continue
        giver = state.get(o.giver_id)
        if giver.state is not TicketState.EN_ATTENTE:
            continue
        silent = o.status is ExchangeStatus.PROPOSE and not is_live(o, state)
        result.append(
            RequestOut(
                id=o.id,
                ticket_id=giver.id,
                number=giver.number,
                patient_name=giver.patient_name,
                status=ExchangeStatus.SANS_REPONSE if silent else o.status,
                can_record=can_record(o, giver),
                expires_at=o.expires_at,
            )
        )
    return result


def queue_out(db: Session, state: QueueState) -> QueueOut:
    day = day_out(state.day)
    weather = None
    if state.day.closed_at is None and state.day.opened_at is not None:
        weather = weather_out(db, state.day.doctor.practice.commune, state.now)
    risks = _risks(db, state, weather)
    offers = queries.exchanges_of_day(db, state.day.id)
    today = real_conditions(state.day, weather)
    return QueueOut(
        day=day,
        tickets=[_staff_ticket(state, t, risks.get(t.id), offers, today) for t in state.ordered()],
        next_ticket_id=state.next_id,
        expected_end_at=state.end_at,
        weather=weather,
        server_time=state.now,
    )


def ticket_detail(db: Session, ticket: Ticket, now: datetime) -> TicketDetailOut:
    state = load(db, ticket.day_id, now)
    practice = state.day.doctor.practice
    weather = weather_out(db, practice.commune, now)
    profile = ticket.patient.patient if ticket.patient else None
    honoured = missed = 0
    if ticket.patient_id:
        history = queries.attendance(db, practice.id, [ticket.patient_id], now - HISTORY)
        honoured, missed = history.get(ticket.patient_id, (0, 0))
    return TicketDetailOut(
        ticket=_staff_ticket(
            state,
            state.get(ticket.id),
            _risks(db, state, weather).get(ticket.id),
            queries.exchanges_of_day(db, state.day.id),
            real_conditions(state.day, weather),
        ),
        events=[
            EventOut(from_state=e.from_state, to_state=e.to_state, at=e.at, actor_name=name)
            for e, name in queries.events_of_ticket(db, ticket.id)
        ],
        commune=profile.commune if profile else None,
        age=age_of(ticket.patient, now.astimezone(ALGIERS).date()),
        photo_at=ticket.patient.photo_at if ticket.patient else None,
        files=ticket.files,
        honoured_visits=honoured,
        missed_visits=missed,
    )


# --- Patient


DEFAULT_NOTICE = timedelta(minutes=30)  # commune inconnue : le temps de venir de la ville


def _notice(patient: User, doctor: StaffProfile) -> tuple[timedelta, int | None]:
    """Temps qu'il faut à ce patient pour être là. Estimé sans appel réseau."""
    home = patient.patient.commune if patient.patient else None
    if home is None:
        return DEFAULT_NOTICE, None
    there = practice_out(doctor.practice)
    km = straight_km(home.latitude, home.longitude, there.latitude, there.longitude)
    minutes = approximate_route(km)[1]
    return timedelta(minutes=minutes) + ARRIVAL_MARGIN, minutes


def free_times(
    state: QueueState | None, motif: Motif, severe: bool, earliest: datetime
) -> list[datetime]:
    if state is None:
        return []
    minutes = duration_of(state.day, motif, UrgencyStatus.AUCUNE)
    return agenda_rules.offers(state.windows(severe=severe), minutes, earliest)


def agenda_out(
    db: Session, doctor: StaffProfile, data: ReasonIn, patient: User | None, now: datetime
) -> AgendaOut:
    """Heures libres de la semaine. `patient` vide : la secrétaire réserve pour quelqu'un."""
    known = agenda.week(db, doctor, now)
    notice, travel = _notice(patient, doctor) if patient else (timedelta(0), None)
    today = now.astimezone(ALGIERS).date()
    severity = rate(doctor, patient, data.symptoms, data.intensity, data.description, today)
    severe = is_severe(severity, data.motif)
    held = queries.open_tickets(db, patient.id, today) if patient else []
    taken = {t.day.day for t in held if t.day.doctor_id == doctor.user_id}
    days = []
    for day in known.dates:
        # Le trajet part de la commune du profil : la personne est peut-être déjà tout près.
        free = free_times(known.state_on(day), data.motif, severe, now)
        status = agenda.status_of(known, day, len(free), staff=False)
        mine = day in taken
        days.append(
            AgendaDay(
                day=day,
                status=status,
                times=[] if mine else [at for at in free if at >= now + notice],
                near_times=[] if mine else [at for at in free if at < now + notice],
                taken=mine,
            )
        )
    control, consultation = agenda.durations(doctor)
    minutes = {Motif.CONTROLE: control, Motif.CONSULTATION: consultation, Motif.URGENCE: 20}
    return AgendaOut(duration_minutes=minutes[data.motif], travel_minutes=travel, days=days)


def week_out(known: agenda.Week) -> WeekOut:
    days = []
    for day in known.dates:
        state = known.state_on(day)
        free = len(free_times(state, Motif.CONSULTATION, False, known.now))
        special = known.exceptions.get(day)
        asked = special if special and special.kind is ExceptionKind.OUVERTURE else None
        days.append(
            WeekDayOut(
                day=day,
                status=agenda.status_of(known, day, free, staff=True),
                day_id=state.day.id if state else None,
                opened=state is not None and state.day.opened_at is not None,
                starts_at=state.day.starts_at if state else None,
                ends_at=state.day.ends_at if state else None,
                booked=sum(t.state not in FINAL for t in state.tickets) if state else 0,
                free=free,
                closed_by_hand=special is not None and special.kind is ExceptionKind.FERMETURE,
                request=(
                    WeekRequest(
                        id=asked.id,
                        status=asked.status,
                        opens=asked.opens,
                        closes=asked.closes,
                        asked_by=asked.asked_by.full_name,
                    )
                    if asked
                    else None
                ),
            )
        )
    return WeekOut(
        doctor=staff_member(known.doctor),
        hours=[WeekdayOut(weekday=n, **asdict(h)) for n, h in sorted(known.hours.items())],
        days=days,
    )


def doctors_out(db: Session, patient: User, now: datetime) -> list[DoctorOut]:
    doctors = queries.doctors(db)
    weeks = agenda.weeks(db, doctors, now)
    result = []
    for doctor in doctors:
        known = weeks[doctor.user_id]
        earliest = now + _notice(patient, doctor)[0]
        states = [s for d in known.dates if (s := known.state_on(d))]
        times = [t for s in states for t in free_times(s, Motif.CONSULTATION, False, now)]
        first = next((t for t in times if t >= earliest), None)
        row = known.days.get(known.dates[0])
        today = row if row is not None and row.opened_at is not None else None
        control, consultation = (
            (today.control_minutes, today.consultation_minutes)
            if today
            else agenda.durations(doctor)
        )
        result.append(
            DoctorOut(
                id=doctor.user_id,
                full_name=doctor.user.full_name,
                phone=doctor.user.phone,
                photo_at=doctor.user.photo_at,
                specialty=doctor.specialty,
                practice=practice_out(doctor.practice),
                verified=doctor.verified_at is not None,
                published=bool(states),
                open_today=today is not None,
                note=today.note if today else None,
                waiting_count=(
                    sum(t.state not in FINAL for t in known.tickets.get(today.id, []))
                    if today
                    else 0
                ),
                next_slot_at=first,
                is_full=bool(states) and not times,
                motifs=[
                    MotifOffer(motif=Motif.CONTROLE, duration_minutes=control),
                    MotifOffer(motif=Motif.CONSULTATION, duration_minutes=consultation),
                    MotifOffer(
                        motif=Motif.URGENCE,
                        duration_minutes=today.emergency_minutes if today else 20,
                    ),
                ],
            )
        )
    result.sort(key=lambda d: (d.next_slot_at is None, d.next_slot_at or now, not d.published))
    return result


def _travel(
    db: Session, ticket: Ticket, patient: User, estimate: datetime, now: datetime
) -> tuple[TravelOut | None, datetime | None, PositionOut | None]:
    """Depuis la position partagée si elle est récente, sinon depuis la commune du patient."""
    origin = patient.patient.commune if patient.patient else None
    destination = ticket.day.doctor.practice.commune
    # La météo de maintenant ne dit rien d'un passage dans trois jours.
    same_day = ticket.day.day == now.astimezone(ALGIERS).date()
    weather = weather_out(db, destination, now) if same_day else None
    today = real_conditions(ticket.day, weather)
    live = _position(ticket, today, now)
    if live:
        minutes, km, approximate = live_minutes(live.km, 1), live.km, True
    elif origin:
        # Le service de trajet ne reçoit que des communes, jamais la position du patient.
        known = external.travel_between(db, origin, destination, now)
        minutes, km, approximate = known.minutes, known.km, known.approximate
    else:
        return None, None, None
    factor = rules.travel_factor(today, ticket.has_vehicle)
    reasons = [e.code for e in rules.effects(today)[0]]
    if ticket.has_vehicle:  # une grève des transports ne ralentit pas une voiture
        reasons = [r for r in reasons if r != str(today.transport)]
    out = TravelOut(
        minutes=minutes,
        extra_minutes=round(minutes * (factor - 1)),
        reasons=reasons,
        km=km,
        approximate=approximate,
    )
    return out, recommended_departure(estimate, minutes, factor), live


def _exchange(db: Session, state: QueueState, t: Ticket) -> ExchangeOut | None:
    """La question à laquelle ce patient doit répondre, sinon l'avance qu'il peut espérer."""
    offers = queries.exchanges_of_day(db, state.day.id)
    live = [o for o in offers if is_live(o, state)]
    offer = next((o for o in live if o.giver_id == t.id), None)
    if offer is not None:
        extra = timedelta(minutes=state.get(offer.receiver_id).duration_minutes)
        return ExchangeOut(
            id=offer.id,
            kind=offer.kind,
            role="CEDER",
            new_estimate_at=state.slots[t.id].estimated_at + extra,
            expires_at=offer.expires_at,
            accepted=0,
            asked=0,
        )
    offer = next((o for o in live if o.receiver_id == t.id), None)
    if offer is None:
        return None
    first, answers = state.get(offer.giver_id), []
    if offer.kind is ExchangeKind.URGENCE:
        answers = _requests(state, t, offers)
        first = next(iter(people_to_ask(state, t)), first)
    return ExchangeOut(
        id=offer.id,
        kind=offer.kind,
        role="AVANCER",
        new_estimate_at=state.slots[first.id].estimated_at,
        expires_at=offer.expires_at,
        accepted=sum(a.status is ExchangeStatus.ACCEPTE for a in answers),
        asked=len(answers),
    )


def _behind(state: QueueState, t: Ticket) -> int:
    order = [w.id for w in state.waiting()]
    return len(order) - order.index(t.id) - 1


def _reopened(db: Session, ticket: Ticket, now: datetime) -> bool:
    """Le ticket est mort avec la journée, mais le cabinet reçoit de nouveau ce jour-là."""
    if ticket.absence_reason is not AbsenceReason.JOURNEE_CLOTUREE:
        return False
    known = agenda.week(db, ticket.day.doctor, now)
    if ticket.day.day not in known.dates:
        return False
    return bool(free_times(known.state_on(ticket.day.day), ticket.motif, False, now))


def patient_ticket(db: Session, ticket: Ticket, patient: User, now: datetime) -> PatientTicketOut:
    state = load(db, ticket.day_id, now) if ticket.state not in FINAL else None
    slot = state.slots.get(ticket.id) if state else None
    waiting = slot is not None and ticket.state is TicketState.EN_ATTENTE
    exchange = _exchange(db, state, ticket) if waiting else None
    travel = leave_at = position = None
    if waiting and ticket.arrived_at is None:
        # Peut-être avancé : on conseille de partir pour l'heure la plus proche.
        sooner = exchange is not None and exchange.role == "AVANCER"
        target = exchange.new_estimate_at if sooner else slot.estimated_at
        travel, leave_at, position = _travel(db, ticket, patient, target, now)
    doctor = ticket.day.doctor
    return PatientTicketOut(
        id=ticket.id,
        number=ticket.number,
        code=ticket.code,
        state=ticket.state,
        motif=ticket.motif,
        urgency=ticket.urgency,
        absence_reason=ticket.absence_reason,
        reopened=_reopened(db, ticket, now),
        day_id=ticket.day_id,
        day=ticket.day.day,
        day_open=ticket.day.opened_at is not None,
        planned_at=ticket.planned_at,
        doctor_id=doctor.user_id,
        doctor_name=doctor.user.full_name,
        doctor_phone=doctor.user.phone,
        practice=practice_out(doctor.practice),
        created_at=ticket.created_at,
        called_at=ticket.called_at,
        started_at=ticket.started_at,
        finished_at=ticket.finished_at,
        on_the_way_at=ticket.on_the_way_at,
        arrived_at=ticket.arrived_at,
        verified_at=ticket.verified_at,
        people_ahead=slot.people_ahead if slot else None,
        people_behind=_behind(state, ticket) if waiting else None,
        current_number=state.current.number if state and state.current else None,
        estimated_at=slot.estimated_at if slot else None,
        initial_estimate_at=ticket.initial_estimate_at,
        doctor_resumes_at=state.day.resume_at if state else None,
        day_note=ticket.day.note if state else None,
        leave_at=leave_at,
        travel=travel,
        position=position,
        description=ticket.description,
        symptoms=symptoms.chosen(ticket.symptoms),
        files=ticket.files,
        exchange=exchange,
        server_time=now,
    )
