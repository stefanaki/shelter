"""The hub's tables. Times are Unix epoch seconds, as in the state store."""

from pydantic import JsonValue
from sqlalchemy import JSON, Boolean, Float, Integer, MetaData, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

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
    """One configured connection of a plugin, its secrets included (D8)."""

    __tablename__ = "connections"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    plugin: Mapped[str] = mapped_column(String(64), index=True)
    enabled: Mapped[bool] = mapped_column(Boolean)
    settings: Mapped[dict[str, JsonValue]] = mapped_column(JSON)
    # Local entity id -> guest visibility the owner chose over the plugin's default (D10).
    guests: Mapped[dict[str, bool]] = mapped_column(JSON)
    created_at: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[float] = mapped_column(Float)


class ConnectionKVRow(Base):
    """A connection's `store`."""

    __tablename__ = "connection_kv"
    connection_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    key: Mapped[str] = mapped_column(String(200), primary_key=True)
    value: Mapped[JsonValue] = mapped_column(JSON)


class LastStateRow(Base):
    """An entity's last live value, restored after a restart."""

    __tablename__ = "last_states"
    entity_id: Mapped[str] = mapped_column(String(200), primary_key=True)
    type: Mapped[str] = mapped_column(String(130))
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


class AutomationRow(Base):
    """A saved automation of the `automation` plugin; one without triggers is a scene (D14).
    The id is its entity's local id."""

    __tablename__ = "automations"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    enabled: Mapped[bool] = mapped_column(Boolean)
    triggers: Mapped[list[JsonValue]] = mapped_column(JSON)
    conditions: Mapped[list[JsonValue]] = mapped_column(JSON)
    steps: Mapped[list[JsonValue]] = mapped_column(JSON)
    created_at: Mapped[float] = mapped_column(Float)
    updated_at: Mapped[float] = mapped_column(Float)


class AutomationRunRow(Base):
    """One run of an automation: why, when, and each step's result."""

    __tablename__ = "automation_runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    automation: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(100))
    cause: Mapped[str] = mapped_column(String(300))
    started_at: Mapped[float] = mapped_column(Float, index=True)
    duration: Mapped[float] = mapped_column(Float)
    outcome: Mapped[str] = mapped_column(String(16))
    steps: Mapped[list[JsonValue]] = mapped_column(JSON)


class AgentSessionRow(Base):
    """A conversation with the agent. A client has one current session at a time."""

    __tablename__ = "agent_sessions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    client_id: Mapped[str] = mapped_column(String(32), index=True)
    created_at: Mapped[float] = mapped_column(Float)
    last_at: Mapped[float] = mapped_column(Float)


class AgentRunRow(Base):
    """One request to the agent and everything it did."""

    __tablename__ = "agent_runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    session_id: Mapped[str] = mapped_column(String(32), index=True)
    client_id: Mapped[str] = mapped_column(String(32))
    role: Mapped[str] = mapped_column(String(16))
    model: Mapped[str] = mapped_column(String(200))
    started_at: Mapped[float] = mapped_column(Float, index=True)
    duration: Mapped[float] = mapped_column(Float)
    outcome: Mapped[str] = mapped_column(String(16))
    error: Mapped[str] = mapped_column(Text)
    spoken: Mapped[bool] = mapped_column(Boolean)
    request: Mapped[str] = mapped_column(Text)
    reply: Mapped[str] = mapped_column(Text)
    messages: Mapped[list[JsonValue]] = mapped_column(JSON)
    steps: Mapped[list[JsonValue]] = mapped_column(JSON)
    shown: Mapped[list[JsonValue]] = mapped_column(JSON)
    input_tokens: Mapped[int] = mapped_column(Integer)
    output_tokens: Mapped[int] = mapped_column(Integer)


class AgentFactRow(Base):
    """Something an owner asked the agent to remember."""

    __tablename__ = "agent_facts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    text: Mapped[str] = mapped_column(String(300))
    created_at: Mapped[float] = mapped_column(Float)
    run_id: Mapped[str | None] = mapped_column(String(32))


class PushSubscriptionRow(Base):
    """A browser's Web Push subscription, kept by the `notify` plugin. The id is the SHA-256
    of the endpoint."""

    __tablename__ = "push_subscriptions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    client_id: Mapped[str] = mapped_column(String(32), index=True)
    endpoint: Mapped[str] = mapped_column(Text)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[float] = mapped_column(Float)
