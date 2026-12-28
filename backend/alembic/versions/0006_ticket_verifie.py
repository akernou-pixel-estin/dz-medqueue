"""Ticket vérifié à l'accueil : personne n'entre sans QR code ni pièce d'identité contrôlés.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("tickets", sa.Column("verified_by", sa.String(20), nullable=True))
    # Avant cette règle, l'accueil notait seulement l'arrivée : elle vaut contrôle.
    op.execute(
        "UPDATE tickets SET verified_at = COALESCE(arrived_at, called_at, started_at), "
        "verified_by = 'ACCUEIL' WHERE COALESCE(arrived_at, called_at, started_at) IS NOT NULL"
    )
    op.create_check_constraint(
        "ck_ticket_verified_by", "tickets", "verified_by IN ('QR_CODE', 'CARTE', 'ACCUEIL')"
    )
    op.create_check_constraint(
        "ck_ticket_verified_whole", "tickets", "(verified_at IS NULL) = (verified_by IS NULL)"
    )
    op.create_check_constraint(
        "ck_ticket_verified_first", "tickets", "started_at IS NULL OR verified_at IS NOT NULL"
    )


def downgrade() -> None:
    for name in ("first", "whole", "by"):
        op.drop_constraint(f"ck_ticket_verified_{name}", "tickets", type_="check")
    op.drop_column("tickets", "verified_by")
    op.drop_column("tickets", "verified_at")
