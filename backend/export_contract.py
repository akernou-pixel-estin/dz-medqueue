"""Écrit le contrat d'API lu par le frontend : python export_contract.py"""

from pathlib import Path

import yaml

from app.main import app

CONTRACT = Path(__file__).parent.parent / "docs" / "api" / "API_CONTRACT.yaml"


def render() -> str:
    return yaml.safe_dump(app.openapi(), allow_unicode=True, sort_keys=False, width=100)


if __name__ == "__main__":
    CONTRACT.write_text(render(), encoding="utf-8", newline="\n")
    print(f"Contrat écrit : {len(app.openapi()['paths'])} routes")
