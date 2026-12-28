"""Importing a log from Strong, Hevy or FitNotes: log_import and log_import_row.

log_import is one import. log_import_row holds its entries only until they're saved: the job queue
moves them into log_entry in batches and deletes each one in the same transaction.

log_entry gets import_id (what undo deletes) and edited_at (so undo can say how many entries were
changed since). exercise gets from_app, the app a custom exercise was imported from because the
catalog doesn't have it: those are waiting for a review (python -m app.import_review), and
from_app_reviewed_at marks the ones turned down.

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0030"
down_revision: str | None = "0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "log_import",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("app_user.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("source", sa.String(8), nullable=False),
        sa.Column("status", sa.String(9), nullable=False, server_default="uploading"),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("saved", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("added", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("exercises", postgresql.JSONB(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("source IN ('strong', 'hevy', 'fitnotes')", name="log_import_source"),
        sa.CheckConstraint("status IN ('uploading', 'saving', 'done')", name="log_import_status"),
        sa.CheckConstraint(
            "added BETWEEN 0 AND saved AND saved <= total", name="log_import_counts"
        ),
    )
    op.create_table(
        "log_import_row",
        sa.Column(
            "import_id",
            sa.Integer(),
            sa.ForeignKey("log_import.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("position", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("entry", postgresql.JSONB(), nullable=False),
    )
    op.add_column(
        "log_entry",
        sa.Column("import_id", sa.Integer(), sa.ForeignKey("log_import.id", ondelete="SET NULL")),
    )
    op.add_column("log_entry", sa.Column("edited_at", sa.DateTime(timezone=True)))
    op.create_index(
        "log_entry_import",
        "log_entry",
        ["import_id"],
        postgresql_where=sa.text("import_id IS NOT NULL"),
    )
    op.add_column("exercise", sa.Column("from_app", sa.String(8)))
    op.add_column("exercise", sa.Column("from_app_reviewed_at", sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "exercise_from_app",
        "exercise",
        "from_app IS NULL OR (user_id IS NOT NULL AND from_app IN ('strong', 'hevy', 'fitnotes'))",
    )


def downgrade() -> None:
    op.drop_constraint("exercise_from_app", "exercise")
    op.drop_column("exercise", "from_app_reviewed_at")
    op.drop_column("exercise", "from_app")
    op.drop_index("log_entry_import", table_name="log_entry")
    op.drop_column("log_entry", "edited_at")
    op.drop_column("log_entry", "import_id")
    op.drop_table("log_import_row")
    op.drop_table("log_import")
