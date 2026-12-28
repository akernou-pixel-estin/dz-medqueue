"""IA interne n° 2 : propose de petites améliorations de l'ordre, jamais imposées.

L'ordre d'arrivée reste la règle. Le programme cherche deux voisins dont l'échange réduit
l'attente pondérée par la gravité : c'est la règle de Smith, connue en ordonnancement.
Le patient de devant décide. Sans réponse, rien ne bouge.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import timedelta

MIN_GAP = 20  # écart de gravité, sur 100, en dessous duquel on ne dérange personne
ANSWER_TIME = timedelta(minutes=15)
NOTICE = timedelta(minutes=20)  # il faut le temps de répondre, puis de s'organiser
SPARE = timedelta(minutes=10)  # au-delà, un trou les sépare : céder coûterait trop cher
MAX_STEPS = 2  # places gagnées au plus par un même patient


@dataclass(frozen=True)
class Candidate:
    id: int
    severity: int | None  # None : texte absent ou non compris, donc jamais comparé
    duration_minutes: int
    starts_in: timedelta
    can_give: bool  # a un compte, n'a pas déjà été sollicité
    can_advance: bool
    ready_in: timedelta | None  # temps pour être au cabinet ; None : inconnu


def gain(front: Candidate, back: Candidate) -> float:
    """Baisse de l'attente pondérée si `back` passe avant `front`."""
    weight_front, weight_back = 10 + front.severity, 10 + back.severity
    return weight_back * front.duration_minutes - weight_front * back.duration_minutes


def is_useful(front: Candidate, back: Candidate) -> bool:
    if not (front.can_give and back.can_advance):
        return False
    if front.severity is None or back.severity is None or back.ready_in is None:
        return False
    if back.starts_in > front.starts_in + timedelta(minutes=front.duration_minutes) + SPARE:
        return False
    return (
        back.severity - front.severity >= MIN_GAP
        and gain(front, back) > 0
        and front.starts_in >= NOTICE
        and back.ready_in <= front.starts_in
    )


def best_exchanges(line: Iterable[Candidate]) -> list[tuple[int, int]]:
    """Paires (celui qui céderait, celui qui avancerait), sans patient commun, triées par gain."""
    line = list(line)
    pairs = [(f, b) for f, b in zip(line, line[1:], strict=False) if is_useful(f, b)]
    pairs.sort(key=lambda p: -gain(*p))
    used: set[int] = set()
    chosen = []
    for front, back in pairs:
        if used.isdisjoint((front.id, back.id)):
            used |= {front.id, back.id}
            chosen.append((front.id, back.id))
    return chosen
