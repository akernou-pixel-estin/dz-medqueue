import csv
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.config import get_settings
from app.domain.conditions import (
    Conditions,
    duration_factor,
    effects,
    travel_factor,
    weather_from_code,
)
from app.domain.enums import Intensity, Motif, RiskLevel, SeverityLevel, Transport, Weather
from app.domain.enums import TicketState as S
from app.domain.exchange import Candidate, best_exchanges
from app.domain.queue_engine import (
    Pause,
    QueueItem,
    compute_schedule,
    end_of_queue,
    next_to_call,
    overtaken_by,
)
from app.domain.risk import RiskInput, assess
from app.domain.severity import SIGNS, assess_severity
from app.domain.state_machine import IllegalTransition, check_transition
from app.domain.symptoms import catalogue, chosen, for_specialty
from app.domain.travel import approximate_route, recommended_departure, straight_km
from app.services import medical
from app.services.specialties import parse

T0 = datetime(2026, 1, 12, 9, 0, tzinfo=UTC)


def at(minutes: int) -> datetime:
    return T0 + timedelta(minutes=minutes)


def wait(number: int, duration: int = 20, **kw) -> QueueItem:
    return QueueItem(id=number, number=number, state=S.EN_ATTENTE, duration_minutes=duration, **kw)


def estimates(items, now=T0, **kw) -> dict[int, datetime]:
    return {k: v.estimated_at for k, v in compute_schedule(items, now, T0, **kw).items()}


# --- Machine à états


LEGAL = {
    (S.EN_ATTENTE, S.APPELE),
    (S.EN_ATTENTE, S.ABSENT),
    (S.APPELE, S.EN_CONSULTATION),
    (S.APPELE, S.ABSENT),
    (S.EN_CONSULTATION, S.TERMINE),
}


@pytest.mark.parametrize("source", list(S))
@pytest.mark.parametrize("target", list(S))
def test_only_the_five_official_transitions_are_allowed(source, target):
    if (source, target) in LEGAL:
        check_transition(source, target)
    else:
        with pytest.raises(IllegalTransition):
            check_transition(source, target)


# --- Cascade


def test_each_patient_starts_when_the_previous_one_ends():
    assert estimates([wait(1, 10), wait(2, 20), wait(3, 10)]) == {1: at(0), 2: at(10), 3: at(30)}


def test_absent_patient_frees_time_for_everyone_after():
    absent = QueueItem(id=2, number=2, state=S.ABSENT, duration_minutes=20)
    assert estimates([wait(1), absent, wait(3)]) == {1: at(0), 3: at(20)}


def test_validated_emergency_goes_first_and_pushes_the_others():
    items = [wait(1), wait(2), wait(3, 15, priority=True)]
    assert estimates(items) == {3: at(0), 1: at(15), 2: at(35)}


def test_long_consultation_pushes_the_queue_minute_by_minute():
    current = QueueItem(1, 1, S.EN_CONSULTATION, 20, started_at=T0)
    assert estimates([current, wait(2)], now=at(5))[2] == at(20)
    assert estimates([current, wait(2)], now=at(32))[2] == at(32)


def test_short_consultation_brings_the_queue_forward():
    done = QueueItem(1, 1, S.TERMINE, 20)
    assert estimates([done, wait(2)], now=at(8))[2] == at(8)


def test_early_start_is_not_forgotten_between_two_patients():
    done = QueueItem(1, 1, S.TERMINE, 20, started_at=at(-30))
    assert estimates([done, wait(2)], now=at(-15))[2] == at(-15)


def test_doctor_delay_sets_a_fixed_resume_time():
    items = [wait(1), wait(2)]
    assert estimates(items, resume_at=at(30)) == {1: at(30), 2: at(50)}
    # L'heure annoncée ne glisse pas pendant que le temps passe.
    assert estimates(items, now=at(12), resume_at=at(30))[1] == at(30)


def test_people_ahead_counts_the_patient_in_consultation():
    current = QueueItem(1, 1, S.EN_CONSULTATION, 20, started_at=T0)
    slots = compute_schedule([current, wait(2), wait(3)], T0, T0)
    assert [slots[i].people_ahead for i in (1, 2, 3)] == [0, 1, 2]


