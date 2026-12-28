"""Gravité, échanges de place, fichiers joints, photo, nom séparé, position des cabinets.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

from app.models import FULL_NAME

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

TZ = sa.DateTime(timezone=True)
KINDS = [
    "TICKET_CREE",
    "HEURE_MODIFIEE",
    "MEDECIN_EN_RETARD",
    "PATIENT_SUIVANT_APPELE",
    "APPELE",
    "URGENCE_VALIDEE",
    "URGENCE_REFUSEE",
    "ABSENT",
    "JOURNEE_CLOTUREE",
]
EXCHANGE_KINDS = [
    "ECHANGE_DEMANDE",
    "ECHANGE_POSSIBLE",
    "ECHANGE_CEDE",
    "ECHANGE_OBTENU",
    "ECHANGE_SANS_SUITE",
]


def _kinds(values: list[str]) -> None:
    op.drop_constraint("ck_notif_kind", "notifications", type_="check")
    allowed = ", ".join(f"'{v}'" for v in values)
    op.create_check_constraint("ck_notif_kind", "notifications", f"kind IN ({allowed})")


def upgrade() -> None:
    op.add_column("practices", sa.Column("phone", sa.String(20)))
    op.add_column("practices", sa.Column("latitude", sa.Float()))
    op.add_column("practices", sa.Column("longitude", sa.Float()))

    # « Dr Amel Benali » devient prénom « Amel », nom « Benali ».
    op.add_column("users", sa.Column("first_name", sa.String(60)))
    op.add_column("users", sa.Column("last_name", sa.String(60)))
    op.execute("""
        WITH plain AS (SELECT id, trim(regexp_replace(full_name, '^Dr\\s+', '')) AS n FROM users)
        UPDATE users u SET
            first_name = left(split_part(p.n, ' ', 1), 60),
            last_name = left(trim(substr(p.n, length(split_part(p.n, ' ', 1)) + 1)), 60)
        FROM plain p WHERE p.id = u.id
        """)
    op.alter_column("users", "first_name", nullable=False)
    op.alter_column("users", "last_name", nullable=False)
    op.drop_column("users", "full_name")
    op.add_column(
        "users",
        sa.Column(
            "full_name", sa.String(130), sa.Computed(FULL_NAME, persisted=True), nullable=False
        ),
    )
    op.add_column("users", sa.Column("photo_at", TZ))
    op.create_table(
        "user_photos",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("media_type", sa.String(40), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
    )

    op.add_column("tickets", sa.Column("rank", sa.Integer()))
    op.execute("UPDATE tickets SET rank = number")
    op.alter_column("tickets", "rank", nullable=False)
    op.alter_column("tickets", "urgency_note", new_column_name="description", type_=sa.String(500))
    # Le véhicule se dit à chaque ticket : il peut changer d'une visite à l'autre.
    op.add_column("tickets", sa.Column("has_vehicle", sa.Boolean()))
    op.execute(
        "UPDATE tickets t SET has_vehicle = p.has_vehicle "
        "FROM patient_profiles p WHERE p.user_id = t.patient_id"
    )
    op.drop_column("patient_profiles", "has_vehicle")

    op.create_table(
        "ticket_files",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ticket_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("media_type", sa.String(40), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("created_at", TZ, nullable=False),
    )
    op.create_index("ix_ticket_files_ticket_id", "ticket_files", ["ticket_id"])

    op.create_table(
        "exchanges",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("day_id", sa.Integer(), sa.ForeignKey("consultation_days.id"), nullable=False),
        sa.Column(
            "giver_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False, unique=True
        ),
        sa.Column("receiver_id", sa.Integer(), sa.ForeignKey("tickets.id"), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "PROPOSE",
                "ACCEPTE",
                "REFUSE",
                "SANS_REPONSE",
                "ANNULE",
                name="ck_exchange_status",
                native_enum=False,
                create_constraint=True,
                length=32,
            ),
            nullable=False,
        ),
        sa.Column("created_at", TZ, nullable=False),
        sa.Column("expires_at", TZ, nullable=False),
        sa.Column("answered_at", TZ),
        sa.CheckConstraint("giver_id <> receiver_id", name="ck_exchange_two_tickets"),
    )
    op.create_index("ix_exchanges_day_id", "exchanges", ["day_id"])
    op.create_index(
        "uq_exchange_pending_receiver",
        "exchanges",
        ["receiver_id"],
        unique=True,
        postgresql_where=sa.text("status = 'PROPOSE'"),
    )
    _kinds(KINDS + EXCHANGE_KINDS)


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE kind LIKE 'ECHANGE_%'")
    _kinds(KINDS)
    op.drop_table("exchanges")
    op.drop_table("ticket_files")

    op.add_column("patient_profiles", sa.Column("has_vehicle", sa.Boolean()))
    op.drop_column("tickets", "has_vehicle")
    op.execute("UPDATE tickets SET description = left(description, 200)")
    op.alter_column("tickets", "description", new_column_name="urgency_note", type_=sa.String(200))
    op.drop_column("tickets", "rank")

    op.drop_table("user_photos")
    op.drop_column("users", "photo_at")
    op.add_column("users", sa.Column("old_name", sa.String(120)))
    op.execute("UPDATE users SET old_name = left(full_name, 120)")
    op.drop_column("users", "full_name")
    op.alter_column("users", "old_name", new_column_name="full_name", nullable=False)
    op.drop_column("users", "first_name")
    op.drop_column("users", "last_name")
    for name in ("phone", "latitude", "longitude"):
        op.drop_column("practices", name)
