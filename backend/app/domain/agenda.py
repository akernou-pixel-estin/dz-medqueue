"""Trouver une heure libre dans une journée. Fonctions pures, sans base ni réseau.

- Un patient en ligne choisit parmi les heures proposées.
- Une personne déjà au cabinet prend le premier trou assez grand, sinon elle passe après le dernier.
- Deux créneaux par jour sont gardés pour les gravités fortes, puis rendus à tous 2 h avant.
"""

from collections.abc import Iterable
from datetime import datetime, timedelta

WEEKEND = (4, 5)  # vendredi, samedi
WINDOW = 7  # jours après aujourd'hui
KEPT = 2
RELEASE = timedelta(hours=2)
STEP = 5  # minutes
Interval = tuple[datetime, datetime]


def round_up(moment: datetime) -> datetime:
    """Aux 5 minutes suivantes : on ne propose pas 9 h 03."""
    floor = moment.replace(second=0, microsecond=0)
    floor -= timedelta(minutes=floor.minute % STEP)
    return floor if floor == moment else floor + timedelta(minutes=STEP)


def free_windows(busy: Iterable[Interval], start: datetime, end: datetime) -> list[Interval]:
    windows, cursor = [], start
    for begin, stop in sorted(busy):
        if begin >= end:
            break
        if begin > cursor:
            windows.append((cursor, begin))
        cursor = max(cursor, stop)
    if cursor < end:
        windows.append((cursor, end))
    return windows


def offers(windows: Iterable[Interval], minutes: int, earliest: datetime) -> list[datetime]:
    """Heures à proposer, serrées depuis le début de chaque trou pour ne pas perdre de temps."""
    length = timedelta(minutes=minutes)
    found = []
    for begin, stop in windows:
        moment = round_up(begin)
        while moment + length <= stop:
            if moment >= earliest:
                found.append(moment)
            moment += length
    return found


def first_gap(windows: Iterable[Interval], minutes: int) -> datetime | None:
    length = timedelta(minutes=minutes)
    return next((begin for begin, stop in windows if begin + length <= stop), None)


def fits(windows: Iterable[Interval], moment: datetime, minutes: int) -> bool:
    end = moment + timedelta(minutes=minutes)
    return any(begin <= moment and end <= stop for begin, stop in windows)


def kept_slots(
    starts: datetime, ends: datetime, minutes: int, pause: Interval | None, now: datetime
) -> list[Interval]:
    """Créneaux gardés pour les cas graves : au tiers et aux deux tiers de la journée."""
    length = timedelta(minutes=minutes)
    places = int((ends - starts) / length)
    if places < 3 * KEPT:  # journée trop courte pour garder quoi que ce soit
        return []
    result = []
    for n in range(1, KEPT + 1):
        begin = starts + length * (places * n // (KEPT + 1))
        if pause and begin < pause[1] and begin + length > pause[0]:
            begin = pause[1]
        if begin - now > RELEASE:
            result.append((begin, begin + length))
    return result
