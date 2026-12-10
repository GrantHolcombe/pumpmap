"""Sharing routines by link: routine_share, and where a received routine came from.

A routine_share row is one link (pumpmap.app/r/<token>). `copies` counts how often it was added;
who added it isn't recorded for the sharer. A copy keeps `routine.from_share_id` so adding the
same link twice finds the first copy. That goes NULL if the link's routine (or its owner's
account) is deleted, so `routine.received` separately remembers that the routine came from a
link, which is what lets a Free account start it.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017"
down_revision: str | None = "0016"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "routine_share",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "routine_id",
            sa.Integer(),
            sa.ForeignKey("routine.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token", sa.String(32), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("copies", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("token", name="routine_share_token"),
    )
    op.create_index("routine_share_routine", "routine_share", ["routine_id"])
    op.add_column("routine", sa.Column("from_share_id", sa.Integer()))
    op.create_foreign_key(
        "routine_from_share",
        "routine",
        "routine_share",
        ["from_share_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "routine",
        sa.Column("received", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    # One copy of a link per person; also the lookup behind "You already have this".
    op.create_index(
        "routine_user_share",
        "routine",
        ["from_share_id", "user_id"],
        unique=True,
        postgresql_where=sa.text("from_share_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("routine_user_share", table_name="routine")
    op.drop_column("routine", "received")
    op.drop_constraint("routine_from_share", "routine", type_="foreignkey")
    op.drop_column("routine", "from_share_id")
    op.drop_index("routine_share_routine", table_name="routine_share")
    op.drop_table("routine_share")
