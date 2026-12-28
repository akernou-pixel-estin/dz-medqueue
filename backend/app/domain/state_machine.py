"""Cycle de vie d'un ticket. C'est le seul endroit où les transitions sont définies."""

from app.domain.enums import TicketState as S

ALLOWED: dict[S, frozenset[S]] = {
    S.EN_ATTENTE: frozenset({S.APPELE, S.ABSENT}),
    S.APPELE: frozenset({S.EN_CONSULTATION, S.ABSENT}),
    S.EN_CONSULTATION: frozenset({S.TERMINE}),
    S.TERMINE: frozenset(),
    S.ABSENT: frozenset(),
}

ACTIVE = frozenset({S.APPELE, S.EN_CONSULTATION})
FINAL = frozenset({S.TERMINE, S.ABSENT})


class IllegalTransition(Exception):
    def __init__(self, source: S, target: S):
        self.source, self.target = source, target
        super().__init__(f"Transition interdite : {source} vers {target}")


def check_transition(source: S, target: S) -> None:
    if target not in ALLOWED[source]:
        raise IllegalTransition(source, target)
