"""Body stats: body_stat (weight, body fat %, height over time) and consent on app_user.

Body measurements are consumer health data under Washington's My Health My Data Act and
similar laws, so they're opt-in: body_stats_consent_at and body_stats_consent_version record
when someone agreed and to which wording. Turning body stats off deletes every body_stat row and
clears both columns. Values are stored in the unit they were entered in (lb/kg, %, in/cm), like
log entries, so changing the display unit never rewrites history.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-08
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Each kind has its own units and a plausible range for an adult, so a typo can't chart as
# 1,800 lb.
KIND_UNIT_VALUE = (
    "(kind = 'weight' AND ((unit = 'lb' AND value BETWEEN 40 AND 1000)"
    " OR (unit = 'kg' AND value BETWEEN 18 AND 455)))"
    " OR (kind = 'body_fat' AND unit = '%' AND value BETWEEN 2 AND 70)"
    " OR (kind = 'height' AND ((unit = 'in' AND value BETWEEN 36 AND 96)"
    " OR (unit = 'cm' AND value BETWEEN 90 AND 245)))"
)


def upgrade() -> None:
    op.add_column("app_user", sa.Column("body_stats_consent_at", sa.DateTime(timezone=True)))
    op.add_column("app_user", sa.Column("body_stats_consent_version", sa.SmallInteger()))
    op.create_check_constraint(
        "app_user_body_stats_consent",
        "app_user",
        "(body_stats_consent_at IS NULL) = (body_stats_consent_version IS NULL)",
    )

    op.create_table(
        "body_stat",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("app_user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("value", sa.Numeric(6, 2), nullable=False),
        sa.Column("unit", sa.String(2), nullable=False),
        sa.Column("measured_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint("kind IN ('weight', 'body_fat', 'height')", name="body_stat_kind"),
        sa.CheckConstraint(KIND_UNIT_VALUE, name="body_stat_kind_unit_value"),
    )
    op.create_index("body_stat_user_kind_time", "body_stat", ["user_id", "kind", "measured_at"])


def downgrade() -> None:
    op.drop_index("body_stat_user_kind_time", table_name="body_stat")
    op.drop_table("body_stat")
    op.drop_constraint("app_user_body_stats_consent", "app_user", type_="check")
    op.drop_column("app_user", "body_stats_consent_version")
    op.drop_column("app_user", "body_stats_consent_at")
