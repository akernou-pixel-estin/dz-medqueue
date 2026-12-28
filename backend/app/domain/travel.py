"""Distance et heure de départ conseillée."""

from datetime import datetime, timedelta
from math import asin, cos, radians, sin, sqrt

ARRIVAL_MARGIN = timedelta(minutes=10)
LIVE_FOR = timedelta(minutes=10)  # après, une position partagée ne dit plus rien


def straight_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    a1, o1, a2, o2 = map(radians, (lat1, lon1, lat2, lon2))
    h = sin((a2 - a1) / 2) ** 2 + cos(a1) * cos(a2) * sin((o2 - o1) / 2) ** 2
    return 2 * 6371 * asin(sqrt(h))


def approximate_route(km_straight: float) -> tuple[float, int]:
    """Repli quand le service de trajet ne répond pas : détour de 35 %, 40 km/h, 10 min au moins."""
    km = km_straight * 1.35
    return round(km, 1), max(10, round(km / 40 * 60))


def live_minutes(km: float, factor: float) -> int:
    """Trajet depuis une position partagée. Près du cabinet, la personne marche : 5 km/h."""
    walk, drive = km / 5 * 60, 3 + km / 40 * 60 * factor
    return max(1, round(min(walk, drive)))


def recommended_departure(estimated_at: datetime, travel_minutes: int, factor: float) -> datetime:
    """Arrondie aux 5 minutes précédentes, pour ne pas afficher une fausse précision."""
    travel = timedelta(minutes=travel_minutes * factor)
    moment = (estimated_at - travel - ARRIVAL_MARGIN).replace(second=0, microsecond=0)
    return moment - timedelta(minutes=moment.minute % 5)
