"""Drop v2's plugin tables

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-25

`shelter import-v2` copied them into the store and emptied them first (§10); it was removed
after the cutover, and commit 08318ea has it. A table that still holds rows stops the
migration, so the hub never drops v2's data unread.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from shelter_core import ConfigError

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

V2_TABLES = (
    "automations",
    "automation_runs",
    "agent_sessions",
    "agent_runs",
    "agent_facts",
    "push_subscriptions",
)


def upgrade() -> None:
    connection = op.get_bind()
    for table in V2_TABLES:
        if connection.execute(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})")).scalar():
            raise ConfigError(
                f"v2's table {table} holds data: import it first with `shelter import-v2` "
                "at commit 08318ea"
            )
    for table in V2_TABLES:
        op.drop_table(table)


def downgrade() -> None:
    raise NotImplementedError("v2's tables come back only from a backup")