def test_new_ticket_estimate_is_after_the_whole_queue():
    assert end_of_queue([wait(1, 10), wait(2, 20)], T0, T0) == at(30)


# --- Appel du suivant


def test_patient_on_the_way_does_not_block_the_doctor_and_keeps_the_place():
    items = [wait(7), wait(8), wait(9, present=True, verified=True)]
    called = next_to_call(items)
    assert called.number == 9
    assert [i.number for i in overtaken_by(items, called)] == [7, 8]


def test_present_emergency_is_called_before_an_earlier_number():
    assert (
        next_to_call(
            [
                wait(1, present=True, verified=True),
                wait(5, present=True, verified=True, priority=True),
            ]
        ).number
        == 5
    )


def test_nobody_present_means_nobody_to_call():
    assert next_to_call([wait(1), wait(2)]) is None


# --- Risque


USUAL = {"practice_missed": 25, "practice_visits": 250}  # un cabinet à 10 % d'absences
HEAT = {"weather": Weather.CANICULE, "temperature": 40, "distance_km": 5}


def test_risk_starts_from_the_real_rate_of_the_practice():
    calm, bad = assess(RiskInput(**USUAL)), assess(
        RiskInput(practice_missed=60, practice_visits=100)
    )
    assert (calm.score, calm.level) == (10, RiskLevel.NOUVEAU)
    assert bad.score > 50


def test_heat_age_and_no_vehicle_together_make_a_great_risk():
    """L'exemple demandé : forte chaleur, personne âgée, pas de voiture, aucune absence passée."""
    risky = assess(RiskInput(**USUAL, **HEAT, age=70, has_vehicle=False))
    assert risky.level is RiskLevel.ELEVE
    assert {"CANICULE", "METEO_AGE", "METEO_A_PIED"} <= {r.code for r in risky.reasons}
    assert assess(RiskInput(**USUAL, **HEAT, age=70, has_vehicle=True)).score < 25
    assert assess(RiskInput(**USUAL, **HEAT, age=25, has_vehicle=False)).score < risky.score


def test_age_alone_never_counts():
    young, old = (assess(RiskInput(**USUAL, age=a, has_vehicle=False)) for a in (25, 85))
    assert young.score == old.score


def test_history_lowers_or_raises_the_risk():
    scores = [assess(RiskInput(**USUAL, missed=m, honoured=h)).score for m, h in ((0, 6), (0, 0))]
    scores += [assess(RiskInput(**USUAL, missed=m, honoured=1)).score for m in (1, 2, 3)]
    assert scores == sorted(scores) and scores[0] < scores[-1]


def test_live_behaviour_changes_the_risk():
    base = {**USUAL, "missed": 2, "honoured": 1, "distance_km": 30}
    late = assess(RiskInput(**base, late_minutes=15)).score
    coming = assess(RiskInput(**base, on_the_way=True)).score
    assert coming < assess(RiskInput(**base)).score < late
    assert assess(RiskInput(**base, arrived=True)).score == 0


def test_shared_position_makes_the_risk_follow_the_road():
    far = assess(RiskInput(**USUAL, live_km=20, behind_minutes=25))
    near = assess(RiskInput(**USUAL, live_km=0.4))
    assert near.score < assess(RiskInput(**USUAL)).score < 50 <= far.score
    assert any(r.code == "TROP_LOIN" and r.value == 25 for r in far.reasons)
    # À temps, la position n'ajoute rien : partager ne doit jamais coûter.
    assert assess(RiskInput(**USUAL, live_km=20)) == assess(RiskInput(**USUAL))


def test_strike_counts_only_without_a_car():
    strike = {**USUAL, "transport": Transport.GREVE}
    assert assess(RiskInput(**strike, has_vehicle=True)).score == 10
    assert assess(RiskInput(**strike, has_vehicle=False)).score > 25


@pytest.mark.parametrize("missed", range(4))
def test_reasons_add_up_to_the_score(missed):
    r = assess(RiskInput(**USUAL, **HEAT, missed=missed, honoured=2, age=80, has_vehicle=False))
    assert sum(x.points for x in r.reasons) == r.score


