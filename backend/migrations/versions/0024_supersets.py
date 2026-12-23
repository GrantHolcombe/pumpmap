"""Supersets: exercises in a routine done in turns, a set of each per round.

routine_exercise.superset numbers the supersets within a routine (NULL = done on its own) and
rounds is how many times round; every row of one superset has the same two values.

A superset's sets are logged one round at a time but kept as one entry per exercise:
log_entry.superset says which superset of the run (workout_id) the entry is growing for, and
log_set.client_id is the id the app picked for the round, so a retry from the offline queue
doesn't add the set twice (as log_entry.client_id does for a whole entry).

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "0024"
down_revision: str | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("routine_exercise", sa.Column("superset", sa.SmallInteger()))
    op.add_column("routine_exercise", sa.Column("rounds", sa.SmallInteger()))
    op.create_check_constraint(
        "routine_exercise_superset",
        "routine_exercise",
        "(superset IS NULL) = (rounds IS NULL)"
        " AND superset BETWEEN 1 AND 25 AND rounds BETWEEN 1 AND 20",
    )
    op.add_column("log_entry", sa.Column("superset", sa.SmallInteger()))
    op.add_column("log_set", sa.Column("client_id", UUID(as_uuid=True)))
    op.create_index(
        "log_set_client_id",
        "log_set",
        ["client_id"],
        postgresql_where=sa.text("client_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("log_set_client_id", table_name="log_set")
    op.drop_column("log_set", "client_id")
    op.drop_column("log_entry", "superset")
    op.drop_constraint("routine_exercise_superset", "routine_exercise", type_="check")
    op.drop_column("routine_exercise", "rounds")
    op.drop_column("routine_exercise", "superset")
