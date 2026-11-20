"""The `agent` channel: a client asks, follows its run as it happens, answers confirmations
and cancels (§5.4, §5.8)."""

import asyncio
import logging
from collections.abc import Coroutine
from dataclasses import dataclass

from pydantic import JsonValue, ValidationError
from shelter_core import (
    Body,
    ChannelClient,
    ConnectionUnavailable,
    InvalidArguments,
    OperationFailed,
    ShelterError,
    describe_error,
)

from shelter.agent.agent import Agent
from shelter.agent.events import AgentEvent
from shelter.agent.run import Ask
from shelter.agent.store import AgentStore
from shelter.agent.wire import (
    AGENT_CHANNEL,
    AgentRequests,
    AgentStatus,
    AskMsg,
    CancelMsg,
    DecideMsg,
    NewMsg,
    run_out,
)
from shelter.validation import summarize
from shelter.wire import error_out

log = logging.getLogger(__name__)


@dataclass(slots=True)
class _Member:
    """One socket on the channel."""

    # The latest status being sent; a run waits for it, so its events follow the status.
    status: asyncio.Task[None] | None = None
    task: asyncio.Task[None] | None = None
    # Set at `started`: a cancel names the run it means.
    run: str | None = None

    @property
    def busy(self) -> bool:
        return self.task is not None and not self.task.done()


class AgentChannel:
    """One run at a time per socket; the agent holds one per client. A socket that closes
    cancels its run, which saves it as `cancelled`."""

    def __init__(self, agent: Agent, store: AgentStore) -> None:
        self._agent = agent
        self._store = store
        self._members: dict[ChannelClient, _Member] = {}
        self._group: asyncio.TaskGroup | None = None

    async def run(self) -> None:
        """Own the runs until cancelled, which cancels them."""
        async with asyncio.TaskGroup() as group:
            self._group = group
            try:
                await asyncio.Event().wait()
            finally:
                self._group = None

    def opened(self, client: ChannelClient, hello: Body) -> None:
        member = self._members[client] = _Member()
        member.status = self._spawn(self._status(client, None))
        if hello:
            self.message(client, hello)

    def message(self, client: ChannelClient, msg: Body) -> None:
        member = self._members.get(client)
        if member is None:
            return
        try:
            request = AgentRequests.validate_python(msg)
        except ValidationError as err:
            problem = InvalidArguments(summarize(err, "the message"))
            if msg.get("do") == "ask":
                self._refuse(client, _request_id(msg.get("request")), problem)
            else:
                log.warning("bad agent message from %s: %s", client.name, problem)
            return
        match request:
            case AskMsg():
                self._ask(client, member, request)
            case DecideMsg():
                if not self._agent.decide(client.id, request.run, request.call, request.approve):
                    log.debug("%s decided on %s, which waits no more", client.name, request.call)
            case CancelMsg():
                if member.task and member.busy and request.run in (None, member.run):
                    member.task.cancel()
            case NewMsg():
                member.status = self._spawn(self._status(client, member.status, new=True))

    def closed(self, client: ChannelClient) -> None:
        member = self._members.pop(client, None)
        if member is None:
            return
        for task in (member.status, member.task):
            if task is not None:
                task.cancel()

    def _ask(self, client: ChannelClient, member: _Member, msg: AskMsg) -> None:
        if member.busy:
            busy = ConnectionUnavailable("the assistant is still working on your last request")
            self._refuse(client, msg.request, busy)
            return
        ask = Ask(
            client=client.id,
            name=client.name,
            role=client.role,
            text=msg.text,
            spoken=msg.spoken,
            aloud=msg.aloud or msg.spoken,
            request=msg.request,
        )
        member.task = self._spawn(self._run(client, member, ask))
        if member.task is None:
            self._refuse(client, msg.request, ConnectionUnavailable("the hub is stopping"))

    async def _run(self, client: ChannelClient, member: _Member, ask: Ask) -> None:
        def emit(event: AgentEvent) -> None:
            if event.event == "started":
                member.run = event.run
            client.send(AGENT_CHANNEL, event.model_dump(mode="json"))

        # Until `started`, every way out tells the client; after it, the run sends `done`.
        try:
            if member.status is not None:
                # Not awaited directly: cancelling the request must not cancel the status.
                await asyncio.wait([member.status])
            await self._agent.run(ask, emit)
        except asyncio.CancelledError:
            if member.run is None:
                self._refuse(
                    client, ask.request, ConnectionUnavailable("the request was cancelled")
                )
            raise
        except ShelterError as err:
            if member.run is None:
                self._refuse(client, ask.request, err)
            else:
                log.exception("the agent failed on a request from %s", client.name)
        except Exception as err:
            log.exception("the agent failed on a request from %s", client.name)
            if member.run is None:
                failed = OperationFailed(f"internal error: {describe_error(err)}")
                self._refuse(client, ask.request, failed)
        finally:
            member.run = None

    async def _status(
        self, client: ChannelClient, previous: asyncio.Task[None] | None, *, new: bool = False
    ) -> None:
        if previous is not None:
            await previous
        try:
            refusal = self._agent.refusal(client.role)
            if new and refusal is None:
                try:
                    await self._agent.new_conversation(client.id)
                except ConnectionUnavailable:
                    log.info("%s asked for a new conversation while busy", client.name)
            session = None if refusal is not None else await self._agent.conversation(client.id)
            runs = await self._store.session_runs(session) if session else []
            status = AgentStatus(
                available=refusal is None,
                reason=None if refusal is None else error_out(refusal),
                model=self._agent.model if client.role == "owner" else None,
                session=session,
                runs=[run_out(r) for r in runs],
            )
        except Exception:
            log.exception("cannot tell %s the agent's status", client.name)
            return
        client.send(AGENT_CHANNEL, status.model_dump(mode="json"))

    def _refuse(self, client: ChannelClient, request: str | None, err: ShelterError) -> None:
        refused = AgentEvent(run="", event="done", request=request, outcome="error", error=str(err))
        client.send(AGENT_CHANNEL, refused.model_dump(mode="json"))

    def _spawn(self, work: Coroutine[None, None, None]) -> asyncio.Task[None] | None:
        if self._group is None:
            work.close()
            return None
        return self._group.create_task(work)


def _request_id(value: JsonValue) -> str | None:
    return value[:64] if isinstance(value, str) else None
