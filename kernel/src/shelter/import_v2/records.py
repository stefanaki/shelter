"""v2's plugin tables as records of the store's collections (§4.6), in the shapes the
automation, agent and notify plugins keep."""

from collections.abc import Sequence, Set
from dataclasses import dataclass, field

from pydantic import BaseModel, ConfigDict, Json, JsonValue, ValidationError
from shelter_core import Call, ConfigError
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
    # A kept step that will fail in v3, for the person to check.
    warnings: list[str] = field(default_factory=list[str])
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


class V2Tables:
    """Reads v2's tables. A table an older v2 database lacks has no rows."""

    def __init__(self, session: AsyncSession, present: Set[str]) -> None:
        self._session = session
        self._present = present

    async def rows[R: _Row](self, model: type[R], table: str, order: str) -> list[R]:
        if table not in self._present:
            return []
        result = await self._session.execute(text(f"SELECT * FROM {table} ORDER BY {order}"))
        found: list[R] = []
        for row in result.mappings():
            try:
                found.append(model.model_validate(dict(row)))
            except ValidationError as err:
                # The values may hold secrets or private text, so only their places are named.
                places = ", ".join(
                    ".".join(str(part) for part in error["loc"]) or "the row"
                    for error in err.errors(include_input=False)
                )
                raise ConfigError(
                    f"v2's table {table}, row {row.get('id')!r}: {places} not as v2 wrote it"
                ) from None
        return found


async def copy_tables(tables: V2Tables, steps: Steps) -> Copied:
    copied = Copied()
    await _automations(tables, steps, copied)
    await _agent(tables, steps, copied)
    for sub in await tables.rows(_Subscription, "push_subscriptions", "created_at, id"):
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


async def _automations(tables: V2Tables, steps: Steps, copied: Copied) -> None:
    kept: dict[str, tuple[_Automation, list[JsonValue]]] = {}
    gone: set[str] = set()
    for automation in await tables.rows(_Automation, "automations", "created_at, id"):
        calls = _automation_steps(automation, steps, copied)
        if calls:
            kept[automation.id] = (automation, calls)
        else:
            gone.add(automation.id)
            copied.dropped.append(
                f"automation {automation.id} ({automation.name}): no step is left, so it goes"
            )
    for automation, calls in kept.values():
        _warn_of_gone(automation, calls, gone, copied)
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
    for run in await tables.rows(_AutomationRun, "automation_runs", "started_at, id"):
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


def _warn_of_gone(
    automation: _Automation, calls: Sequence[JsonValue], gone: Set[str], copied: Copied
) -> None:
    for call in calls:
        if not isinstance(call, dict):
            continue
        target = call.get("target")
        if isinstance(target, str) and target.removeprefix("automation.") in gone:
            copied.warnings.append(
                f"automation {automation.id} ({automation.name}), {call.get('op')}: its "
                f"target {target} goes, so the step will fail"
            )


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


async def _agent(tables: V2Tables, steps: Steps, copied: Copied) -> None:
    runs = await tables.rows(_AgentRun, "agent_runs", "started_at, id")
    for v2_session in await tables.rows(_Session, "agent_sessions", "last_at, id"):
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
    for fact in await tables.rows(_Fact, "agent_facts", "created_at, id"):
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
