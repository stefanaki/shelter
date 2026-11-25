"""v2's plugin tables as records of the store's collections (§4.6), in the shapes the
automation, agent and notify plugins keep."""

from collections.abc import Sequence
from dataclasses import dataclass, field

from pydantic import BaseModel, ConfigDict, Json, JsonValue
from shelter_core import Call
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from shelter.import_v2.steps import Dropped, Steps, Unmapped, entity_id

type Table = dict[str, JsonValue]

V2_TABLES = (
    "automations",
    "automation_runs",
    "agent_sessions",
    "agent_runs",
    "agent_facts",
    "push_subscriptions",
)


@dataclass(frozen=True, slots=True)
class Record:
    connection: str
    collection: str
    id: str
    group: str | None
    at: float
    value: Table


@dataclass(slots=True)
class Copied:
    records: list[Record] = field(default_factory=list[Record])
    # What the person reads: a step or an automation left out, and why.
    dropped: list[str] = field(default_factory=list[str])
    # What stops the import until the person changes it in v2.
    problems: list[str] = field(default_factory=list[str])


class _Row(BaseModel):
    model_config = ConfigDict(frozen=True)


class _Automation(_Row):
    id: str
    name: str
    enabled: bool
    triggers: Json[list[Table]]
    conditions: Json[list[Table]]
    steps: Json[list[Table]]
    created_at: float


class _AutomationRun(_Row):
    id: str
    automation: str
    name: str
    cause: str
    started_at: float
    duration: float
    outcome: str
    steps: Json[list[Table]]


class _Session(_Row):
    id: str
    client_id: str
    created_at: float
    last_at: float


class _AgentRun(_Row):
    id: str
    session_id: str
    client_id: str
    role: str
    model: str
    started_at: float
    duration: float
    outcome: str
    error: str
    spoken: bool
    request: str
    reply: str
    messages: Json[list[JsonValue]]
    steps: Json[list[Table]]
    shown: Json[list[JsonValue]]
    input_tokens: int
    output_tokens: int


class _Fact(_Row):
    id: int
    text: str
    created_at: float
    run_id: str | None


class _Subscription(_Row):
    id: str
    client_id: str
    endpoint: str
    p256dh: str
    auth: str
    created_at: float


async def _rows[R: _Row](session: AsyncSession, model: type[R], query: str) -> list[R]:
    result = await session.execute(text(query))
    return [model.model_validate(dict(row)) for row in result.mappings()]


async def copy_tables(session: AsyncSession, steps: Steps) -> Copied:
    copied = Copied()
    await _automations(session, steps, copied)
    await _agent(session, steps, copied)
    for sub in await _rows(
        session, _Subscription, "SELECT * FROM push_subscriptions ORDER BY created_at, id"
    ):
        value: Table = {
            "id": sub.id,
            "client": sub.client_id,
            "endpoint": sub.endpoint,
            "p256dh": sub.p256dh,
            "auth": sub.auth,
        }
        copied.records.append(
            Record("notify", "subscriptions", sub.id, sub.client_id, sub.created_at, value)
        )
    return copied


async def _automations(session: AsyncSession, steps: Steps, copied: Copied) -> None:
    kept: set[str] = set()
    for automation in await _rows(
        session, _Automation, "SELECT * FROM automations ORDER BY created_at, id"
    ):
        calls = _automation_steps(automation, steps, copied)
        if not calls:
            copied.dropped.append(
                f"automation {automation.id} ({automation.name}): no step is left, so it goes"
            )
            continue
        kept.add(automation.id)
        value: Table = {
            "id": automation.id,
            "name": automation.name,
            "enabled": automation.enabled,
            "triggers": _with_entities(automation.triggers),
            "conditions": _with_entities(automation.conditions),
            "steps": calls,
        }
        copied.records.append(
            Record("automation", "automations", automation.id, None, automation.created_at, value)
        )
    for run in await _rows(
        session, _AutomationRun, "SELECT * FROM automation_runs ORDER BY started_at, id"
    ):
        if run.automation not in kept:
            continue
        value = {
            "id": run.id,
            "automation": f"automation.{run.automation}",
            "name": run.name,
            "cause": run.cause,
            "started_at": run.started_at,
            "duration": run.duration,
            "outcome": run.outcome,
            "steps": [_run_step(step, steps) for step in run.steps],
        }
        copied.records.append(
            Record("automation", "runs", run.id, run.automation, run.started_at, value)
        )


