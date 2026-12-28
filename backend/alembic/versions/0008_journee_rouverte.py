"""Une journée fermée puis rouverte : ses patients sont prévenus.

Revision ID: 0008
Revises: 0007
"""

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

KINDS = (
    "TICKET_CREE HEURE_MODIFIEE MEDECIN_EN_RETARD PATIENT_SUIVANT_APPELE APPELE "
    "URGENCE_VALIDEE URGENCE_REFUSEE ABSENT JOURNEE_CLOTUREE ECHANGE_DEMANDE "
    "ECHANGE_POSSIBLE ECHANGE_CEDE ECHANGE_OBTENU ECHANGE_SANS_SUITE URGENCE_DEMANDE "
    "URGENCE_CEDE URGENCE_AVANCE URGENCE_DEVANT CABINET_URGENCE CABINET_ACCORD "
    "CABINET_REFUS CABINET_ECHANGE CABINET_ANNULE CABINET_EN_ROUTE CABINET_RETARD "
    "CABINET_MESSAGE CABINET_JOURNEE CABINET_SIGNAL LIEN_DEMANDE LIEN_ACCEPTE LIEN_REFUSE "
    "OUVERTURE_DEMANDE OUVERTURE_ACCEPTEE OUVERTURE_REFUSEE"
).split()


def _kinds(kinds) -> None:
    op.drop_constraint("ck_notif_kind", "notifications", type_="check")
    allowed = ", ".join(f"'{k}'" for k in kinds)
    op.create_check_constraint("ck_notif_kind", "notifications", f"kind IN ({allowed})")


def upgrade() -> None:
    _kinds([*KINDS, "JOURNEE_ROUVERTE"])


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE kind = 'JOURNEE_ROUVERTE'")
    _kinds(KINDS)
