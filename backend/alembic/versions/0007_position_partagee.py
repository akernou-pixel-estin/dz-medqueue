"""Position partagée par le patient : la dernière distance au cabinet et son heure.

Revision ID: 0007
Revises: 0006
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("gps_km", sa.Float(), nullable=True))
    op.add_column("tickets", sa.Column("gps_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_ticket_gps_whole", "tickets", "(gps_km IS NULL) = (gps_at IS NULL)"
    )
    op.create_check_constraint("ck_ticket_gps_km", "tickets", "gps_km >= 0")


def downgrade() -> None:
    for name in ("km", "whole"):
        op.drop_constraint(f"ck_ticket_gps_{name}", "tickets", type_="check")
    op.drop_column("tickets", "gps_at")
    op.drop_column("tickets", "gps_km")
