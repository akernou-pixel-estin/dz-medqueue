"""Bilans du cabinet, calculés depuis les tickets réels."""

from collections import Counter
from collections.abc import Iterable
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from app.domain.enums import AbsenceReason, Motif, TicketState
from app.models import ConsultationDay, Ticket
from app.repositories import queries
from app.schemas import (
    BusyHour,
    HistoryDay,
    HourPoint,
    MotifStats,
    PeriodTotals,
    PracticeStatsOut,
    StatsOut,
)
from app.services.state import ALGIERS, QueueState


def _average(minutes: Iterable[float]) -> int | None:
    values = list(minutes)
    return round(sum(values) / len(values)) if values else None


def _minutes(start: datetime, end: datetime) -> float:
    return (end - start).total_seconds() / 60


def _waits(tickets: list[Ticket]) -> list[float]:
    return [_minutes(t.arrived_at, t.started_at) for t in tickets if t.arrived_at and t.started_at]


def _missed(t: Ticket) -> bool:
    return t.absence_reason is AbsenceReason.NON_PRESENTE


def day_stats(state: QueueState) -> StatsOut:
    tickets = state.tickets
    served = [t for t in tickets if t.state is TicketState.TERMINE]
    return StatsOut(
        total=len(tickets),
        served=len(served),
        waiting=sum(t.state is TicketState.EN_ATTENTE for t in tickets),
        absent=sum(_missed(t) for t in tickets),
        cancelled=sum(t.state is TicketState.ABSENT and not _missed(t) for t in tickets),
        average_wait_minutes=_average(_waits(tickets)),
        average_consultation_minutes=_average(
            _minutes(t.started_at, t.finished_at) for t in served if t.started_at
        ),
        planned_consultation_minutes=_average(t.duration_minutes for t in served),
        queue_evolution=_evolution(state),
    )


def _evolution(state: QueueState, step: timedelta = timedelta(minutes=15)) -> list[HourPoint]:
    """Nombre de patients en attente, tous les quarts d'heure depuis le premier ticket."""
    if not state.tickets:
        return []
    first = min(t.created_at for t in state.tickets)
    # Un ticket pris trois jours avant n'attend pas encore : on commence le matin même.
    opening = state.day.starts_at - timedelta(hours=1)
    start = max(first, opening).replace(second=0, microsecond=0)
    moment = start - timedelta(minutes=start.minute % 15) + step
    end = state.day.closed_at or state.now
    points = []
    while moment < end and len(points) < 96:
        points.append(HourPoint(at=moment, waiting=_waiting_at(state.tickets, moment)))
        moment += step
    points.append(HourPoint(at=end, waiting=_waiting_at(state.tickets, end)))
    return points


def _waiting_at(tickets: list[Ticket], moment: datetime) -> int:
    def left(t: Ticket) -> datetime | None:
        return t.called_at or t.finished_at

    return sum(t.created_at <= moment and not (left(t) and left(t) <= moment) for t in tickets)


def _totals(days: int, tickets: list[Ticket]) -> PeriodTotals:
    served = sum(t.state is TicketState.TERMINE for t in tickets)
    absent = sum(_missed(t) for t in tickets)
    return PeriodTotals(
        days=days,
        served=served,
        absent=absent,
        cancelled=sum(t.absence_reason is AbsenceReason.ANNULE_PAR_PATIENT for t in tickets),
        average_wait_minutes=_average(_waits(tickets)),
        absence_rate=round(absent / (served + absent), 3) if served + absent else None,
    )


def _history_day(day: date, tickets: list[Ticket]) -> HistoryDay:
    totals = _totals(1, tickets)
    return HistoryDay(
        day=day,
        served=totals.served,
        absent=totals.absent,
        cancelled=totals.cancelled,
        average_wait_minutes=totals.average_wait_minutes,
    )


def _busy_hours(days: list[ConsultationDay], tickets: list[Ticket]) -> list[BusyHour]:
    """Moyenne par jour travaillé : un lundi de plus dans la période ne fausse rien."""
    worked = Counter(day.weekday() for day in {d.day for d in days})
    seen = Counter()
    for t in tickets:
        if t.arrived_at:
            local = t.arrived_at.astimezone(ALGIERS)
            seen[(local.weekday(), local.hour)] += 1
    return [
        BusyHour(weekday=w, hour=h, average=round(n / worked[w], 1))
        for (w, h), n in sorted(seen.items())
        if worked[w]
    ]


def _by_motif(tickets: list[Ticket]) -> list[MotifStats]:
    result = []
    for motif in Motif:
        served = [
            t
            for t in tickets
            if t.motif is motif and t.state is TicketState.TERMINE and t.started_at
        ]
        result.append(
            MotifStats(
                motif=motif,
                served=len(served),
                planned_minutes=_average(t.duration_minutes for t in served),
                real_minutes=_average(_minutes(t.started_at, t.finished_at) for t in served),
            )
        )
    return result


def practice_stats(
    db: Session, doctor_ids: Iterable[int], length: int, now: datetime
) -> PracticeStatsOut:
    """Bilan des `length` derniers jours, aujourd'hui compris, et de la période d'avant."""
    doctor_ids = list(doctor_ids)
    since = now.astimezone(ALGIERS).date() - timedelta(days=length - 1)
    days = queries.days_since(db, doctor_ids, since - timedelta(days=length))
    day_of = {d.id: d.day for d in days}
    tickets = queries.tickets_of_days(db, day_of)
    current = [t for t in tickets if day_of[t.day_id] >= since]
    recent_days = [d for d in days if d.day >= since]
    older_days = [d for d in days if d.day < since]

    per_date: dict = {d.day: [] for d in recent_days}
    for t in current:
        per_date[day_of[t.day_id]].append(t)

    people = {t.patient_id for t in current if t.patient_id and t.state is TicketState.TERMINE}
    known = queries.known_before(
        db, doctor_ids, people, min((d.day for d in recent_days), default=since)
    )
    asked, accepted = queries.exchange_counts(db, [d.id for d in recent_days])
    return PracticeStatsOut(
        since=since,
        now=_totals(len({d.day for d in recent_days}), current),
        before=_totals(
            len({d.day for d in older_days}), [t for t in tickets if day_of[t.day_id] < since]
        ),
        days=[_history_day(k, found) for k, found in sorted(per_date.items())],
        busy_hours=_busy_hours(recent_days, current),
        motifs=_by_motif(current),
        new_patients=len(people - known),
        returning_patients=len(people & known),
        exchanges_accepted=accepted,
        exchanges_asked=asked,
    )
