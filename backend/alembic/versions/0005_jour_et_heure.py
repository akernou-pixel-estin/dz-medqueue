"""Le patient choisit son jour et son heure : semaine du cabinet, ouvertures, heure prévue.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

TZ = sa.DateTime(timezone=True)
NEW = ("OUVERTURE_DEMANDE", "OUVERTURE_ACCEPTEE", "OUVERTURE_REFUSEE")
KINDS = (
    "TICKET_CREE HEURE_MODIFIEE MEDECIN_EN_RETARD PATIENT_SUIVANT_APPELE APPELE URGENCE_VALIDEE "
    "URGENCE_REFUSEE ABSENT JOURNEE_CLOTUREE ECHANGE_DEMANDE ECHANGE_POSSIBLE ECHANGE_CEDE "
    "ECHANGE_OBTENU ECHANGE_SANS_SUITE URGENCE_DEMANDE URGENCE_CEDE URGENCE_AVANCE "
    "URGENCE_DEVANT CABINET_URGENCE CABINET_ACCORD CABINET_REFUS CABINET_ECHANGE CABINET_ANNULE "
    "CABINET_EN_ROUTE CABINET_RETARD CABINET_MESSAGE CABINET_JOURNEE CABINET_SIGNAL "
    "LIEN_DEMANDE LIEN_ACCEPTE LIEN_REFUSE"
).split()


def _kinds(kinds) -> None:
    op.drop_constraint("ck_notif_kind", "notifications", type_="check")
    allowed = ", ".join(f"'{k}'" for k in kinds)
    op.create_check_constraint("ck_notif_kind", "notifications", f"kind IN ({allowed})")


def upgrade() -> None:
    op.create_table(
        "week_hours",
        sa.Column(
            "doctor_id", sa.Integer(), sa.ForeignKey("staff_profiles.user_id"), primary_key=True
        ),
        sa.Column("weekday", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("opens", sa.Time(), nullable=False),
        sa.Column("closes", sa.Time(), nullable=False),
        sa.Column("pause_at", sa.Time()),
        sa.Column("pause_minutes", sa.Integer()),
        sa.CheckConstraint("weekday IN (0, 1, 2, 3, 6)", name="ck_week_no_weekend"),
        sa.CheckConstraint("opens < closes", name="ck_week_hours"),
        sa.CheckConstraint("(pause_at IS NULL) = (pause_minutes IS NULL)", name="ck_week_pause"),
    )
    op.create_table(
        "day_exceptions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "doctor_id", sa.Integer(), sa.ForeignKey("staff_profiles.user_id"), nullable=False
        ),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("opens", sa.Time()),
        sa.Column("closes", sa.Time()),
        sa.Column("asked_by_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", TZ, nullable=False),
        sa.Column("answered_at", TZ),
        sa.UniqueConstraint("doctor_id", "day", name="uq_exception_per_day"),
        sa.CheckConstraint("kind IN ('OUVERTURE', 'FERMETURE')", name="ck_exception_kind"),
        sa.CheckConstraint(
            "status IN ('EN_ATTENTE', 'ACCEPTE', 'REFUSE')", name="ck_exception_status"
        ),
        sa.CheckConstraint(
            "(kind = 'OUVERTURE') = (opens IS NOT NULL AND closes IS NOT NULL AND opens < closes)",
            name="ck_exception_hours",
        ),
    )
    # Une journée peut être préparée à l'avance ; elle s'ouvre le matin même.
    op.add_column("consultation_days", sa.Column("opened_at", TZ))
    op.execute("UPDATE consultation_days SET opened_at = starts_at")
    op.drop_index("uq_day_open_per_doctor", "consultation_days")
    op.create_index(
        "uq_day_open_per_doctor",
        "consultation_days",
        ["doctor_id"],
        unique=True,
        postgresql_where=sa.text("closed_at IS NULL AND opened_at IS NOT NULL"),
    )
    op.create_index(
        "uq_day_per_doctor",
        "consultation_days",
        ["doctor_id", "day"],
        unique=True,
        postgresql_where=sa.text("closed_at IS NULL"),
    )
    op.add_column("tickets", sa.Column("planned_at", TZ))
    # Les files en cours gardent leur ordre ; les tickets finis gardent l'heure annoncée.
    op.execute(
        "UPDATE tickets SET planned_at = CASE WHEN state IN ('TERMINE', 'ABSENT') "
        "THEN initial_estimate_at ELSE d.starts_at + rank * interval '1 minute' END "
        "FROM consultation_days d WHERE d.id = tickets.day_id"
    )
    op.alter_column("tickets", "planned_at", nullable=False)
    _kinds([*KINDS, *NEW])


def downgrade() -> None:
    op.execute(f"DELETE FROM notifications WHERE kind IN {NEW}")
    _kinds(KINDS)
    op.drop_column("tickets", "planned_at")
    op.drop_index("uq_day_per_doctor", "consultation_days")
    op.drop_index("uq_day_open_per_doctor", "consultation_days")
    # L'ancien schéma ne connaît pas les journées préparées : elles sont closes, pas effacées.
    op.execute("UPDATE consultation_days SET closed_at = starts_at WHERE opened_at IS NULL")
    op.create_index(
        "uq_day_open_per_doctor",
        "consultation_days",
        ["doctor_id"],
        unique=True,
        postgresql_where=sa.text("closed_at IS NULL"),
    )
    op.drop_column("consultation_days", "opened_at")
    op.drop_table("day_exceptions")
    op.drop_table("week_hours")
