"""The entity's name and guest default on last states

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-24

The registry lists a restored entity while its connection is down (§4.4), so it needs the
entity's name and the plugin's guest default. States saved before have neither, so they
go; each plugin sets its state again when it starts.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("DELETE FROM last_states")
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.add_column(sa.Column("name", sa.String(length=200), nullable=False))
        batch_op.add_column(sa.Column("guests", sa.Boolean(), nullable=False))


def downgrade() -> None:
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.drop_column("guests")
        batch_op.drop_column("name")
