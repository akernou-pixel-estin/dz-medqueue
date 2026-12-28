"""IA interne n° 1 : gravité probable, sur 100, d'après ce que le patient a coché et écrit.

- Symptômes cochés : leurs points viennent de la liste de la spécialité.
- Texte libre : des mots pesés, en français, arabe, darija et anglais, avec tolérance aux fautes
  (RapidFuzz). En français, EDS-NLP dit ce qui est nié ou ancien (`services/medical.py`).
- Texte illisible : l'IA n'ajoute rien. Sans symptôme coché, le ticket est « à lire ».
Chaque point a sa raison. Ce n'est pas un diagnostic, et le texte ne sort pas du serveur.
"""

import re
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from functools import lru_cache

from rapidfuzz import fuzz

from app.domain.enums import Intensity, SeverityLevel
from app.domain.symptoms import Symptom

TYPO = 84  # ressemblance minimale, sur 100, pour un mot de 5 lettres ou plus
DANGER_FLOOR = 80
OTHERS = 0.35  # un second signe compte, mais moins que le premier
STRONG_FROM, MEDIUM_FROM = 55, 30
INTENSITY = {Intensity.LEGERE: -12, Intensity.MOYENNE: 0, Intensity.FORTE: 16}
AGE_POINTS = ((75, 10), (65, 6))

# code : (points, signe de danger, expressions). « * » en fin de mot : toutes les terminaisons.
SIGNS: dict[str, tuple[int, bool, tuple[str, ...]]] = {
    "POITRINE": (
        90,
        True,
        (
            "douleur poitrine",
            "mal poitrine",
            "poitrine serre*",
            "infarctus",
            "crise cardiaque",
            "chest pain",
            "chest hurts",
            "heart attack",
            "الم صدر",
            "وجع صدر",
            "صدري يوجعني",
            "wja3 sder",
        ),
    ),
    "RESPIRATION": (
        90,
        True,
        (
            "difficult* respir*",
            "mal respirer",
            "pas respirer",
            "plus respirer",
            "respire mal",
            "respire plus",
            "etouff*",
            "short breath",
            "trouble breathing",
            "difficulty breathing",
            "cant breathe",
            "can t breathe",
            "cannot breathe",
            "ضيق تنفس",
            "صعوبه تنفس",
            "نتنفس بصعوبه",
            "اختناق",
        ),
    ),
    "CONNAISSANCE": (
        90,
        True,
        (
            "perte connaissance",
            "perdu connaissance",
            "evanoui*",
            "inconscien*",
            "convulsion*",
            "unconscious",
            "fainted",
            "passed out",
            "seizure*",
            "اغماء",
            "اغمي",
            "فقدان وعي",
            "تشنج*",
        ),
    ),
    "PARALYSIE": (
        90,
        True,
        ("paraly*", "avc", "visage deforme", "bouche tordue", "stroke", "شلل", "جلطه"),
    ),
    "HEMORRAGIE": (
        90,
        True,
        (
            "hemorragie",
            "saigne* beaucoup",
            "saigne* arrete pas",
            "saignement arrete pas",
            "heavy bleeding",
            "bleeding heavily",
            "نزيف",
        ),
    ),
    "DETRESSE": (
        95,
        True,
        ("suicid*", "envie mourir", "veux mourir", "kill myself", "want die", "انتحار", "اريد موت"),
    ),
    "SAIGNEMENT": (40, False, ("saigne*", "sang", "bleed*", "blood", "دم", "ينزف")),
    "PALPITATIONS": (45, False, ("palpitation*", "coeur bat vite", "tachycardie", "خفقان")),
    "TRAUMATISME": (
        42,
        False,
        (
            "fracture*",
            "casse*",
            "chute",
            "tombe",
            "accident",
            "entorse",
            "broken",
            "fell",
            "كسر",
            "سقوط",
            "طحت",
        ),
    ),
    "BRULURE": (40, False, ("brulure*", "brule", "burn*", "حرق")),
    "FIEVRE": (36, False, ("fievre", "temperature", "skhana", "fever", "حمي", "سخانه", "حراره")),
    "VOMISSEMENTS": (
        32,
        False,
        ("vomi*", "vomit*", "diarrhee", "diarrhea", "قيء", "اسهال", "نتقيا"),
    ),
    "VERTIGE": (32, False, ("vertige*", "malaise", "tete tourne", "dizzy", "دوخه", "دوار")),
    "ALLERGIE": (32, False, ("allergi*", "urticaire", "allergy", "حساسيه")),
    "INFECTION": (
        30,
        False,
        ("infection", "infecte", "pus", "abces", "infected", "التهاب", "تعفن"),
    ),
    "GONFLEMENT": (28, False, ("gonfle*", "enfle*", "swollen", "swelling", "انتفاخ", "تورم")),
    "DOULEUR": (
        26,
        False,
        (
            "douleur*",
            "mal",
            "fait mal",
            "migraine*",
            "pain",
            "hurts",
            "ache",
            "headache",
            "الم",
            "وجع",
            "يوجعني",
            "wja3",
            "youja3",
        ),
    ),
    "TOUX": (16, False, ("tousse", "toux", "cough*", "سعال", "كحه")),
    "ERUPTION": (14, False, ("bouton*", "demange*", "eczema", "rash", "itch*", "حكه", "بثور")),
    "RHUME": (10, False, ("rhume", "nez coule", "nez bouche", "grippe", "cold", "flu", "زكام")),
    "FATIGUE": (12, False, ("fatigue*", "tired", "epuise*", "تعب", "عيان", "3yan")),
    "SUIVI": (
        5,
        False,
        (
            "renouvel*",
            "ordonnance",
            "resultat*",
            "analyse*",
            "bilan",
            "certificat",
            "vaccin*",
            "controle",
            "suivi",
            "checkup",
            "results",
            "prescription",
            "وصفه",
            "تحاليل",
            "نتائج",
            "شهاده",
            "مراقبه",
            "تجديد",
        ),
    ),
}
# Mots qui changent la gravité d'un signe déjà trouvé.
MODIFIERS: dict[str, tuple[int, tuple[str, ...]]] = {
    "INTENSE": (
        16,
        (
            "fort*",
            "intense*",
            "insupportable*",
            "sever*",
            "terrible",
            "atroce",
            "aigu*",
            "strong",
            "very",
            "شديد*",
            "قوي*",
            "bezaf",
            "بزاف",
        ),
    ),
    "AGGRAVE": (12, ("empire", "aggrave*", "pire", "worse*", "يزداد", "يزيد")),
    "FRAGILE": (
        12,
        (
            "bebe",
            "nourrisson",
            "enceinte",
            "grossesse",
            "diabet*",
            "cardiaque",
            "asthm*",
            "cancer",
            "baby",
            "pregnan*",
            "حامل",
            "رضيع",
            "سكري",
            "ربو",
        ),
    ),
    "LEGER": (
        -12,
        ("leger*", "legere*", "peu", "petit*", "mild", "slight*", "little", "خفيف*", "شويه"),
    ),
}
FRENCH_NEGATIONS = {"pas", "sans", "aucun", "aucune", "ni"}
NEGATIONS = {"no", "not", "without", "بدون", "لا", "بلا", "ليس", "makach", "ماكاش"}
STOPS = {"mais", "but", "sauf", "لكن", "بصح"}
# Une maladie d'autrefois rend fragile ; elle n'est pas l'urgence d'aujourd'hui.
DISEASES = {"infarctus", "crise cardiaque", "avc", "heart attack", "stroke", "جلطه"}
LONG_AGO = re.compile(r"\b(en (19|20)\d\d|il y a \d+ ans?|years? ago|depuis des annees)\b")


