"""Import du CSV des spécialités et de leurs durées moyennes.

Le fichier est nettoyé ligne par ligne. Une ligne invalide est rejetée avec sa raison,
sans bloquer les autres. Relancer l'import met à jour les spécialités, sans doublon.
"""

import csv
import re
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Specialty

COLUMNS = {"code", "nom_fr", "nom_ar", "duree_controle", "duree_consultation"}
FAMILIES = {
    "GENERALE",
    "COEUR",
    "FEMME_ENFANT",
    "VENTRE",
    "TETE",
    "OS_PEAU",
    "CHIRURGIE",
    "DENTS",
    "EXAMENS",
}


@dataclass
class ImportReport:
    accepted: list[dict] = field(default_factory=list)
    rejected: list[tuple[int, str]] = field(default_factory=list)


def _minutes(raw: str | None, column: str) -> int:
    try:
        value = int((raw or "").strip())
    except ValueError:
        raise ValueError(f"{column} n'est pas un nombre entier") from None
    if not 5 <= value <= 120:
        raise ValueError(f"{column} doit être entre 5 et 120 minutes")
    return value


def parse(lines: list[str]) -> ImportReport:
    reader = csv.DictReader(lines, delimiter=";")
    missing = COLUMNS - set(reader.fieldnames or [])
    if missing:
        raise ValueError(f"Colonnes manquantes : {', '.join(sorted(missing))}")
    report, seen = ImportReport(), set()
    for row in reader:
        try:
            code = (row["code"] or "").strip().upper()
            if not re.fullmatch(r"[A-Z_]{3,40}", code):
                raise ValueError("code invalide")
            if code in seen:
                raise ValueError(f"code en double : {code}")
            names = {k: " ".join((row[k] or "").split()) for k in ("nom_fr", "nom_ar")}
            if not all(names.values()):
                raise ValueError("nom manquant")
            # Colonne facultative : un fichier plus ancien reste accepté.
            family = (row.get("famille") or "GENERALE").strip().upper()
            if family not in FAMILIES:
                raise ValueError(f"famille inconnue : {family}")
            values = {
                "code": code,
                "family": family,
                "name_fr": names["nom_fr"],
                "name_ar": names["nom_ar"],
                "control_minutes": _minutes(row["duree_controle"], "duree_controle"),
                "consultation_minutes": _minutes(row["duree_consultation"], "duree_consultation"),
            }
        except ValueError as e:
            report.rejected.append((reader.line_num, str(e)))
            continue
        seen.add(code)
        report.accepted.append(values)
    return report


def import_file(db: Session, path: Path) -> ImportReport:
    report = parse(path.read_text(encoding="utf-8-sig").splitlines())
    for values in report.accepted:
        updates = {k: v for k, v in values.items() if k != "code"}
        db.execute(
            insert(Specialty)
            .values(**values)
            .on_conflict_do_update(index_elements=["code"], set_=updates)
        )
    db.commit()
    return report
