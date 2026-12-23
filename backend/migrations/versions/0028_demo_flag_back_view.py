"""Demo flags from the back view: demos can now be seen from behind too.

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-23
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0028"
down_revision: str | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("demo_flag_view", "demo_flag", type_="check")
    op.create_check_constraint(
        "demo_flag_view", "demo_flag", "view IN ('front', 'side', 'back', 'threeQuarter')"
    )


def downgrade() -> None:
    # The old check has no word for it; the nearest of its views keeps the flag and its note.
    op.execute("UPDATE demo_flag SET view = 'threeQuarter' WHERE view = 'back'")
    op.drop_constraint("demo_flag_view", "demo_flag", type_="check")
    op.create_check_constraint(
        "demo_flag_view", "demo_flag", "view IN ('front', 'side', 'threeQuarter')"
    )
