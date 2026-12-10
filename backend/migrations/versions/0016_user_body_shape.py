"""Which figure the Acute load body map is drawn on: broader shoulders (the default) or wider hips.

A display preference picked in Settings > Body map figure, saved on the account like log_mode so
it follows the user across devices. Nothing else reads it.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "app_user",
        sa.Column("body_shape", sa.String(9), nullable=False, server_default="shoulders"),
    )
    op.create_check_constraint(
        "app_user_body_shape", "app_user", "body_shape IN ('shoulders', 'hips')"
    )


def downgrade() -> None:
    op.drop_constraint("app_user_body_shape", "app_user", type_="check")
    op.drop_column("app_user", "body_shape")
