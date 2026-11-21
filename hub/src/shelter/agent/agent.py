"""The agent's loop (§5.8).

One request is a run: build the prompt, call the model, run the tools it asks for one at a
time, feed the results back, and repeat until it answers in text or a limit stops it. Tools
run through `Operations.run` with the asker's role, so the agent can do what that person's
client could. An operation with `confirm=True` runs only after the person approves it on
their client: the loop waits here, in the hub, and no model output can skip that.
"""

import asyncio
import logging
import uuid
from collections.abc import Callable

from shelter_core import (
    ConnectionUnavailable,
    InvalidArguments,
    PermissionDenied,
    Role,
    ShelterError,
    describe_error,
)

from shelter.agent.events import AgentEvent
from shelter.agent.llm import LLM
from shelter.agent.messages import Message, SystemMessage, ToolMessage, UserMessage
from shelter.agent.prompt import home_snapshot, system_prompt
from shelter.agent.records import AgentRun, Conversation, RunOutcome
from shelter.agent.run import Ask, Emit, Run
from shelter.agent.steps import Steps, closed
from shelter.agent.store import AgentStore
from shelter.agent.tools import LOAD_TOOLS, Toolbox
from shelter.config import AgentSettings
from shelter.operations import Operations
from shelter.state import State

log = logging.getLogger(__name__)

RUN_TIMEOUT = 300.0  # seconds for a whole run
HISTORY_CHARS = 24_000  # of earlier runs in the conversation sent along
HISTORY_RUNS = 10
MAX_REQUEST_CHARS = 2000
DAY = 86_400.0