@dataclass(frozen=True)
class SeverityReason:
    code: str
    points: int
    source: str = "LU"


@dataclass(frozen=True)
class Severity:
    level: SeverityLevel
    score: int
    danger: bool = False
    reasons: list[SeverityReason] = field(default_factory=list)


@dataclass(frozen=True)
class Reading:
    """Réponse de l'outil médical, pour les passages qu'on lui a montrés (par leur rang)."""

    denied: frozenset[int] = frozenset()
    past: frozenset[int] = frozenset()
    fragile: bool = False


Reader = Callable[[str, Sequence[tuple[int, int]]], Reading]


@dataclass(frozen=True)
class Word:
    text: str
    start: int
    end: int


def words_of(text: str) -> list[Word]:
    """Minuscules, sans accents ni variantes de lettres arabes, sans l'article « ال »."""
    result = []
    for match in re.finditer(r"[^\W_](?:[^\W_]|[\u0300-\u036f\u064b-\u065f])*", text):
        plain = unicodedata.normalize("NFKD", match.group().lower().replace("œ", "oe"))
        plain = "".join(c for c in plain if not unicodedata.combining(c))
        plain = plain.translate(str.maketrans("أإآىة", "ااايه"))
        if plain.startswith("ال") and len(plain) > 4:
            plain = plain[2:]
        result.append(Word(plain, match.start(), match.end()))
    return result


def _same(word: str, wanted: str) -> bool:
    if wanted.endswith("*"):
        stem = wanted[:-1]
        if word.startswith(stem):
            return True
        return len(stem) >= 5 and fuzz.ratio(word[: len(stem)], stem) >= TYPO
    return word == wanted or (min(len(word), len(wanted)) >= 5 and fuzz.ratio(word, wanted) >= TYPO)


