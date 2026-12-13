"""Drop last states' last_seen, which nothing reads

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-13
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.drop_column("last_seen")


def downgrade() -> None:
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.add_column(sa.Column("last_seen", sa.Float(), nullable=True))
