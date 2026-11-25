"""Store records, and type ids on last states

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-24

v2's last states are of v2's types, so they go; each plugin sets its state again when it
starts (§10). v2's plugin tables stayed for `shelter import-v2`.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "records",
        sa.Column("seq", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("connection_id", sa.String(length=64), nullable=False),
        sa.Column("collection", sa.String(length=64), nullable=False),
        sa.Column("id", sa.String(length=200), nullable=False),
        sa.Column("group", sa.String(length=200), nullable=True),
        sa.Column("at", sa.Float(), nullable=False),
        sa.Column("value", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("seq", name=op.f("pk_records")),
        sa.UniqueConstraint(
            "connection_id", "collection", "id", name=op.f("uq_records_connection_id")
        ),
    )
    with op.batch_alter_table("records", schema=None) as batch_op:
        batch_op.create_index(
            "ix_records_group", ["connection_id", "collection", "group", "at"], unique=False
        )
        batch_op.create_index("ix_records_at", ["connection_id", "collection", "at"], unique=False)

    op.execute("DELETE FROM last_states")
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.drop_column("type")
        batch_op.add_column(sa.Column("types", sa.JSON(), nullable=False))


def downgrade() -> None:
    op.execute("DELETE FROM last_states")
    with op.batch_alter_table("last_states", schema=None) as batch_op:
        batch_op.drop_column("types")
        batch_op.add_column(sa.Column("type", sa.String(length=130), nullable=False))

    with op.batch_alter_table("records", schema=None) as batch_op:
        batch_op.drop_index("ix_records_at")
        batch_op.drop_index("ix_records_group")

    op.drop_table("records")
