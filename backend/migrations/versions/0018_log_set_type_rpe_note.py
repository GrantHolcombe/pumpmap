"""Set types, RPE and notes on per-set entries.

kind marks a set as a warm-up, drop set or set to failure (null: an ordinary working set).
Warm-ups are left out of records, est. 1RM and volume (the app does that math; the API leaves
them out of the entry's summary weight and reps). rpe is the rate of perceived exertion on the
reps-in-reserve scale (RPE 10 = no reps left, 8 = two left), 1 to 10 in half steps. note is a
short free-text note on that set.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("log_set", sa.Column("kind", sa.String(7)))
    op.add_column("log_set", sa.Column("rpe", sa.Numeric(3, 1)))
    op.add_column("log_set", sa.Column("note", sa.String(200)))
    op.create_check_constraint("log_set_kind", "log_set", "kind IN ('warmup', 'drop', 'failure')")
    op.create_check_constraint(
        "log_set_rpe", "log_set", "rpe BETWEEN 1 AND 10 AND rpe * 2 = floor(rpe * 2)"
    )


def downgrade() -> None:
    op.drop_constraint("log_set_rpe", "log_set", type_="check")
    op.drop_constraint("log_set_kind", "log_set", type_="check")
    op.drop_column("log_set", "note")
    op.drop_column("log_set", "rpe")
    op.drop_column("log_set", "kind")
