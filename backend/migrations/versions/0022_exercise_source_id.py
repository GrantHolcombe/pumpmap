"""Catalog exercises from free-exercise-db: the dataset's id, and whether the import added it.

exercise.source_id is the free-exercise-db id ("Barbell_Bench_Press_-_Medium_Grip") of the
entry a catalog row came from or was matched to, so later work (aliases, instructions, demos)
can link back. NULL for our own exercises without a match and for custom exercises. Unique
among the rows that have one: one dataset entry is one catalog exercise.

exercise.imported is true for rows the import added, false for our own (matched or not) and for
custom exercises; search ranks our own before imported ones on the same match.

The catalog fills it from catalog/exercises.csv.

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("exercise", sa.Column("source_id", sa.String(80)))
    op.add_column(
        "exercise",
        sa.Column("imported", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(
        "exercise_source_id",
        "exercise",
        ["source_id"],
        unique=True,
        postgresql_where=sa.text("source_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("exercise_source_id", table_name="exercise")
    op.drop_column("exercise", "imported")
    op.drop_column("exercise", "source_id")
