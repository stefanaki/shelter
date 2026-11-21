"""One tool call of a run: an operation, through the confirmation gate, or one of the
agent's own tools. Whatever happens, the model reads a result."""

import asyncio
import json
import time
from collections.abc import Sequence
from typing import cast

from pydantic import BaseModel, JsonValue, ValidationError
from pydantic_core import PydanticSerializationError, to_jsonable_python
from shelter_core import (
    InvalidArguments,
    NotFound,
    OperationFailed,
    PermissionDenied,
    ShelterError,
)

from shelter.agent.events import AgentEvent
from shelter.agent.messages import AssistantMessage, Message, ToolCall, ToolMessage
from shelter.agent.records import RunOutcome, Shown, Step, StepStatus
from shelter.agent.run import Run
from shelter.agent.store import AgentStore
from shelter.agent.tools import (
    OWN_TOOLS,
    STATE,
    ForgetArgs,
    LoadArgs,
    RememberArgs,
    ShowArgs,
    StateArgs,
    Tool,
)
from shelter.operations import Operations
from shelter.state import State
from shelter.validation import summarize

CONFIRM_TIMEOUT = 120.0  # seconds to wait for the person to approve or deny
MAX_RESULT_CHARS = 6000  # of one tool result, as the model reads it
# Of one value that `state` returns; the tool's result is bounded by this, not the above.
MAX_VALUE_CHARS = 4000


class Steps:
    def __init__(self, operations: Operations, store: AgentStore, state: State) -> None:
        self._operations = operations
        self._store = store
        self._state = state
        # `add_fact` counts, then inserts: one write at a time keeps the cap.
        self._memory = asyncio.Lock()

    async def take(self, run: Run, tool: Tool | None, call: ToolCall) -> str:
        """Run one tool call and return what the model reads. Raises only when cancelled:
        a failure is a result the model can react to."""
        step = Step(call=call.id, operation=tool.operation if tool else call.name, status="running")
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
            step = step.model_copy(update={"args": _arguments(call)})
            if tool.operation == STATE:
                _announce(run, step)
                return finish("ok", self._read(run, step.args))
            if tool.operation in OWN_TOOLS:
                _announce(run, step)
                return finish("ok", result_text(await self._own(run, tool.operation, step.args)))
            confirmed = False
            if tool.confirm:
                # A person approves only a valid call.
                checked = self._operations.validate(tool.operation, step.args)
                if checked.entity is not None and not run.toolset.sees(checked.entity.id):
                    raise PermissionDenied(f"{checked.entity.id} is not visible to you")
                if not await self._ask(run, step):
                    error = "the person declined this"
                    return finish("denied", result_text(_error("denied", error)), error)
                confirmed = True
            _announce(run, step)
            result = await self._operations.run(
                tool.operation, step.args, run.caller, confirmed=confirmed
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
        """The confirmation gate: wait for the run's own client to approve or deny."""
        waiting = asyncio.get_running_loop().create_future()
        run.waiting[step.call] = waiting
        try:
            run.emit(
                AgentEvent(
                    run=run.id,
                    event="confirm",
                    call=step.call,
                    operation=step.operation,
                    args=step.args,
                    description=self._operations.spec(step.operation).meta.description,
                )
            )
            async with asyncio.timeout(CONFIRM_TIMEOUT):
                return await waiting
        except TimeoutError:
            return False
        finally:
            del run.waiting[step.call]

    def _read(self, run: Run, args: dict[str, JsonValue]) -> str:
        """`state`: each value as the state channel sends it, not compacted. An entity the
        role may not see is unknown, as one that does not exist."""
        ids = list(dict.fromkeys(_parse(StateArgs, args).entities))
        if not any(run.toolset.sees(i) for i in ids):
            raise NotFound(f"no entity {', '.join(ids)}")
        states: list[JsonValue] = []
        for id in ids:
            current = self._state.get(id)
            if not run.toolset.sees(id):
                states.append({"id": id, **_error("not_found", f"no entity {id}")})
            elif current is None:
                states.append({"id": id, "status": "unknown"})
            elif current.value is None:
                states.append({"id": id, "status": current.status, "value": None})
            else:
                states.append(_value(id, current.status, current.value.model_dump(mode="json")))
        return _dumps({"states": states})

    async def _own(self, run: Run, tool: str, args: dict[str, JsonValue]) -> JsonValue:
        match tool:
            case "show":
                shown = [
                    e for e in dict.fromkeys(_parse(ShowArgs, args).entities) if run.toolset.sees(e)
                ]
                if not shown:
                    raise InvalidArguments("give at least one entity from the home snapshot")
                run.shown.append(Shown(entities=shown))
                run.emit(AgentEvent(run=run.id, event="show", entities=shown))
                return {"shown": list[JsonValue](shown)}
            case "remember":
                text = _parse(RememberArgs, args).fact
                async with self._memory:
                    fact = await self._store.add_fact(text, run=run.id)
                if fact is None:
                    raise OperationFailed("the list of remembered facts is full")
                return {"remembered": fact.id}
            case "forget":
                id = _parse(ForgetArgs, args).fact
                if not await self._store.delete_fact(id):
                    raise NotFound(f"no remembered fact {id}")
                return {"forgotten": id}
            case "load_tools":
                plugin = _parse(LoadArgs, args).plugin
                tools = run.toolset.plugins.get(plugin)
                if tools is None:
                    raise InvalidArguments(f"plugin {plugin!r} has no tools to load")
                run.loaded.add(plugin)
                return {"loaded": plugin, "tools": list[JsonValue](sorted(tools))}
            case _:
                raise NotFound(f"there is no tool {tool!r}")


def _announce(run: Run, step: Step) -> None:
    run.emit(
        AgentEvent(
            run=run.id,
            event="step",
            call=step.call,
            operation=step.operation,
            args=step.args,
            status=step.status,
            error=step.error,
        )
    )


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
        raise InvalidArguments(summarize(err, "arguments")) from None


def _jsonable(result: object) -> JsonValue:
    try:
        return cast(JsonValue, to_jsonable_python(result))
    except PydanticSerializationError:
        raise OperationFailed("the result cannot be read as JSON") from None


def _error(code: str, message: str) -> dict[str, JsonValue]:
    return {"error": code, "message": message}


def _value(id: str, status: str, value: dict[str, JsonValue]) -> JsonValue:
    """One entity's entry in a `state` result, its value cut when it is long."""
    text = _dumps(value)
    if len(text) <= MAX_VALUE_CHARS:
        return {"id": id, "status": status, "value": value}
    return {
        "id": id,
        "status": status,
        "value": text[:MAX_VALUE_CHARS],
        "note": f"value cut: the first {MAX_VALUE_CHARS} of {len(text)} characters of its JSON",
    }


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
