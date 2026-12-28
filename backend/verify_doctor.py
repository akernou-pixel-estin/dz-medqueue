"""Marque un médecin comme vérifié, après contrôle de son inscription à l'Ordre.

python verify_doctor.py                 liste les médecins à contrôler
python verify_doctor.py medecin@x.dz    marque celui-ci comme vérifié
"""

import sys
from datetime import UTC, datetime

from dotenv import load_dotenv
from sqlalchemy.orm import Session

from app.db import get_engine
from app.domain.enums import Role
from app.repositories import queries


def main() -> None:
    load_dotenv()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    with Session(get_engine()) as db:
        if len(sys.argv) < 2:
            for d in queries.doctors(db):
                if d.verified_at is None:
                    print(d.user.email, d.user.full_name, "n°", d.order_number, sep="  ")
            return
        user = queries.user_by_email(db, sys.argv[1].lower())
        if user is None or user.role is not Role.MEDECIN:
            sys.exit("Aucun médecin avec cet email.")
        user.staff.verified_at = datetime.now(UTC)
        db.commit()
        print(f"{user.full_name} : vérifié.")


if __name__ == "__main__":
    main()
