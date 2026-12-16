"""Muscles per exercise: primary and secondary, from free-exercise-db's list of 17.

exercise.primary_muscles and exercise.secondary_muscles are text arrays of muscle names
(abdominals, ..., triceps; see MUSCLES in app/schemas.py). Arrays, not an exercise_muscle table:
the list is short and fixed, every exercise read wants them, and they then come with the row
(no extra query, no join). Checks keep every name on the list and the two lists apart.

The catalog fills them from catalog/exercises.csv. Custom exercises start with none.
muscle_group stays and still drives the body map and summaries.

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Fixed here, not imported, so this migration means the same thing forever.
MUSCLES = (
    "abdominals",
    "abductors",
    "adductors",
    "biceps",
    "calves",
    "chest",
    "forearms",
    "glutes",
    "hamstrings",
    "lats",
    "lower back",
    "middle back",
    "neck",
    "quadriceps",
    "shoulders",
    "traps",
    "triceps",
)
ALLOWED = "ARRAY[" + ", ".join(f"'{m}'" for m in MUSCLES) + "]::varchar[]"


def upgrade() -> None:
    for column in ("primary_muscles", "secondary_muscles"):
        op.add_column(
            "exercise",
            sa.Column(
                column,
                postgresql.ARRAY(sa.String(20)),
                nullable=False,
                server_default=sa.text("'{}'"),
            ),
        )
        op.create_check_constraint(f"exercise_{column}", "exercise", f"{column} <@ {ALLOWED}")
    op.create_check_constraint(
        "exercise_muscles_apart", "exercise", "NOT (primary_muscles && secondary_muscles)"
    )


def downgrade() -> None:
    op.drop_constraint("exercise_muscles_apart", "exercise", type_="check")
    for column in ("secondary_muscles", "primary_muscles"):
        op.drop_constraint(f"exercise_{column}", "exercise", type_="check")
        op.drop_column("exercise", column)
