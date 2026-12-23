"""Sign out on every device: sign-in tokens issued before this moment stop working.

app_user.tokens_valid_after is null for almost everyone, which means every unexpired token is
good. Setting it to now (`python -m app.sign_out <email>`) signs out every device, and the person
can sign straight back in, which a "revoked" flag wouldn't allow.

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0027"
down_revision: str | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("app_user", sa.Column("tokens_valid_after", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("app_user", "tokens_valid_after")
