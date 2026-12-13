"""When an entity was last seen, on last states

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-12

Hubs that ran an earlier build applied it, so the history keeps it for them to upgrade;
nothing reads the column, and 0010 drops it.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.add_column(sa.Column("last_seen", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.drop_column("last_seen")