def test_unknown_weather_and_location_are_ignored():
    codes = {r.code for r in assess(RiskInput(missed=1)).reasons}
    assert codes == {"HABITUEL", "ABSENCES"}


# --- Départ


def test_departure_keeps_a_margin_and_rounds_down_to_five_minutes():
    # 10:42 - 22 min de trajet - 10 min de marge = 10:10
    assert recommended_departure(at(102), 22, 1) == at(70)
    assert recommended_departure(at(102), 22, 1.2) == at(65)


def test_fallback_route_is_plausible():
    km = straight_km(36.7509, 5.0567, 36.4590, 4.5330)  # Béjaïa, Akbou
    assert 50 < km < 65
    assert approximate_route(km)[1] > 90


# --- Gravité


@pytest.mark.parametrize(
    "text",
    [
        "J'ai une forte douleur à la poitrine",
        "je narrive pas a respirer",
        "عندي ألم شديد في الصدر",
        "chest pain since this morning",
        "Il a perdu connaissance",
        "saignement qui ne s'arrête pas",
        "j'ai dificulté à respirer",
    ],
)
def test_danger_signs_are_seen_in_every_language(text):
    r = assess_severity(text)
    assert r.danger and r.level is SeverityLevel.FORTE and r.score >= 80


def test_severity_understands_negation_and_intensity():
    assert not assess_severity("Je n'ai pas de douleur à la poitrine, mais je tousse").danger
    assert assess_severity("Pas de fièvre, juste une ordonnance").level is SeverityLevel.FAIBLE
    plain, strong = assess_severity("fièvre"), assess_severity("forte fièvre qui empire")
    assert strong.score > plain.score and strong.level is SeverityLevel.FORTE
    assert assess_severity("عندي حمى").level is SeverityLevel.MOYENNE


def test_unknown_text_is_flagged_and_never_called_mild():
    r = assess_severity("Bonjour docteur, à bientôt")
    assert (r.level, r.score, r.reasons) == (SeverityLevel.A_LIRE, 0, [])


def test_chosen_symptoms_give_a_score_with_its_reasons():
    r = assess_severity("", tuple(chosen(["TOUX", "FIEVRE"])), Intensity.FORTE, 70)
    assert [(x.code, x.points, x.source) for x in r.reasons] == [
        ("FIEVRE", 36, "CHOISI"),
        ("TOUX", 6, "CHOISI"),
        ("INTENSITE_FORTE", 16, "CHOISI"),
        ("AGE", 6, "PROFIL"),
    ]
    assert r.score == 64


def test_the_text_adds_points_only_when_it_is_understood():
    ticked = tuple(chosen(["TOUX"]))
    alone = assess_severity("", ticked).score
    assert assess_severity("asdf qsdfg", ticked).score == alone
    assert assess_severity("je tousse", ticked).score == alone  # même signe : une seule fois
    assert assess_severity("et j'ai de la fièvre", ticked).score > alone


def test_a_chosen_danger_sign_is_a_danger():
    assert assess_severity("", tuple(chosen(["DOULEUR_POITRINE"]))).danger


def test_an_old_disease_is_a_weakness_not_an_emergency():
    r = assess_severity("J'ai fait un infarctus en 2019, mal au dos")
    assert not r.danger and "FRAGILE" in {x.code for x in r.reasons}


def test_plus_can_deny():
    assert assess_severity("Je n'ai plus de fièvre").level is SeverityLevel.A_LIRE
    assert assess_severity("Je ne peux plus respirer").danger


def test_edsnlp_reads_what_the_lexicon_misses(monkeypatch):
    pytest.importorskip("edsnlp")
    monkeypatch.setattr(get_settings(), "medical_nlp_enabled", True)
    assert medical.load()
    text = "Fièvre absente, douleur au genou"
    assert "FIEVRE" in {x.code for x in assess_severity(text).reasons}
    read = assess_severity(text, reader=medical.reader())
    assert {x.code for x in read.reasons} == {"DOULEUR"}
    old = assess_severity("Antécédents : AVC. Douleur au bras", reader=medical.reader())
    assert not old.danger
    monkeypatch.setattr(medical, "_reader", None)


