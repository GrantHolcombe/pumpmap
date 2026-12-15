"""Timed holds and carries: what an exercise's sets measure, reps (the default), time or distance.

exercise.measure says how a set is counted: reps (Bench Press), time (Plank: a hold in seconds)
or distance (Farmer's Carry: how far, in meters for kg entries and yards for lb ones). Cardio
exercises are measure 'time' too, but they keep logging one total time with no sets
(duration_seconds), as before. Holds and carries have a weight (0 for none) like any lift.

log_entry and log_set get seconds and distance next to reps; every set (and every quick entry)
has exactly one of the three. Body weight shares and assists only apply to rep exercises.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_KIND = (
    "(duration_seconds IS NULL AND weight IS NOT NULL AND reps IS NOT NULL AND sets IS NOT NULL)"
    " OR (duration_seconds BETWEEN 1 AND 86400 AND weight IS NULL AND reps IS NULL"
    " AND sets IS NULL)"
)
NEW_KIND = (
    "(duration_seconds IS NULL AND weight IS NOT NULL AND sets IS NOT NULL"
    " AND num_nonnulls(reps, seconds, distance) = 1)"
    " OR (duration_seconds BETWEEN 1 AND 86400"
    " AND num_nonnulls(weight, reps, sets, seconds, distance) = 0)"
)


def upgrade() -> None:
    op.add_column(
        "exercise",
        sa.Column("measure", sa.String(8), nullable=False, server_default="reps"),
    )
    op.execute("UPDATE exercise SET measure = 'time' WHERE muscle_group = 'Cardio'")
    op.create_check_constraint(
        "exercise_measure", "exercise", "measure IN ('reps', 'time', 'distance')"
    )
    op.create_check_constraint(
        "exercise_cardio_is_time", "exercise", "muscle_group <> 'Cardio' OR measure = 'time'"
    )
    op.create_check_constraint(
        "exercise_body_weight_needs_reps",
        "exercise",
        "measure = 'reps' OR (body_weight_pct IS NULL AND NOT assisted)",
    )

    for table in ("log_entry", "log_set"):
        op.add_column(table, sa.Column("seconds", sa.Integer()))
        op.add_column(table, sa.Column("distance", sa.Numeric(7, 2)))
        op.create_check_constraint(f"{table}_seconds", table, "seconds BETWEEN 1 AND 86400")
        op.create_check_constraint(f"{table}_distance", table, "distance > 0 AND distance <= 10000")

    op.drop_constraint("log_entry_lift_or_cardio", "log_entry", type_="check")
    op.create_check_constraint("log_entry_kind", "log_entry", NEW_KIND)

    op.alter_column("log_set", "reps", nullable=True)
    op.create_check_constraint(
        "log_set_amount", "log_set", "num_nonnulls(reps, seconds, distance) = 1"
    )


def downgrade() -> None:
    # Holds and carries can't be expressed without these columns, so they go.
    op.execute("DELETE FROM log_entry WHERE seconds IS NOT NULL OR distance IS NOT NULL")
    op.drop_constraint("log_set_amount", "log_set", type_="check")
    op.alter_column("log_set", "reps", nullable=False)

    op.drop_constraint("log_entry_kind", "log_entry", type_="check")
    op.create_check_constraint("log_entry_lift_or_cardio", "log_entry", OLD_KIND)

    for table in ("log_set", "log_entry"):
        op.drop_constraint(f"{table}_distance", table, type_="check")
        op.drop_constraint(f"{table}_seconds", table, type_="check")
        op.drop_column(table, "distance")
        op.drop_column(table, "seconds")

    op.drop_constraint("exercise_body_weight_needs_reps", "exercise", type_="check")
    op.drop_constraint("exercise_cardio_is_time", "exercise", type_="check")
    op.drop_constraint("exercise_measure", "exercise", type_="check")
    op.drop_column("exercise", "measure")
