"""Risque d'absence : la probabilité, en pour cent, que ce patient ne vienne pas aujourd'hui.

Trois étapes, toutes visibles par le cabinet :
1. Le point de départ est le vrai taux d'absence du cabinet.
2. L'historique du patient le corrige, d'autant plus qu'il a déjà beaucoup de visites.
3. Chaque fait du jour multiplie la cote (p / (1 - p)), comme dans une régression logistique :
   chaleur, voiture, âge, distance, grève, attente, et ce que le patient fait en ce moment.

Aide réservée au cabinet : elle ne change jamais l'ordre de la file et ne refuse aucun ticket.
L'âge seul ne compte pas ; il aggrave seulement l'effet du mauvais temps. Les poids sont des
hypothèses, à régler avec les données réelles du cabinet.
"""

from dataclasses import dataclass, field
from math import exp, log

from app.domain.enums import Motif, Period, RiskLevel, Roads, Transport, Weather

WEATHER = {
    Weather.CANICULE: 0.60,
    Weather.NEIGE: 0.60,
    Weather.ORAGE: 0.40,
    Weather.SABLE: 0.40,
    Weather.PLUIE: 0.30,
    Weather.VENT: 0.15,
    Weather.BROUILLARD: 0.15,
}
TRANSPORT = {Transport.PERTURBES: 0.50, Transport.GREVE: 1.00}
ROADS = {Roads.CHARGEES: 0.15, Roads.COUPEES: 0.60}
PERIOD = {Period.FERIE: 0.35, Period.RAMADAN: 0.20, Period.VACANCES: 0.15, Period.RENTREE: 0.10}


@dataclass(frozen=True)
class RiskWeights:
    prior_visits: float = 10  # poids de l'hypothèse de départ dans le taux du cabinet
    prior_missed: float = 1.5
    patient_prior: float = 4  # à partir de 4 visites, l'historique compte plus que la moyenne
    hot_from: float = 33.0
    hot: float = 0.35
    cold_until: float = 3.0
    cold: float = 0.25
    heavy_rain_mm: float = 3.0
    on_foot: float = 1.6  # sans voiture, le mauvais temps pèse plus
    by_car: float = 0.6
    from_65: float = 1.9
    from_75: float = 2.2
    distance: float = 0.5  # atteint à `far_km`
    far_km: float = 40.0
    no_vehicle: float = 0.35
    no_vehicle_from_km: float = 3.0
    control: float = 0.15
    wait_from: int = 30  # minutes de retard sur la première heure annoncée
    wait: float = 0.25
    long_wait: float = 0.45
    not_left: float = 1.0
    on_the_way: float = -2.0
    close: float = -2.5  # position partagée : à moins de `close_km` du cabinet
    close_km: float = 1.0
    too_far: float = 0.8  # position partagée : n'arrivera pas à son heure
    too_far_per_minute: float = 1 / 15
    too_far_most: float = 3.0
    watch_from: int = 30
    high_from: int = 50
    most: float = 0.95  # rien n'est jamais certain


@dataclass(frozen=True)
class RiskInput:
    practice_missed: int = 0
    practice_visits: int = 0
    missed: int = 0  # absences non excusées dans ce cabinet
    honoured: int = 0
    age: int | None = None
    has_vehicle: bool | None = None
    distance_km: float | None = None
    weather: Weather = Weather.NUAGES
    temperature: float | None = None  # None : météo inconnue, donc ignorée
    rain_mm: float | None = None
    transport: Transport = Transport.NORMAUX
    roads: Roads = Roads.FLUIDES
    period: Period = Period.NORMALE
    motif: Motif = Motif.CONSULTATION
    shift_minutes: int = 0
    late_minutes: int = 0  # temps passé depuis l'heure de départ conseillée
    on_the_way: bool = False
    # Seulement si le patient partage sa position. Ne pas la partager ne coûte aucun point.
    live_km: float | None = None
    behind_minutes: int = 0  # trajet qui reste, moins le temps avant son tour
    arrived: bool = False


@dataclass(frozen=True)
class RiskReason:
    """`points` : ce que ce fait ajoute ou retire à la probabilité. Leur somme est le score."""

    code: str
    points: int
    value: float | None = None


@dataclass(frozen=True)
class RiskResult:
    level: RiskLevel
    score: int
    reasons: list[RiskReason] = field(default_factory=list)


def _odds(p: float) -> float:
    return log(p / (1 - p))


def _probability(x: float) -> float:
    return 1 / (1 + exp(-x))


