"""EDS-NLP, l'outil de lecture de textes médicaux français de l'AP-HP (Hôpitaux de Paris).

https://github.com/aphp/edsnlp, licence BSD-3-Clause. Il tourne sur notre serveur : aucun texte de
patient n'en sort. Il répond à trois questions que notre lexique traite mal : le signe est-il nié
(« fièvre absente »), est-il ancien (« antécédents : AVC »), et le patient a-t-il une maladie qui
le rend fragile (diabète, cancer, insuffisance cardiaque…).

Son chargement prend plusieurs secondes : il se fait en arrière-plan au démarrage. Avant, ou s'il
n'est pas installé, le lexique travaille seul.
"""

import logging
import sys
import threading
import types
from collections.abc import Sequence

from app.config import get_settings
from app.domain.severity import Reader, Reading

log = logging.getLogger(__name__)

DISEASES = (
    "diabetes",
    "myocardial_infarction",
    "congestive_heart_failure",
    "copd",
    "cerebrovascular_accident",
    "solid_tumor",
    "leukemia",
    "lymphoma",
    "ckd",
    "liver_disease",
    "dementia",
    "aids",
)
_reader: Reader | None = None
_lock = threading.Lock()
_loading = threading.Lock()


def _build() -> Reader:
    try:
        import pysimstring  # noqa: F401
    except ImportError:
        # Recherche approchée, que nous n'utilisons pas. Pas encore publiée pour Python 3.14.
        package = types.ModuleType("pysimstring")
        package.simstring = types.ModuleType("pysimstring.simstring")
        sys.modules["pysimstring"] = package
        sys.modules["pysimstring.simstring"] = package.simstring
    import edsnlp
    import edsnlp.pipes as eds
    from loguru import logger

    logger.disable("edsnlp")
    nlp = edsnlp.blank("eds")
    nlp.add_pipe(eds.sentences())
    nlp.add_pipe(eds.normalizer())
    for name in DISEASES:
        nlp.add_pipe(f"eds.{name}")
    where = {"signs": True, "ents": True}
    qualifiers = [
        eds.negation(nlp, span_getter=where),
        eds.history(nlp, span_getter=where),
        eds.family(nlp, span_getter=where, use_sections=False),
    ]

    def read(text: str, spans: Sequence[tuple[int, int]]) -> Reading:
        with _lock:  # le moteur n'est pas prévu pour deux lectures en même temps
            doc = nlp(text)
            signs = [doc.char_span(a, b, label="signe", alignment_mode="expand") for a, b in spans]
            doc.spans["signs"] = [s for s in signs if s is not None]
            for qualify in qualifiers:
                doc = qualify(doc)
        return Reading(
            denied=frozenset(i for i, s in enumerate(signs) if s is not None and s._.negation),
            past=frozenset(i for i, s in enumerate(signs) if s is not None and s._.history),
            fragile=any(not e._.negation and not e._.family for e in doc.ents),
        )

    read("Je n'ai pas de fièvre.", [(15, 21)])  # une panne se voit ici, pas devant un patient
    return read


def load() -> bool:
    global _reader
    with _loading:
        if _reader is None and get_settings().medical_nlp_enabled:
            try:
                _reader = _build()
            except Exception as e:  # outil facultatif : l'application marche sans lui
                log.warning("EDS-NLP indisponible, lexique seul : %s: %s", type(e).__name__, e)
    return _reader is not None


def load_in_background() -> None:
    threading.Thread(target=load, name="eds-nlp", daemon=True).start()


def reader() -> Reader | None:
    return _reader
