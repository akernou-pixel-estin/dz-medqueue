"""Trajet (OSRM) et météo (Open-Meteo) : gratuits et sans clé.

Règles : délai court, cache en base, et l'application marche sans eux.
Seules des coordonnées de communes sont envoyées, jamais une donnée de patient.
"""

import logging
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta

import httpx
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.domain.travel import approximate_route, straight_km
from app.models import Commune, TravelCache, WeatherSnapshot

log = logging.getLogger(__name__)

WEATHER_TTL = timedelta(minutes=30)
RETRY_AFTER_SECONDS = 300
_failed_until: dict[str, float] = {}
_lock = threading.Lock()


@dataclass(frozen=True)
class Travel:
    km: float
    minutes: int
    approximate: bool


def _get_json(key: str, url: str, params: dict) -> dict | None:
    """None si le service est coupé ou lent. On ne le rappelle pas avant 5 minutes."""
    settings = get_settings()
    if not settings.external_apis_enabled:
        return None
    with _lock:
        if _failed_until.get(key, 0) > time.monotonic():
            return None
        # Réserve l'appel : les autres requêtes n'attendent pas le même service.
        _failed_until[key] = time.monotonic() + RETRY_AFTER_SECONDS
    try:
        response = httpx.get(url, params=params, timeout=settings.external_timeout_seconds)
        response.raise_for_status()
        data = response.json()
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Service externe indisponible (%s) : %s", key, type(e).__name__)
        return None
    with _lock:
        _failed_until.pop(key, None)
    return data


def travel_between(db: Session, origin: Commune, destination: Commune, now: datetime) -> Travel:
    if origin.id == destination.id:
        return Travel(3.0, 10, True)
    cached = db.get(TravelCache, (origin.id, destination.id))
    if cached:
        return Travel(cached.km, cached.minutes, False)

    points = f"{origin.longitude},{origin.latitude};{destination.longitude},{destination.latitude}"
    data = _get_json(
        f"osrm:{origin.id}:{destination.id}",
        f"https://router.project-osrm.org/route/v1/driving/{points}",
        {"overview": "false"},
    )
    try:
        route = data["routes"][0]
        km, minutes = round(route["distance"] / 1000, 1), max(5, round(route["duration"] / 60))
    except (TypeError, KeyError, IndexError):
        straight = straight_km(
            origin.latitude, origin.longitude, destination.latitude, destination.longitude
        )
        return Travel(*approximate_route(straight), True)
    db.execute(
        insert(TravelCache)
        .values(
            origin_id=origin.id,
            destination_id=destination.id,
            km=km,
            minutes=minutes,
            fetched_at=now,
        )
        .on_conflict_do_nothing()
    )
    db.commit()
    return Travel(km, minutes, False)


def weather_at(db: Session, commune: Commune, now: datetime) -> WeatherSnapshot | None:
    """Temps actuel et pluie des 3 prochaines heures. None si la météo est inconnue."""
    cached = db.get(WeatherSnapshot, commune.id)
    # Une ligne d'avant la mise à jour n'a pas de code météo : elle est redemandée.
    fresh = cached and cached.code is not None and now - cached.fetched_at < WEATHER_TTL
    if fresh:
        return cached
    data = _get_json(
        f"meteo:{commune.id}",
        "https://api.open-meteo.com/v1/forecast",
        {
            "latitude": commune.latitude,
            "longitude": commune.longitude,
            "hourly": "precipitation",
            "current": "temperature_2m,weather_code,wind_speed_10m",
            "forecast_hours": 3,
        },
    )
    try:
        values = {
            "rain_mm": round(sum(v or 0 for v in data["hourly"]["precipitation"]), 1),
            "code": int(data["current"]["weather_code"]),
            "temperature": float(data["current"]["temperature_2m"]),
            "wind_kmh": float(data["current"]["wind_speed_10m"]),
            "fetched_at": now,
        }
    except (TypeError, KeyError, ValueError):
        return None
    db.execute(
        insert(WeatherSnapshot)
        .values(commune_id=commune.id, **values)
        .on_conflict_do_update(index_elements=["commune_id"], set_=values)
    )
    db.commit()
    return db.get(WeatherSnapshot, commune.id, populate_existing=True)