class Agent:
    def __init__(
        self,
        *,
        operations: Operations,
        toolbox: Toolbox,
        store: AgentStore,
        state: State,
        settings: AgentSettings,
        llm: LLM | None,
        clock: Callable[[], float],
        locale: str,
    ) -> None:
        self._toolbox = toolbox
        self._store = store
        self._state = state
        self._settings = settings
        self._llm = llm
        self._clock = clock
        self._locale = locale
        self._steps = Steps(operations, store, state)
        self._active: dict[str, Run] = {}
        # Clients whose conversation is being deleted: they start no run meanwhile.
        self._held: set[str] = set()

    @property
    def model(self) -> str | None:
        return None if self._llm is None else self._llm.model

    def refusal(self, role: Role) -> ShelterError | None:
        """Why `role` cannot use the agent, or None when it can."""
        if not self._settings.enabled:
            return ConnectionUnavailable("the assistant is switched off ([agent] enabled)")
        if self._llm is None:
            return ConnectionUnavailable(
                "the assistant has no model yet: set [llm] model and api_key"
            )
        if role != "owner" and not self._settings.guests:
            return PermissionDenied("the assistant is for owners only")
        return None

    def decide(self, client: str, run: str, call: str, approve: bool) -> bool:
        """Answer a `confirm` event. Only the client that owns the run may. False when
        nothing waits: answered already, timed out, or not this client's."""
        active = self._active.get(client)
        waiting = active.waiting.get(call) if active and active.id == run else None
        if waiting is None or waiting.done():
            return False
        waiting.set_result(approve)
        return True

    async def delete_conversation(self, conversation: Conversation) -> bool:
        """Forget a conversation and its runs. Refused while its client has a run, and no
        run of that client starts until it is gone, so none saves into a deleted session.
        False when it is gone already."""
        client = conversation.client
        if client in self._held:
            raise ConnectionUnavailable("a conversation of that client is being deleted")
        if client in self._active:
            raise ConnectionUnavailable("the assistant is still answering on that client")
        self._held.add(client)
        try:
            return await self._store.delete_conversation(conversation.id)
        finally:
            self._held.discard(client)

    async def conversation(self, client: str) -> str | None:
        """The client's conversation, unless it has gone idle: its next request starts one."""
        return await self._store.recent_session(client, self._idle)

    async def new_conversation(self, client: str) -> str:
        """Start a conversation for the client's next request."""
        if client in self._active:
            raise ConnectionUnavailable("the assistant is still working on your last request")
        return await self._store.new_session(client)

    @property
    def _idle(self) -> float:
        return self._settings.session_idle_minutes * 60

    async def run(self, ask: Ask, emit: Emit) -> AgentRun:
        """Handle one request and return the saved run. Refusals raise before it starts;
        after that a problem ends the run with an outcome. Cancelling the task stops the
        run and saves it."""
        llm = self._llm
        if (refusal := self.refusal(ask.role)) is not None:
            raise refusal
        assert llm is not None
        text = ask.text.strip()[:MAX_REQUEST_CHARS]
        if not text:
            raise InvalidArguments("nothing was asked")
        if ask.client in self._held:
            raise ConnectionUnavailable("a conversation of this client is being deleted")
        if ask.client in self._active:
            raise ConnectionUnavailable("the assistant is still working on your last request")
        toolset = self._toolbox.toolset(ask.role)
        run = Run(uuid.uuid4().hex, ask, emit, toolset, self._clock())
        # Before the first await: one run per client.
        self._active[ask.client] = run
        try:
            if await self._store.runs_since(self._clock() - DAY) >= self._settings.daily_runs:
                raise ConnectionUnavailable("the assistant reached its daily limit of requests")
            run.session = await self._store.current_session(ask.client, self._idle)
            return await self._run(llm, run, text)
        finally:
            del self._active[ask.client]

    async def _run(self, llm: LLM, run: Run, text: str) -> AgentRun:
        run.messages.append(UserMessage(content=text))
        run.emit(
            AgentEvent(run=run.id, event="started", session=run.session, request=run.ask.request)
        )
        outcome: RunOutcome = "error"
        error = ""
        try:
            async with asyncio.timeout(RUN_TIMEOUT):
                history = await self._history(run)
                if run.ask.role == "owner":
                    run.facts = await self._store.facts()
                outcome = await self._loop(llm, run, history)
        except TimeoutError:
            error = "the request took too long and was stopped"
        except ShelterError as err:
            error = str(err)
        except asyncio.CancelledError:
            outcome = "cancelled"
            raise
        except Exception as err:  # a bug in the loop must not lose the run
            log.exception("agent run %s failed", run.id)
            error = f"internal error: {describe_error(err)}"
        finally:
            # Waited for even through another cancel (a closed socket's run, when the hub
            # stops), so the run is saved before the agent stops and the database closes.
            # Outside the channel's task group: it must outlive the caller's cancellation.
            saving = asyncio.create_task(self._save(llm, run, text, outcome, error))
            interrupted = await _through_cancels(saving)
            saved = saving.result()
            run.emit(
                AgentEvent(
                    run=run.id,
                    event="done",
                    outcome=outcome,
                    answer=run.reply,
                    error=error or None,
                    input_tokens=run.input_tokens,
                    output_tokens=run.output_tokens,
                )
            )
            if interrupted:
                raise asyncio.CancelledError
        return saved

    async def _history(self, run: Run) -> list[Message]:
        """As much of the conversation so far as fits; the plugins it loaded stay loaded."""
        past = await self._store.session_runs(run.session)
        for earlier in past:
            for step in earlier.steps:
                plugin = step.args.get("plugin")
                if step.operation == LOAD_TOOLS and step.status == "ok" and isinstance(plugin, str):
                    run.loaded.add(plugin)
        kept: list[list[Message]] = []
        budget = HISTORY_CHARS
        for earlier in reversed(past[-HISTORY_RUNS:]):
            size = sum(len(m.model_dump_json()) for m in earlier.messages)
            if size > budget:
                break
            budget -= size
            kept.append(earlier.messages)
        return [m for messages in reversed(kept) for m in messages]

    async def _loop(self, llm: LLM, run: Run, history: list[Message]) -> RunOutcome:
        async def on_text(text: str) -> None:
            run.emit(AgentEvent(run=run.id, event="text", text=text))

        for _ in range(self._settings.max_rounds):
            tools = run.toolset.available(run.loaded)
            system = SystemMessage(content=system_prompt(run.toolset, run.loaded, run.facts))
            # The snapshot goes last and is never saved, so all before it is a prefix that
            # the next round and the next request repeat (D20).
            messages = [system, *history, *run.messages, self._snapshot(run)]
            turn = await llm.complete(
                messages,
                [t.definition for t in tools.values()],
                max_tokens=self._settings.max_tokens,
                on_text=on_text,
                # The system prompt, and the conversation up to this run's request.
                cache_points=(0, len(history) + 1),
            )
            run.input_tokens += turn.input_tokens
            run.output_tokens += turn.output_tokens
            run.messages.append(turn.message())
            run.reply = f"{run.reply}\n{turn.text}".strip()
            if not turn.tool_calls:
                return "ok"
            for call in turn.tool_calls:
                # `load_tools` earlier in this turn makes its tools callable at once.
                tool = tools.get(call.name) or run.toolset.available(run.loaded).get(call.name)
                result = await self._steps.take(run, tool, call)
                run.messages.append(ToolMessage(tool_call_id=call.id, content=result))
        return "limit"

    def _snapshot(self, run: Run) -> Message:
        """The home as it is now, rebuilt each round."""
        entities = run.toolset.entities
        snapshot = home_snapshot(
            entities,
            [self._state.get(e.id) for e in entities],
            now=self._clock(),
            locale=self._locale,
            aloud=run.ask.spoken or run.ask.aloud,
        )
        return UserMessage(content=snapshot)

    async def _save(
        self, llm: LLM, run: Run, text: str, outcome: RunOutcome, error: str
    ) -> AgentRun:
        saved = AgentRun(
            id=run.id,
            session=run.session,
            client=run.ask.client,
            role=run.ask.role,
            model=llm.model,
            started_at=run.started,
            duration=self._clock() - run.started,
            outcome=outcome,
            error=error,
            spoken=run.ask.spoken,
            request=text,
            reply=run.reply,
            messages=closed(run.messages, outcome),
            steps=run.steps,
            shown=run.shown,
            input_tokens=run.input_tokens,
            output_tokens=run.output_tokens,
        )
        try:
            await self._store.save_run(saved)
            await self._store.prune(before=self._clock() - self._settings.keep_days * DAY)
        except Exception:
            log.exception("could not save agent run %s", run.id)
        return saved


async def _through_cancels(task: asyncio.Task[AgentRun]) -> bool:
    """Wait for `task` to end; True when the caller was cancelled meanwhile."""
    cancelled = False
    while not task.done():
        try:
            await asyncio.wait([task])
        except asyncio.CancelledError:
            cancelled = True
    return cancelled
