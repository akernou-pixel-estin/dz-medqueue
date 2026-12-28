"""Conditions du jour : ce que la secrétaire sait ce matin, et ce que cela change.

Chaque effet est calculé ici, avec sa raison. Une condition sans effet chiffré reste une
information affichée. Les valeurs sont des hypothèses, à régler avec les données du cabinet.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta

from app.domain.enums import (
    Crowd,
    Equipment,
    Period,
    Roads,
    Team,
    Transport,
    Weather,
)

WET = frozenset({Weather.PLUIE, Weather.ORAGE, Weather.NEIGE})

WEATHER_TRAVEL = {
    Weather.PLUIE: 1.2,
    Weather.ORAGE: 1.35,
    Weather.NEIGE: 1.6,
    Weather.BROUILLARD: 1.25,
    Weather.SABLE: 1.3,
}
ROADS_TRAVEL = {Roads.CHARGEES: 1.25, Roads.COUPEES: 1.5}
# Le bus et le taxi seulement : une grève ne ralentit pas celui qui a une voiture.
TRANSPORT_TRAVEL = {Transport.PERTURBES: 1.2, Transport.GREVE: 1.4}
# Jour de marché : circulation plus dense. Épidémie : consultations plus longues.
CROWD_TRAVEL = {Crowd.MARCHE: 1.1}
CROWD_DURATION = {Crowd.EPIDEMIE: 1.1}
MAX_TRAVEL = 2.0

TEAM_DURATION = {Team.REDUITE: 1.1}
EQUIPMENT_DURATION = {
    Equipment.ELECTRICITE: 1.2,
    Equipment.EAU: 1.1,
    Equipment.INTERNET: 1.1,
    Equipment.APPAREIL: 1.1,
}

HEATWAVE = 38  # degrés, à partir desquels la météo est « forte chaleur »

# Débuts de ramadan attendus. La date officielle dépend du croissant : à un jour près,
# c'est pourquoi l'application propose et la secrétaire décide.
RAMADAN = [date(2026, 2, 18), date(2027, 2, 8), date(2028, 1, 28), date(2029, 1, 16)]
# Fêtes à date fixe. Les fêtes religieuses changent chaque année : à choisir à la main.
HOLIDAYS = {(1, 1), (1, 12), (5, 1), (7, 5), (11, 1)}


@dataclass(frozen=True)
class Conditions:
    weather: Weather = Weather.NUAGES
    transport: Transport = Transport.NORMAUX
    roads: Roads = Roads.FLUIDES
    period: Period = Period.NORMALE
    crowd: Crowd = Crowd.NORMALE
    team: Team = Team.COMPLETE
    equipment: Equipment = Equipment.NORMAL


@dataclass(frozen=True)
class Effect:
    """Une conséquence chiffrée, en pourcentage, et la condition qui l'explique."""

    code: str
    percent: int


def _percent(factor: float) -> int:
    return round((factor - 1) * 100)


def travel_factor(c: Conditions, has_vehicle: bool | None) -> float:
    """Combien de fois plus long est le trajet. Sans réponse sur le véhicule : prudence."""
    factor = WEATHER_TRAVEL.get(c.weather, 1.0) * ROADS_TRAVEL.get(c.roads, 1.0)
    factor *= CROWD_TRAVEL.get(c.crowd, 1.0)
    if has_vehicle is not True:
        factor *= TRANSPORT_TRAVEL.get(c.transport, 1.0)
    return min(factor, MAX_TRAVEL)


def duration_factor(c: Conditions) -> float:
    factor = TEAM_DURATION.get(c.team, 1.0) * EQUIPMENT_DURATION.get(c.equipment, 1.0)
    return factor * CROWD_DURATION.get(c.crowd, 1.0)


def adjusted(minutes: int, factor: float) -> int:
    """Durée conseillée, de 5 à 120 minutes, comme le reste de l'application."""
    return max(5, min(120, round(minutes * factor)))


def effects(c: Conditions) -> tuple[list[Effect], list[Effect]]:
    """Ce qui rallonge le trajet, puis ce qui rallonge les consultations."""
    travel = [
        (c.weather, WEATHER_TRAVEL.get(c.weather)),
        (c.roads, ROADS_TRAVEL.get(c.roads)),
        (c.transport, TRANSPORT_TRAVEL.get(c.transport)),
        (c.crowd, CROWD_TRAVEL.get(c.crowd)),
    ]
    duration = [
        (c.team, TEAM_DURATION.get(c.team)),
        (c.equipment, EQUIPMENT_DURATION.get(c.equipment)),
        (c.crowd, CROWD_DURATION.get(c.crowd)),
    ]
    return (
        [Effect(str(code), _percent(f)) for code, f in travel if f],
        [Effect(str(code), _percent(f)) for code, f in duration if f],
    )


def capacity(
    starts_at: datetime, ends_at: datetime, pause: timedelta, control: int, consultation: int
) -> int:
    """Patients qui tiennent dans la journée, à moitié contrôles et moitié consultations."""
    available = (ends_at - starts_at - pause).total_seconds() / 60
    return max(1, min(200, int(available / ((control + consultation) / 2))))


def weather_from_code(code: int, wind_kmh: float, temperature: float) -> Weather:
    """Code météo international (WMO 4677), tel que renvoyé par Open-Meteo."""
    if code >= 95:
        return Weather.ORAGE
    if 71 <= code <= 77 or code in (85, 86):
        return Weather.NEIGE
    if 51 <= code <= 67 or 80 <= code <= 82:
        return Weather.PLUIE
    if code in (45, 48):
        return Weather.BROUILLARD
    if temperature >= HEATWAVE:
        return Weather.CANICULE
    if wind_kmh >= 50:
        return Weather.VENT
    return Weather.SOLEIL if code <= 1 else Weather.NUAGES


def period_of(day: date) -> Period:
    if (day.month, day.day) in HOLIDAYS:
        return Period.FERIE
    if any(start <= day < start + timedelta(days=30) for start in RAMADAN):
        return Period.RAMADAN
    return Period.NORMALE
