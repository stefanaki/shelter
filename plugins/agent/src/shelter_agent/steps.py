import asyncio
import json
import time
from collections.abc import Sequence
from typing import cast

from pydantic import BaseModel, JsonValue, ValidationError
from pydantic_core import PydanticSerializationError, to_jsonable_python
from shelter_core import (
    TARGET_PARAM,
    ConfirmationRequired,
    Hub,
    InvalidArguments,
    NotFound,
    OperationFailed,
    ShelterError,
)

from shelter_agent.events import AgentEvent
from shelter_agent.messages import AssistantMessage, Message, ToolCall, ToolMessage
from shelter_agent.records import RunOutcome, Shown, Step, StepStatus
from shelter_agent.run import Run
from shelter_agent.store import AgentStore
from shelter_agent.tools import (
    OWN_TOOLS,
    STATE,
    ForgetArgs,
    RememberArgs,
    ShowArgs,
    StateArgs,
    Tool,
)

CONFIRM_TIMEOUT = 120.0  # seconds to wait for the person to approve or deny
MAX_RESULT_CHARS = 6000  # of one tool result, as the model reads it
# Of one value that `state` returns; the tool's result is bounded by this, not the above.
# A week's forecast with its next 24 hours (about 4500) fits whole.
MAX_VALUE_CHARS = 6000


class Steps:
    def __init__(self, hub: Hub, store: AgentStore) -> None:
        self._hub = hub
        self._store = store

    async def take(self, run: Run, tool: Tool | None, call: ToolCall) -> str:
        """Run one tool call and return what the model reads. Raises only when cancelled:
        a failure is a result the model can react to."""
        step = Step(call=call.id, op=tool.op if tool else call.name, status="running")
        began = time.monotonic()

        def finish(status: StepStatus, text: str, error: str | None = None) -> str:
            done = step.model_copy(
                update={
                    "status": status,
                    "error": error,
                    "result": text,
                    "duration": time.monotonic() - began,
                }
            )
            run.steps.append(done)
            _announce(run, done)
            return text

        try:
            if tool is None:
                raise NotFound(f"there is no tool {call.name!r}")
            args = _arguments(call)
            if tool.op in OWN_TOOLS:
                step = step.model_copy(update={"args": args})
                _announce(run, step)
                if tool.op == STATE:
                    return finish("ok", self._read(run, args))
                return finish("ok", result_text(await self._own(run, tool.op, args)))
            target = args.pop(TARGET_PARAM, None)
            if not isinstance(target, str):
                raise InvalidArguments(f"{call.name} needs a {TARGET_PARAM}")
            step = step.model_copy(update={"target": target, "args": args})
            if not tool.confirm:
                _announce(run, step)
            try:
                result = await self._hub.call(target, tool.op, args, caller=run.ask.caller)
            except ConfirmationRequired:
                # The hub checked the call before it refused it: a person approves only
                # a valid call.
                if not await self._ask(run, step):
                    error = "the person declined this"
                    return finish("denied", result_text(_error("denied", error)), error)
                _announce(run, step)
                result = await self._hub.call(
                    target, tool.op, args, caller=run.ask.caller, confirmed=True
                )
            return finish("ok", result_text({"ok": True} if result is None else _jsonable(result)))
        except ShelterError as err:
            return finish("failed", result_text(_error(err.code, str(err))), str(err))
        except asyncio.CancelledError:
            run.steps.append(
                step.model_copy(
                    update={
                        "status": "failed",
                        "error": "cancelled",
                        "duration": time.monotonic() - began,
                    }
                )
            )
            raise

    async def _ask(self, run: Run, step: Step) -> bool:
        """The confirmation relay: the run's own client approves or denies the call."""
        event = AgentEvent(
            run=run.id,
            event="confirm",
            call=step.call,
            target=step.target,
            op=step.op,
            args=step.args,
            description=self._hub.catalog.spec(step.op).meta.description,
        )
        try:
            async with asyncio.timeout(CONFIRM_TIMEOUT):
                return await run.relay.confirm(event)
        except TimeoutError:
            return False

    def _read(self, run: Run, args: dict[str, JsonValue]) -> str:
        """`state`: each value as a client gets it, not compacted. An entity the client may
        not see is unknown, as one that does not exist."""
        ids = list(dict.fromkeys(_parse(StateArgs, args).entities))
        if not any(run.toolset.sees(id) for id in ids):
            raise NotFound(f"no entity {', '.join(ids)}")
        states: list[JsonValue] = []
        read: list[str] = []
        for id in ids:
            current = self._hub.state(id)
            if not run.toolset.sees(id):
                states.append({"id": id, **_error("not_found", f"no entity {id}")})
            elif current is None:
                states.append({"id": id, "status": "unknown"})
            elif current.value is None:
                states.append({"id": id, "status": current.status, "value": None})
            else:
                states.append(_value(id, current.status, current.value.model_dump(mode="json")))
                read.append(id)
        # What the agent looked at comes with the answer as its card.
        _show(run, read)
        return _dumps({"states": states})

    async def _own(self, run: Run, tool: str, args: dict[str, JsonValue]) -> JsonValue:
        match tool:
            case "show":
                shown = [
                    e for e in dict.fromkeys(_parse(ShowArgs, args).entities) if run.toolset.sees(e)
                ]
                if not shown:
                    raise InvalidArguments("give at least one entity from the home snapshot")
                _show(run, shown)
                return {"shown": list[JsonValue](shown)}
            case "remember":
                fact = await self._store.add_fact(_parse(RememberArgs, args).fact, run=run.id)
                if fact is None:
                    raise OperationFailed("the list of remembered facts is full")
                return {"remembered": fact.id}
            case "forget":
                id = _parse(ForgetArgs, args).fact
                if not await self._store.delete_fact(id):
                    raise NotFound(f"no remembered fact {id}")
                return {"forgotten": id}
            case _:
                raise NotFound(f"there is no tool {tool!r}")


