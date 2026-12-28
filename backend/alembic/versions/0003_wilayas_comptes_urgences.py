"""Wilayas, comptes du cabinet, urgence avec accord des patients, conditions du jour.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

TZ = sa.DateTime(timezone=True)
OLD_KINDS = [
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
]
NEW_KINDS = [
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


def _check(name: str, table: str, column: str, values: list[str]) -> None:
    allowed = ", ".join(f"'{v}'" for v in values)
    op.create_check_constraint(name, table, f"{column} IN ({allowed})")


def _kinds(values: list[str]) -> None:
    op.drop_constraint("ck_notif_kind", "notifications", type_="check")
    _check("ck_notif_kind", "notifications", "kind", values)


def upgrade() -> None:
    op.create_table(
        "wilayas",
        sa.Column("code", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("name_fr", sa.String(80), nullable=False, unique=True),
        sa.Column("name_ar", sa.String(80), nullable=False),
    )
    # Les communes déjà en base sont toutes de Béjaïa. Le reste vient de seed.py.
    op.execute("INSERT INTO wilayas (code, name_fr, name_ar) VALUES (6, 'Béjaïa', 'بجاية')")
    op.add_column("communes", sa.Column("wilaya_code", sa.Integer(), server_default="6"))
    op.alter_column("communes", "wilaya_code", nullable=False, server_default=None)
    op.create_foreign_key(
        "communes_wilaya_code_fkey", "communes", "wilayas", ["wilaya_code"], ["code"]
    )
    op.drop_constraint("communes_name_fr_key", "communes", type_="unique")
    op.create_unique_constraint("uq_commune_in_wilaya", "communes", ["wilaya_code", "name_fr"])

    op.add_column(
        "specialties",
        sa.Column("family", sa.String(20), nullable=False, server_default="GENERALE"),
    )
    op.alter_column("specialties", "family", server_default=None)

    op.add_column("users", sa.Column("password_at", TZ))
    op.alter_column("staff_profiles", "practice_id", nullable=True)
    op.add_column("staff_profiles", sa.Column("order_number", sa.String(30)))
    op.add_column("staff_profiles", sa.Column("verified_at", TZ))
    # Les comptes créés par l'équipe avant l'inscription en ligne sont vérifiés.
    op.execute("UPDATE staff_profiles SET verified_at = now()")

    op.create_table(
        "staff_links",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "secretary_id", sa.Integer(), sa.ForeignKey("staff_profiles.user_id"), nullable=False
        ),
        sa.Column(
            "doctor_id", sa.Integer(), sa.ForeignKey("staff_profiles.user_id"), nullable=False
        ),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("created_at", TZ, nullable=False),
        sa.Column("answered_at", TZ),
        sa.UniqueConstraint("secretary_id", "doctor_id", name="uq_staff_link"),
    )
    _check("ck_link_status", "staff_links", "status", ["EN_ATTENTE", "ACCEPTE", "REFUSE"])
    op.create_index("ix_staff_links_doctor_id", "staff_links", ["doctor_id"])
    # Une secrétaire garde les médecins de son cabinet.
    op.execute("""
        INSERT INTO staff_links (secretary_id, doctor_id, status, created_at, answered_at)
        SELECT s.user_id, d.user_id, 'ACCEPTE', now(), now()
        FROM staff_profiles s JOIN users su ON su.id = s.user_id AND su.role = 'SECRETAIRE'
        JOIN staff_profiles d ON d.practice_id = s.practice_id
        JOIN users du ON du.id = d.user_id AND du.role = 'MEDECIN'
        """)

    for column in (
        sa.Column("ends_at", TZ),
        sa.Column("pause_at", TZ),
        sa.Column("pause_minutes", sa.Integer()),
        sa.Column("seats", sa.Integer()),
        sa.Column("note", sa.String(200)),
        sa.Column("conditions", sa.JSON(), nullable=False, server_default="{}"),
    ):
        op.add_column("consultation_days", column)
    op.alter_column("consultation_days", "conditions", server_default=None)
    for name, rule in (
        ("ck_day_pause", "pause_minutes BETWEEN 5 AND 180"),
        ("ck_day_pause_whole", "(pause_at IS NULL) = (pause_minutes IS NULL)"),
        ("ck_day_seats", "seats BETWEEN 1 AND 200"),
    ):
        op.create_check_constraint(name, "consultation_days", rule)

    op.add_column(
        "tickets", sa.Column("priority", sa.Boolean(), nullable=False, server_default="false")
    )
    op.alter_column("tickets", "priority", server_default=None)
    # Une urgence validée avant cette règle passait en tête : elle y reste.
    op.execute("UPDATE tickets SET priority = true WHERE urgency = 'VALIDEE'")

    op.add_column(
        "exchanges", sa.Column("kind", sa.String(32), nullable=False, server_default="ECHANGE")
    )
    op.alter_column("exchanges", "kind", server_default=None)
    _check("ck_exchange_kind", "exchanges", "kind", ["ECHANGE", "URGENCE"])
    op.add_column("exchanges", sa.Column("recorded_by_id", sa.Integer(), sa.ForeignKey("users.id")))
    op.drop_constraint("exchanges_giver_id_key", "exchanges", type_="unique")
    op.drop_index("uq_exchange_pending_receiver", "exchanges")
    op.create_index(
        "uq_exchange_pending_receiver",
        "exchanges",
        ["receiver_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PROPOSE' AND kind = 'ECHANGE'"),
    )
    op.create_index(
        "uq_exchange_giver_once",
        "exchanges",
        ["giver_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'ECHANGE'"),
    )
    op.create_unique_constraint(
        "uq_exchange_pair", "exchanges", ["giver_id", "receiver_id", "kind"]
    )

    op.alter_column("notifications", "ticket_id", nullable=True)
    _kinds(OLD_KINDS + NEW_KINDS)
    op.add_column("weather_snapshots", sa.Column("code", sa.Integer()))
    op.add_column("weather_snapshots", sa.Column("temperature", sa.Float()))
    op.add_column("weather_snapshots", sa.Column("wind_kmh", sa.Float()))


def downgrade() -> None:
    """Perd les comptes sans cabinet et les communes hors Béjaïa : seulement hors production."""
    for column in ("wind_kmh", "temperature", "code"):
        op.drop_column("weather_snapshots", column)
    kinds = ", ".join(f"'{k}'" for k in NEW_KINDS)
    op.execute(f"DELETE FROM notifications WHERE kind IN ({kinds}) OR ticket_id IS NULL")
    _kinds(OLD_KINDS)
    op.alter_column("notifications", "ticket_id", nullable=False)

    op.execute("DELETE FROM exchanges WHERE kind = 'URGENCE'")
    op.drop_constraint("uq_exchange_pair", "exchanges", type_="unique")
    op.drop_index("uq_exchange_giver_once", "exchanges")
    op.drop_index("uq_exchange_pending_receiver", "exchanges")
    op.create_index(
        "uq_exchange_pending_receiver",
        "exchanges",
        ["receiver_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PROPOSE'"),
    )
    op.create_unique_constraint("exchanges_giver_id_key", "exchanges", ["giver_id"])
    op.drop_column("exchanges", "recorded_by_id")
    op.drop_column("exchanges", "kind")
    op.drop_column("tickets", "priority")

    for name in ("ck_day_seats", "ck_day_pause_whole", "ck_day_pause"):
        op.drop_constraint(name, "consultation_days", type_="check")
    for column in ("conditions", "note", "seats", "pause_minutes", "pause_at", "ends_at"):
        op.drop_column("consultation_days", column)

    op.drop_table("staff_links")
    op.drop_column("staff_profiles", "verified_at")
    op.drop_column("staff_profiles", "order_number")
    op.alter_column("staff_profiles", "practice_id", nullable=False)
    op.drop_column("users", "password_at")
    op.drop_column("specialties", "family")

    op.drop_constraint("uq_commune_in_wilaya", "communes", type_="unique")
    op.create_unique_constraint("communes_name_fr_key", "communes", ["name_fr"])
    op.drop_constraint("communes_wilaya_code_fkey", "communes", type_="foreignkey")
    op.drop_column("communes", "wilaya_code")
    op.drop_table("wilayas")
