"""Rest alerts on a locked phone (Web Push): push_subscription.

One row is one browser on one device that turned the alert on in Settings: the address its push
service gave it. The encryption keys that come with it aren't kept, because the alert carries no
content (see app/push.py). rest_id and rest_ends_at are the rest that device is counting down
right now, NULL when there is none: the delayed message carries the id, so one for a rest that
was cleared or extended finds nothing and is dropped.

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "push_subscription",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("app_user.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("endpoint", sa.String(1000), nullable=False, unique=True),
        sa.Column("rest_id", UUID(as_uuid=True), unique=True),
        sa.Column("rest_ends_at", sa.DateTime(timezone=True)),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.CheckConstraint(
            "(rest_id IS NULL) = (rest_ends_at IS NULL)", name="push_subscription_rest"
        ),
    )


def downgrade() -> None:
    op.drop_table("push_subscription")