def _announce(run: Run, step: Step) -> None:
    run.relay.emit(
        AgentEvent(
            run=run.id,
            event="step",
            call=step.call,
            target=step.target,
            op=step.op,
            args=step.args,
            status=step.status,
            error=step.error,
        )
    )


def _show(run: Run, entities: list[str]) -> None:
    """Put the entities' cards in the reply, each once a run."""
    before = {id for shown in run.shown for id in shown.entities}
    new = [id for id in entities if id not in before]
    if not new:
        return
    run.shown.append(Shown(entities=new))
    run.relay.emit(AgentEvent(run=run.id, event="show", entities=new))


def _arguments(call: ToolCall) -> dict[str, JsonValue]:
    try:
        args = json.loads(call.arguments or "{}")
    except ValueError:
        raise InvalidArguments("the arguments are not JSON") from None
    if not isinstance(args, dict):
        raise InvalidArguments("the arguments must be a JSON object")
    return cast(dict[str, JsonValue], args)


def _parse[M: BaseModel](model: type[M], args: dict[str, JsonValue]) -> M:
    try:
        return model.model_validate(args)
    except ValidationError as err:
        problems = (
            f"{'.'.join(str(part) for part in error['loc']) or 'arguments'}: {error['msg']}"
            for error in err.errors()
        )
        raise InvalidArguments("; ".join(problems)) from None


def _jsonable(result: object) -> JsonValue:
    try:
        return cast(JsonValue, to_jsonable_python(result))
    except PydanticSerializationError:
        raise OperationFailed("the result cannot be read as JSON") from None


def _error(code: str, message: str) -> dict[str, JsonValue]:
    return {"error": code, "message": message}


def _value(id: str, status: str, value: dict[str, JsonValue]) -> JsonValue:
    """One entity's entry in a `state` result, cut when it is long: whole items go from the
    end of its longest list (a forecast's hours) until it fits, so what stays is valid JSON
    and its shorter lists (the days) stay whole. With no list to cut, its JSON is cut."""
    if len(_dumps(value)) <= MAX_VALUE_CHARS:
        return {"id": id, "status": status, "value": value}
    kept = dict(value)
    # Of each list cut: how many items it had, and how many stay.
    cut: dict[str, tuple[int, int]] = {}
    while len(_dumps(kept)) > MAX_VALUE_CHARS:
        lists = {k: v for k, v in kept.items() if isinstance(v, list) and v}
        if not lists:
            text = _dumps(value)
            return {
                "id": id,
                "status": status,
                "value": text[:MAX_VALUE_CHARS],
                "note": f"value cut: the first {MAX_VALUE_CHARS} of {len(text)} characters "
                "of its JSON",
            }
        longest = max(lists, key=lambda k: len(_dumps(lists[k])))
        items = lists[longest]
        cut[longest] = (cut.get(longest, (len(items), 0))[0], len(items) - 1)
        kept[longest] = items[:-1]
    cuts = "; ".join(
        f"{name} has the first {stay} of {total} items" for name, (total, stay) in cut.items()
    )
    return {"id": id, "status": status, "value": kept, "note": f"value cut: {cuts}"}


def result_text(result: JsonValue) -> str:
    """A tool result as the model reads it: compact JSON, cut down when it is long."""
    data = _compact(result)
    text = _dumps(data)
    if len(text) <= MAX_RESULT_CHARS:
        return text
    items = data.get("items") if isinstance(data, dict) else None
    if isinstance(data, dict) and isinstance(items, list):
        # A page of results: keep whole items from the top.
        kept = list(items)
        while kept:
            kept.pop()
            note = f"first {len(kept)} of {len(items)} items shown"
            text = _dumps({**data, "items": kept, "note": note})
            if len(text) <= MAX_RESULT_CHARS:
                return text
    return _dumps({"note": "result too long, cut", "start": text[: MAX_RESULT_CHARS - 100]})


def _compact(node: JsonValue) -> JsonValue:
    """Without what the model has no use for: nulls, empty lists and artwork refs."""
    if isinstance(node, list):
        return [_compact(v) for v in node]
    if isinstance(node, dict):
        return {
            k: _compact(v) for k, v in node.items() if v is not None and v != [] and k != "image"
        }
    return node


def _dumps(data: JsonValue) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def closed(messages: Sequence[Message], outcome: RunOutcome) -> list[Message]:
    """The run's messages as valid history for a later request: every tool call has a
    result, and the run ends with something the assistant said."""
    out = list(messages)
    answered = {m.tool_call_id for m in out if isinstance(m, ToolMessage)}
    for message in messages:
        if isinstance(message, AssistantMessage):
            for call in message.tool_calls:
                if call.id not in answered:
                    content = _dumps(_error("cancelled", "this call did not run"))
                    out.append(ToolMessage(tool_call_id=call.id, content=content))
    last = out[-1] if out else None
    if not isinstance(last, AssistantMessage) or last.tool_calls:
        out.append(AssistantMessage(content=f"(no reply: {outcome})"))
    return out
