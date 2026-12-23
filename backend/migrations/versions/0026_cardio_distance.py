"""Cardio distance: how far a run, ride or row went, next to how long it took.

log_entry.cardio_distance is optional and only for cardio entries: one total, in km when the
entry's unit is kg and miles when it's lb. It's its own column because `distance` is a carry's,
per set, in meters or yards. Pace is worked out from the two, never stored.

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("log_entry", sa.Column("cardio_distance", sa.Numeric(6, 2)))
    op.create_check_constraint(
        "log_entry_cardio_distance",
        "log_entry",
        "cardio_distance IS NULL OR (cardio_distance > 0 AND cardio_distance <= 1000"
        " AND duration_seconds IS NOT NULL)",
    )


def downgrade() -> None:
    op.drop_constraint("log_entry_cardio_distance", "log_entry", type_="check")
    op.drop_column("log_entry", "cardio_distance")
