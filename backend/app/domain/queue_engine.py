"""Moteur de file : ordre de passage et heures estimées.

Fonctions pures : aucune base, aucun réseau, et l'heure courante est un paramètre.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

from app.domain.enums import TicketState as S
from app.domain.state_machine import ACTIVE


@dataclass(frozen=True)
class QueueItem:
    id: int
    number: int
    state: S
    duration_minutes: int
    priority: bool = False  # danger immédiat : passe sans attendre l'accord des autres
    present: bool = False
    verified: bool = False  # QR code ou pièce d'identité contrôlés à l'accueil
    planned_at: datetime | None = None  # heure choisie, ou trou donné à l'accueil
    rank: int | None = None  # départage à heure égale, par exemple après un échange accepté
    called_at: datetime | None = None
    started_at: datetime | None = None


@dataclass(frozen=True)
class Pause:
    """Pause du médecin : il finit d'abord avec le patient en cours."""

    at: datetime
    minutes: int

    def after(self, cursor: datetime, now: datetime) -> datetime | None:
        """Heure de reprise si la pause commence à `cursor`. None : pas encore, ou déjà passée."""
        end = self.at + timedelta(minutes=self.minutes)
        if now >= end or cursor < self.at:
            return None
        if now >= self.at:
            return max(cursor, end)
        return cursor + timedelta(minutes=self.minutes)

    def before(self, start: datetime, now: datetime) -> datetime:
        """Le médecin a un trou avant `start` : il y prend sa pause, même si elle déborde un peu."""
        end = self.at + timedelta(minutes=self.minutes)
        return start if now >= end or start < self.at else max(start, end)


@dataclass(frozen=True)
class Slot:
    estimated_at: datetime
    people_ahead: int


def waiting_order(items: Iterable[QueueItem]) -> list[QueueItem]:
    """Danger immédiat d'abord, puis l'heure choisie, sauf place cédée par un patient."""

    def key(i: QueueItem):
        planned = i.planned_at.timestamp() if i.planned_at else 0
        return not i.priority, planned, i.number if i.rank is None else i.rank, i.number

    return sorted((i for i in items if i.state is S.EN_ATTENTE), key=key)


def next_to_call(items: Iterable[QueueItem]) -> QueueItem | None:
    """Premier patient présent, ticket vérifié. Les autres gardent leur place, sans bloquer."""
    return next((i for i in waiting_order(items) if i.present and i.verified), None)


def overtaken_by(items: Iterable[QueueItem], called: QueueItem) -> list[QueueItem]:
    """Patients qui étaient devant celui qu'on appelle, mais qui ne sont pas encore là."""
    order = waiting_order(items)
    return order[: order.index(called)]


def doctor_free_at(items: Iterable[QueueItem], now: datetime, starts_at: datetime) -> datetime:
    """Moment où le médecin aura fini avec le patient actuel."""
    items = list(items)
    current = next((i for i in items if i.state in ACTIVE), None)
    if current is None:
        # Si le médecin a déjà commencé, même en avance, l'heure de début ne compte plus.
        return now if any(i.started_at for i in items) else max(now, starts_at)
    began = current.started_at or now
    return max(now, began + timedelta(minutes=current.duration_minutes))


def _line_up(
    items: list[QueueItem],
    now: datetime,
    starts_at: datetime,
    resume_at: datetime | None,
    pause: Pause | None,
) -> tuple[list[tuple[QueueItem, datetime]], datetime]:
    """Heure de chaque patient en attente, puis heure où le médecin aura tout fini."""
    cursor = doctor_free_at(items, now, starts_at)
    if resume_at is not None:
        cursor = max(cursor, resume_at)
    planned = []
    for item in waiting_order(items):
        if pause and (back := pause.after(cursor, now)):
            cursor, pause = back, None
        if item.planned_at and item.planned_at > cursor and not item.present:
            # Encore chez lui : on ne lui demande jamais de venir avant l'heure qu'il a choisie.
            cursor = item.planned_at
            if pause and cursor >= pause.at:
                cursor, pause = pause.before(cursor, now), None
        planned.append((item, cursor))
        cursor += timedelta(minutes=item.duration_minutes)
    if pause and (back := pause.after(cursor, now)):
        cursor = back
    return planned, cursor


def compute_schedule(
    items: Iterable[QueueItem],
    now: datetime,
    starts_at: datetime,
    resume_at: datetime | None = None,
    pause: Pause | None = None,
) -> dict[int, Slot]:
    """Recalcul en cascade : chaque patient commence quand le précédent finit, et pas avant
    l'heure qu'il a choisie, sauf s'il est déjà au cabinet.

    `resume_at` est l'heure de reprise annoncée quand le médecin est en retard.
    Les tickets terminés ou absents n'ont plus de créneau.
    """
    items = list(items)
    slots: dict[int, Slot] = {}
    current = next((i for i in items if i.state in ACTIVE), None)
    if current is not None:
        slots[current.id] = Slot(current.started_at or current.called_at or now, 0)
    already = 1 if current else 0
    planned, _ = _line_up(items, now, starts_at, resume_at, pause)
    for rank, (item, at) in enumerate(planned):
        slots[item.id] = Slot(at, rank + already)
    return slots


def end_of_queue(
    items: Iterable[QueueItem],
    now: datetime,
    starts_at: datetime,
    resume_at: datetime | None = None,
    pause: Pause | None = None,
) -> datetime:
    """Heure où le médecin aura reçu tout le monde."""
    return _line_up(list(items), now, starts_at, resume_at, pause)[1]
