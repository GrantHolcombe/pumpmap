"""Beta testers can flag an exercise demo that needs review: demo_flag.

One row per person per exercise. view and build say what they were looking at (front, side or
three-quarter; the app's version), so a flag can be told apart from a fix that shipped later.
resolved_at is set once the fix ships (python -m app.demo_flags resolve), which clears the
tester's checkbox; flagging again reopens the same row.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0025"
down_revision: str | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "demo_flag",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("app_user.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "exercise_id",
            sa.Integer(),
            sa.ForeignKey("exercise.id", ondelete="CASCADE"),
            primary_key=True,
            index=True,
        ),
        sa.Column("note", sa.String(200)),
        sa.Column("view", sa.String(12), nullable=False),
        sa.Column("build", sa.String(12), nullable=False),
        sa.Column(
            "flagged_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("view IN ('front', 'side', 'threeQuarter')", name="demo_flag_view"),
    )


def downgrade() -> None:
    op.drop_table("demo_flag")
