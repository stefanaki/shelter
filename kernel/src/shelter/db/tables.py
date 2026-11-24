"""The hub's tables. Times are Unix epoch seconds."""

from alembic.runtime.environment import NameFilterType
from pydantic import JsonValue
from sqlalchemy import (
    JSON,
    Boolean,
    Float,
    Index,
    Integer,
    MetaData,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.sql.schema import SchemaItem

# v2's plugin tables. `shelter import-v2` copies them into the store (§10); until then they
# stay in the database, unmapped here.
V2_TABLES = frozenset(
    {
        "automations",
        "automation_runs",
        "agent_sessions",
        "agent_runs",
        "agent_facts",
        "push_subscriptions",
    }
)

# Stable constraint names, so SQLite batch migrations can refer to them.
NAMING = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING)


class ConnectionRow(Base):
    """One connection of a plugin with its settings, secrets included."""

    __tablename__ = "connections"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    plugin: Mapped[str] = mapped_column(String(64), index=True)
    enabled: Mapped[bool] = mapped_column(Boolean)
    settings: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    # Local entity id -> guest visibility the owner chose over the plugin's default.
    guests: Mapped[dict[str, bool]] = mapped_column(JSON)
    created_at: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[float] = mapped_column(Float)


class ConnectionKVRow(Base):
    """A key of a connection's store."""

    __tablename__ = "connection_kv"
    connection_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    value: Mapped[JsonValue] = mapped_column(JSON)


class LastStateRow(Base):
    """An entity's last live value, restored after a restart."""

    __tablename__ = "last_states"
    entity_id: Mapped[str] = mapped_column(String(200), primary_key=True)
    # The entity's type ids, most specific first, so a saved call is checked while its
    # connection is down.
    types: Mapped[list[str]] = mapped_column(JSON)
    value: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    at: Mapped[float] = mapped_column(Float)


class ClientRow(Base):
    """A paired client (TV, phone, CLI). The token is stored hashed."""

    __tablename__ = "clients"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    role: Mapped[str] = mapped_column(String(16))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    created_at: Mapped[float] = mapped_column(Float)
    last_seen_at: Mapped[float | None] = mapped_column(Float)
    revoked_at: Mapped[float | None] = mapped_column(Float)


class RecordRow(Base):
    """A record of a collection in a connection's store."""

    __tablename__ = "records"
    __table_args__ = (
        UniqueConstraint("connection_id", "collection", "id"),
        Index("ix_records_group", "connection_id", "collection", "group", "at"),
        Index("ix_records_at", "connection_id", "collection", "at"),
    )
    # Orders records with the same `at` by when they were added.
    seq: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    connection_id: Mapped[str] = mapped_column(String(64))
    collection: Mapped[str] = mapped_column(String(64))
    id: Mapped[str] = mapped_column(String(200))
    group: Mapped[str | None] = mapped_column(String(200))
    at: Mapped[float] = mapped_column(Float)
    value: Mapped[dict[str, JsonValue]] = mapped_column(JSON)


def in_kernel_schema(
    item: SchemaItem,
    name: str | None,
    type_: NameFilterType,
    reflected: bool,
    compare_to: SchemaItem | None,
) -> bool:
    """Alembic's `include_object`: leaves v2's tables out of autogenerate."""
    return not (type_ == "table" and name in V2_TABLES)
