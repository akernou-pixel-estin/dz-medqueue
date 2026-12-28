"""Symptômes à cocher : chaque spécialité a une liste par motif, consultation ou contrôle.

Les deux fichiers CSV de `app/data` se modifient sans toucher au code. Les points sont des
hypothèses de travail : un médecin doit les relire avant un usage réel.
"""

import csv
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.domain.enums import Motif

DATA = Path(__file__).parent.parent / "data"
DEFAULT = "GENERALISTE"
MAX_CHOSEN = 10


@dataclass(frozen=True)
class Symptom:
    code: str
    motif: Motif
    points: int
    danger: bool
    sign: str | None  # signe équivalent lu dans un texte : il ne compte pas deux fois
    name_fr: str
    name_en: str
    name_ar: str


def _rows(name: str) -> list[dict[str, str]]:
    text = (DATA / name).read_text(encoding="utf-8-sig")
    return list(csv.DictReader(text.splitlines(), delimiter=";"))


@lru_cache
def catalogue() -> dict[str, Symptom]:
    return {
        r["code"]: Symptom(
            code=r["code"],
            motif=Motif(r["motif"]),
            points=int(r["points"]),
            danger=r["danger"] == "oui",
            sign=r["signe"] or None,
            name_fr=r["fr"],
            name_en=r["en"],
            name_ar=r["ar"],
        )
        for r in _rows("symptomes.csv")
    }


@lru_cache
def _by_specialty() -> dict[str, list[Symptom]]:
    known = catalogue()
    return {
        r["specialite"]: [known[c] for c in f"{r['consultation']} {r['controle']}".split()]
        for r in _rows("symptomes_specialites.csv")
    }


def for_specialty(code: str | None) -> list[Symptom]:
    """Une spécialité sans liste reçoit celle du généraliste."""
    lists = _by_specialty()
    return lists.get(code or DEFAULT, lists[DEFAULT])


def chosen(codes: list[str] | None) -> list[Symptom]:
    known = catalogue()
    return [known[c] for c in codes or [] if c in known]