def test_every_specialty_has_its_symptoms():
    codes = {r["code"] for r in reference("specialites.csv")}
    for code in codes:
        motifs = {s.motif for s in for_specialty(code)}
        assert motifs == {Motif.CONSULTATION, Motif.CONTROLE}, code
        assert len({s.code for s in for_specialty(code)}) == len(for_specialty(code))
    assert codes == {r["specialite"] for r in reference("symptomes_specialites.csv")}
    for s in catalogue().values():
        assert 0 < s.points <= 100 and s.name_fr and s.name_en and s.name_ar
        assert s.sign is None or s.sign in SIGNS
        assert not s.danger or s.points >= 80


# --- Échanges


def someone(id, severity, starts, **changes):
    base = dict(
        id=id,
        severity=severity,
        duration_minutes=20,
        starts_in=timedelta(minutes=starts),
        can_give=True,
        can_advance=True,
        ready_in=timedelta(0),
    )
    return Candidate(**{**base, **changes})


def test_exchange_is_proposed_only_when_it_is_worth_it():
    line = [someone(1, 5, 30), someone(2, 60, 50)]
    assert best_exchanges(line) == [(1, 2)]
    assert best_exchanges([someone(1, 40, 30), someone(2, 50, 50)]) == []  # écart trop faible
    assert best_exchanges([someone(1, 5, 10), someone(2, 60, 30)]) == []  # trop tard
    assert best_exchanges([someone(1, None, 30), someone(2, 60, 50)]) == []  # texte non compris
    late = someone(2, 60, 50, ready_in=timedelta(minutes=45))
    assert best_exchanges([someone(1, 5, 30), late]) == []  # il ne serait pas là à temps
    assert best_exchanges([someone(1, 5, 30, can_give=False), line[1]]) == []


def test_one_patient_is_never_in_two_proposals():
    line = [someone(1, 5, 30), someone(2, 40, 50), someone(3, 90, 70)]
    pairs = best_exchanges(line)
    assert len(pairs) == 1


# --- Fichiers de référence et conditions du jour


def reference(name):
    text = (Path("app/data") / name).read_text(encoding="utf-8")
    return list(csv.DictReader(text.splitlines(), delimiter=";"))


def test_every_wilaya_has_its_communes():
    codes = [int(w["code"]) for w in reference("wilayas.csv")]
    communes = reference("communes.csv")
    assert codes == list(range(1, 70)) and len(communes) == 1541
    assert {int(c["wilaya"]) for c in communes} == set(codes)
    assert len({(c["wilaya"], c["nom_fr"]) for c in communes}) == 1541
    for c in communes:
        assert 18 < float(c["latitude"]) < 37.6 and -9 < float(c["longitude"]) < 12.1


def test_every_specialty_line_is_valid():
    report = parse((Path("app/data") / "specialites.csv").read_text(encoding="utf-8").splitlines())
    assert not report.rejected and len(report.accepted) >= 50


def test_conditions_have_explained_effects():
    storm = Conditions(weather=Weather.ORAGE, transport=Transport.GREVE)
    assert travel_factor(storm, True) == 1.35 < travel_factor(storm, False) <= 2
    assert travel_factor(Conditions(), None) == duration_factor(Conditions()) == 1
    assert [e.code for e in effects(storm)[0]] == ["ORAGE", "GREVE"]
    assert weather_from_code(63, 10, 12) is Weather.PLUIE
    assert weather_from_code(0, 10, 41) is Weather.CANICULE


def test_pause_starts_after_the_current_patient():
    line = [wait(1, 20), wait(2, 20)]
    slots = compute_schedule(line, T0, T0, pause=Pause(at(10), 30))
    assert slots[2].estimated_at == at(50)
    during = compute_schedule(line, at(20), T0, pause=Pause(at(10), 30))
    assert during[1].estimated_at == at(40)
    after = compute_schedule(line, at(41), T0, pause=Pause(at(10), 30))
    assert after[1].estimated_at == at(41)