@dataclass(frozen=True)
class Passage:
    code: str
    phrase: str
    first: int
    last: int


def _passages(words: list[str], code: str, phrases: tuple[str, ...]) -> list[Passage]:
    """Chaque passage : mots dans l'ordre, trois mots de liaison au plus."""
    found = []
    for phrase in phrases:
        parts = phrase.split()
        for start, word in enumerate(words):
            if not _same(word, parts[0]):
                continue
            at = start
            for part in parts[1:]:
                near = range(at + 1, min(at + 5, len(words)))
                at = next((i for i in near if _same(words[i], part)), -1)
                if at < 0:
                    break
            if at >= 0:
                found.append(Passage(code, phrase, start, at))
    return found


def _denied(words: list[str], p: Passage, negations: set[str]) -> bool:
    for i in range(p.first - 1, max(-1, p.first - 5), -1):
        if words[i] in STOPS:
            break
        if words[i] in negations:
            return True
    # « je n'ai plus de fièvre », « je ne tousse plus »
    if "plus" in p.phrase.split():
        return False
    before = range(max(0, p.first - 4), p.first)
    return any(words[i] in ("ne", "n") and "plus" in words[i + 1 : p.last + 2] for i in before)


def _read(text: str, reader: Reader | None) -> tuple[set[str], set[str]]:
    """Signes présents, puis mots qui changent la gravité."""
    located = words_of(text)
    words = [w.text for w in located]
    phrases = {code: terms for code, (_, _, terms) in SIGNS.items()}
    phrases |= {code: terms for code, (_, terms) in MODIFIERS.items()}
    passages = [p for code, terms in phrases.items() for p in _passages(words, code, terms)]
    reading = Reading()
    negations = NEGATIONS | FRENCH_NEGATIONS
    if reader and passages:
        spans = [(located[p.first].start, located[p.last].end) for p in passages]
        reading, negations = reader(text, spans), NEGATIONS
    long_ago = LONG_AGO.search(" ".join(words)) is not None
    present = set()
    for i, p in enumerate(passages):
        says_no = FRENCH_NEGATIONS.intersection(p.phrase.split())  # « pas respirer »
        if (i in reading.denied and not says_no) or _denied(words, p, negations):
            continue
        if p.phrase in DISEASES and (long_ago or i in reading.past):
            present.add("FRAGILE")
            continue
        present.add(p.code)
    if reading.fragile:
        present.add("FRAGILE")
    return present & SIGNS.keys(), present & MODIFIERS.keys()


@lru_cache(maxsize=2048)
def assess_severity(
    text: str,
    chosen: tuple[Symptom, ...] = (),
    intensity: Intensity | None = None,
    age: int | None = None,
    reader: Reader | None = None,
) -> Severity:
    read, modifiers = _read(text, reader) if text else (set(), set())
    ticked = {s.sign for s in chosen}
    signs = [(SeverityReason(s.code, s.points, "CHOISI"), s.danger, s.sign) for s in chosen]
    signs += [
        (SeverityReason(code, SIGNS[code][0]), SIGNS[code][1], code)
        for code in SIGNS
        if code in read and code not in ticked
    ]
    if not signs:
        return Severity(SeverityLevel.A_LIRE, 0)
    danger = any(d for _, d, _ in signs)
    signs.sort(key=lambda s: -s[0].points)
    first, serious = signs[0][0], signs[0][0].points >= 10
    if serious:
        # Une demande d'ordonnance n'ajoute rien quand il y a un vrai symptôme.
        signs = [s for s in signs if s[2] != "SUIVI"]
    reasons = [first] + [
        SeverityReason(r.code, round(r.points * OTHERS), r.source) for r, _, _ in signs[1:]
    ]
    if serious:
        if intensity is not None:
            modifiers -= {"INTENSE", "LEGER"}  # le choix du patient suffit
            if INTENSITY[intensity]:
                code = f"INTENSITE_{intensity}"
                reasons.append(SeverityReason(code, INTENSITY[intensity], "CHOISI"))
        reasons += [SeverityReason(c, MODIFIERS[c][0]) for c in MODIFIERS if c in modifiers]
        bonus = next((points for limit, points in AGE_POINTS if age and age >= limit), 0)
        if bonus:
            reasons.append(SeverityReason("AGE", bonus, "PROFIL"))
    score = min(100, max(0, sum(r.points for r in reasons)))
    if danger:
        score = max(score, DANGER_FLOOR)
    if score >= STRONG_FROM:
        level = SeverityLevel.FORTE
    elif score >= MEDIUM_FROM:
        level = SeverityLevel.MOYENNE
    else:
        level = SeverityLevel.FAIBLE
    return Severity(level, score, danger, reasons)
