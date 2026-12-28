"""Symptômes choisis, date de naissance du patient, signal du médecin.

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TZ = sa.DateTime(timezone=True)
KIND = "CABINET_SIGNAL"


def _kinds(add: bool) -> None:
    """Reprend la liste de la migration 0003, avec ou sans le nouveau message."""
    kinds = [
        "TICKET_CREE",
        "HEURE_MODIFIEE",
        "MEDECIN_EN_RETARD",
        "PATIENT_SUIVANT_APPELE",
        "APPELE",
        "URGENCE_VALIDEE",
        "URGENCE_REFUSEE",
        "ABSENT",
        "JOURNEE_CLOTUREE",
        "ECHANGE_DEMANDE",
        "ECHANGE_POSSIBLE",
        "ECHANGE_CEDE",
        "ECHANGE_OBTENU",
        "ECHANGE_SANS_SUITE",
        "URGENCE_DEMANDE",
        "URGENCE_CEDE",
        "URGENCE_AVANCE",
        "URGENCE_DEVANT",
        "CABINET_URGENCE",
        "CABINET_ACCORD",
        "CABINET_REFUS",
        "CABINET_ECHANGE",
        "CABINET_ANNULE",
        "CABINET_EN_ROUTE",
        "CABINET_RETARD",
        "CABINET_MESSAGE",
        "CABINET_JOURNEE",
        "LIEN_DEMANDE",
        "LIEN_ACCEPTE",
        "LIEN_REFUSE",
    ]
    op.drop_constraint("ck_notif_kind", "notifications", type_="check")
    allowed = ", ".join(f"'{k}'" for k in [*kinds, *([KIND] if add else [])])
    op.create_check_constraint("ck_notif_kind", "notifications", f"kind IN ({allowed})")


def upgrade() -> None:
    op.add_column("patient_profiles", sa.Column("birth_date", sa.Date()))
    op.add_column("tickets", sa.Column("symptoms", sa.JSON(), nullable=False, server_default="[]"))
    op.alter_column("tickets", "symptoms", server_default=None)
    op.add_column("tickets", sa.Column("intensity", sa.String(32)))
    op.create_check_constraint(
        "ck_ticket_intensity", "tickets", "intensity IN ('LEGERE', 'MOYENNE', 'FORTE')"
    )
    op.add_column("consultation_days", sa.Column("signal", sa.String(32)))
    op.add_column("consultation_days", sa.Column("signal_at", TZ))
    op.create_check_constraint("ck_day_signal", "consultation_days", "signal IN ('FINI', 'PRET')")
    _kinds(add=True)


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind = '{KIND}'")
    _kinds(add=False)
    op.drop_constraint("ck_day_signal", "consultation_days", type_="check")
    op.drop_column("consultation_days", "signal_at")
    op.drop_column("consultation_days", "signal")
    op.drop_constraint("ck_ticket_intensity", "tickets", type_="check")
    op.drop_column("tickets", "intensity")
    op.drop_column("tickets", "symptoms")
    op.drop_column("patient_profiles", "birth_date")