def _automation_steps(automation: _Automation, steps: Steps, copied: Copied) -> list[JsonValue]:
    calls: list[JsonValue] = []
    called = False
    for number, step in enumerate(automation.steps, start=1):
        if "delay" in step:
            calls.append(step)
            continue
        op, args = step.get("op"), step.get("args", {})
        if not isinstance(op, str) or not isinstance(args, dict):
            copied.problems.append(
                f"automation {automation.id} ({automation.name}), step {number}: "
                "it is neither a call nor a wait"
            )
            continue
        mapped = steps.call(op, args)
        where = f"automation {automation.id} ({automation.name}), step {number} {op}"
        match mapped:
            case Call():
                calls.append(mapped.model_dump(mode="json"))
                called = True
            case Dropped(reason=reason):
                copied.dropped.append(f"{where}: {reason}")
            case Unmapped(reason=reason):
                copied.problems.append(f"{where}: {reason}")
    # Waits alone wait for nothing.
    return calls if called else []


def _with_entities(items: Sequence[Table]) -> list[JsonValue]:
    """Triggers or conditions, a v2 screen's entity id as v3's."""
    renamed: list[JsonValue] = []
    for item in items:
        entity = item.get("entity")
        renamed.append({**item, "entity": entity_id(entity)} if isinstance(entity, str) else item)
    return renamed


def _run_step(step: Table, steps: Steps) -> JsonValue:
    """A step's result in a past run. One that maps to no call keeps what v2 recorded."""
    op, args = step.get("op"), step.get("args", {})
    if not isinstance(op, str) or not isinstance(args, dict):
        return step
    mapped = steps.call(op, args)
    if not isinstance(mapped, Call):
        return step
    return {**step, **mapped.model_dump(mode="json")}


async def _agent(session: AsyncSession, steps: Steps, copied: Copied) -> None:
    runs = await _rows(session, _AgentRun, "SELECT * FROM agent_runs ORDER BY started_at, id")
    for v2_session in await _rows(
        session, _Session, "SELECT * FROM agent_sessions ORDER BY last_at, id"
    ):
        own = [run for run in runs if run.session_id == v2_session.id]
        value: Table = {
            "id": v2_session.id,
            "client": v2_session.client_id,
            "created_at": v2_session.created_at,
            "last_at": v2_session.last_at,
            "title": own[0].request if own else "",
            "runs": len(own),
        }
        copied.records.append(
            Record(
                "agent", "sessions", v2_session.id, v2_session.client_id, v2_session.last_at, value
            )
        )
    for run in runs:
        value = {
            "id": run.id,
            "session": run.session_id,
            "client": run.client_id,
            "role": run.role,
            "model": run.model,
            "started_at": run.started_at,
            "duration": run.duration,
            "outcome": run.outcome,
            "error": run.error,
            "spoken": run.spoken,
            "request": run.request,
            "reply": run.reply,
            "messages": run.messages,
            "steps": [_agent_step(step, steps) for step in run.steps],
            "shown": run.shown,
            "input_tokens": run.input_tokens,
            "output_tokens": run.output_tokens,
        }
        copied.records.append(
            Record("agent", "agent_runs", run.id, run.session_id, run.started_at, value)
        )
    for fact in await _rows(session, _Fact, "SELECT * FROM agent_facts ORDER BY created_at, id"):
        value = {
            "id": str(fact.id),
            "text": fact.text,
            "created_at": fact.created_at,
            "run": fact.run_id,
        }
        copied.records.append(Record("agent", "facts", str(fact.id), None, fact.created_at, value))


def _agent_step(step: Table, steps: Steps) -> JsonValue:
    """v2's `operation` is v3's `op`, with the call's target. The agent's own tools have none."""
    rest = dict(step)
    op = rest.pop("operation", None)
    args = rest.get("args", {})
    if not isinstance(op, str):
        return step
    mapped = steps.call(op, args) if isinstance(args, dict) else None
    if isinstance(mapped, Call):
        return {**rest, **mapped.model_dump(mode="json")}
    return {**rest, "target": None, "op": op}
