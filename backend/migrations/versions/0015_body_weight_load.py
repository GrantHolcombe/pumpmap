"""Bodyweight and assisted exercises: how much of the lifter's body weight an exercise moves.

body_weight_pct is the share of body weight a rep moves (100 for a pull-up or dip, 64 for a
push-up); NULL means the logged weight is the whole load, as before. assisted marks machines
where the logged weight is help, not load (Assisted Pull-Up): the load is the body weight share
minus the assist. Volume uses these with the lifter's weigh-ins; both are set from
catalog/exercises.csv by the catalog sync.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("exercise", sa.Column("body_weight_pct", sa.SmallInteger()))
    op.add_column(
        "exercise",
        sa.Column("assisted", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_check_constraint(
        "exercise_body_weight_pct",
        "exercise",
        "body_weight_pct IS NULL OR body_weight_pct BETWEEN 1 AND 100",
    )
    # An assist only makes sense against body weight.
    op.create_check_constraint(
        "exercise_assisted_needs_body_weight",
        "exercise",
        "NOT assisted OR body_weight_pct IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_constraint("exercise_assisted_needs_body_weight", "exercise", type_="check")
    op.drop_constraint("exercise_body_weight_pct", "exercise", type_="check")
    op.drop_column("exercise", "assisted")
    op.drop_column("exercise", "body_weight_pct")
