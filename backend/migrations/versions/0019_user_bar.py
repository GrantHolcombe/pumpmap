"""Which barbell the plate calculator loads: standard (45 lb / 20 kg, the default), light
(35 lb / 15 kg) or training (25 lb / 10 kg).

A Settings choice saved on the account like body_shape, so it follows the user across devices.
Stored as a name, not a weight, so switching between lb and kg always reads the right bar.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-15
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "app_user",
        sa.Column("bar", sa.String(8), nullable=False, server_default="standard"),
    )
    op.create_check_constraint(
        "app_user_bar", "app_user", "bar IN ('standard', 'light', 'training')"
    )


def downgrade() -> None:
    op.drop_constraint("app_user_bar", "app_user", type_="check")
    op.drop_column("app_user", "bar")