def _weather(d: RiskInput, w: RiskWeights) -> tuple[str, float, float | None] | None:
    """Le temps qu'il fait vraiment : le choix du cabinet, ou les mesures si elles sont pires."""
    options: list[tuple[str, float, float | None]] = []
    if d.weather in WEATHER:
        value = d.temperature if d.weather is Weather.CANICULE else None
        options.append((str(d.weather), WEATHER[d.weather], value))
    if d.temperature is not None and d.temperature >= w.hot_from:
        options.append(("CANICULE", w.hot, d.temperature))
    if d.temperature is not None and d.temperature <= w.cold_until:
        options.append(("FROID", w.cold, d.temperature))
    if d.rain_mm is not None and d.rain_mm >= w.heavy_rain_mm:
        options.append(("PLUIE", WEATHER[Weather.PLUIE], d.rain_mm))
    return max(options, key=lambda o: o[1], default=None)


def _facts(d: RiskInput, w: RiskWeights) -> list[tuple[str, float, float | None]]:
    """Chaque fait du jour : son code, son effet sur la cote, et la valeur à montrer."""
    facts: list[tuple[str, float, float | None]] = []
    on_foot = d.has_vehicle is False
    near = d.distance_km is not None and d.distance_km < w.no_vehicle_from_km

    sky = _weather(d, w)
    if sky:
        code, effect, value = sky
        facts.append((code, effect, value))
        if d.has_vehicle is not None:
            factor = w.on_foot if on_foot else w.by_car
            facts.append(("METEO_A_PIED" if on_foot else "VEHICULE", effect * (factor - 1), None))
            effect *= factor
        if d.age is not None and d.age >= 65:
            factor = w.from_75 if d.age >= 75 else w.from_65
            facts.append(("METEO_AGE", effect * (factor - 1), d.age))
    if d.distance_km is not None:
        effect = w.distance * min(d.distance_km / w.far_km, 1) * (1.5 if on_foot else 1)
        facts.append(("DISTANCE", effect, round(d.distance_km, 1)))
    if on_foot and not near:
        facts.append(("SANS_VEHICULE", w.no_vehicle, None))
    if d.has_vehicle is not True:
        # Sans réponse sur la voiture, une grève compte à moitié.
        effect = TRANSPORT.get(d.transport, 0) * (1 if on_foot else 0.5)
        facts.append((str(d.transport), effect, None))
    if not near:
        facts.append((str(d.roads), ROADS.get(d.roads, 0), None))
    facts.append((str(d.period), PERIOD.get(d.period, 0), None))
    if d.motif is Motif.CONTROLE:
        facts.append(("CONTROLE", w.control, None))
    if d.shift_minutes >= w.wait_from:
        effect = w.long_wait if d.shift_minutes >= 2 * w.wait_from else w.wait
        facts.append(("ATTENTE", effect, d.shift_minutes))
    if d.on_the_way:
        facts.append(("EN_ROUTE", w.on_the_way, None))
    if d.live_km is not None and d.live_km <= w.close_km:
        facts.append(("TOUT_PRES", w.close, d.live_km))
    elif d.live_km is not None and d.behind_minutes > 0:
        effect = min(w.too_far_most, w.too_far + d.behind_minutes * w.too_far_per_minute)
        facts.append(("TROP_LOIN", effect, d.behind_minutes))
    elif d.late_minutes > 0 and not d.on_the_way:
        facts.append(("PAS_PARTI", w.not_left, d.late_minutes))
    return facts


def assess(d: RiskInput, w: RiskWeights = RiskWeights()) -> RiskResult:
    if d.arrived:
        return RiskResult(RiskLevel.FIABLE, 0, [RiskReason("ARRIVE", 0)])
    usual = (d.practice_missed + w.prior_missed) / (d.practice_visits + w.prior_visits)
    own = (d.missed + w.patient_prior * usual) / (d.missed + d.honoured + w.patient_prior)

    shown = round(usual * 100)
    reasons = [RiskReason("HABITUEL", shown, shown)]

    def add(code: str, p: float, value: float | None) -> None:
        nonlocal shown
        points = round(p * 100) - shown
        shown += points
        if points:
            reasons.append(RiskReason(code, points, value))

    if d.missed:
        add("ABSENCES", own, d.missed)
    elif d.honoured:
        add("VISITES_HONOREES", own, d.honoured)
    x = _odds(own)
    for code, effect, value in _facts(d, w):
        if effect:
            x += effect
            add(code, min(w.most, _probability(x)), value)

    first, rest = reasons[0], sorted(reasons[1:], key=lambda r: -abs(r.points))
    if shown >= w.high_from:
        level = RiskLevel.ELEVE
    elif shown >= w.watch_from:
        level = RiskLevel.A_SURVEILLER
    elif d.missed + d.honoured == 0:
        level = RiskLevel.NOUVEAU
    else:
        level = RiskLevel.FIABLE
    return RiskResult(level, shown, [first, *rest])
