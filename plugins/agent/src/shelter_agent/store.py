"""Where the agent keeps conversations, runs and remembered facts: three collections of its
connection's store (§4.6).

Each store call is its own transaction, so two writes go in a set order. A run is kept
before its session counts it; a session is deleted before its runs. A crash between the two
leaves a run that its session does not count, or runs whose session is gone. Neither shows
in a conversation: `prune` corrects the count and drops the runs.
"""

import asyncio
import uuid
from collections.abc import Callable

from shelter_core import Store

from shelter_agent.records import AgentRun, Fact, Session

MAX_FACTS = 50


class AgentStore:
    def __init__(self, store: Store, clock: Callable[[], float]) -> None:
        # By client, at their last activity.
        self._sessions = store.collection("sessions", Session)
        # By session, at their start.
        self._runs = store.collection("agent_runs", AgentRun)
        self._facts = store.collection("facts", Fact)
        self._clock = clock
        # `add_fact` counts, then adds: one at a time keeps the cap.
        self._adding_fact = asyncio.Lock()

    # -- sessions -------------------------------------------------------------------

    async def current_session(self, client: str, idle: float) -> str:
        """The client's conversation, or a new one after `idle` seconds without a run."""
        return await self.recent_session(client, idle) or await self.new_session(client)

    async def recent_session(self, client: str, idle: float) -> str | None:
        latest = await self._sessions.list(group=client, newest_first=True, limit=1)
        if latest and self._clock() - latest[0].last_at < idle:
            return latest[0].id
        return None

    async def new_session(self, client: str) -> str:
        now = self._clock()
        session = Session(id=uuid.uuid4().hex, client=client, created_at=now, last_at=now)
        await self._sessions.put(session.id, session, group=client, at=now)
        return session.id

    async def conversations(self, limit: int) -> list[Session]:
        sessions = await self._sessions.list(newest_first=True)
        return [session for session in sessions if session.runs][:limit]

    async def conversation(self, id: str) -> Session | None:
        session = await self._sessions.get(id)
        return session if session is not None and session.runs else None

    async def delete_conversation(self, id: str) -> bool:
        """False when there is no such session."""
        deleted = await self._sessions.delete(id) > 0
        await self._runs.delete(group=id)
        return deleted

    # -- runs -----------------------------------------------------------------------

    async def save_run(self, run: AgentRun) -> None:
        await self._runs.put(run.id, run, group=run.session, at=run.started_at)
        session = await self._sessions.get(run.session)
        if session is None:
            return
        counted = session.model_copy(
            update={
                "title": session.title or run.request,
                "runs": session.runs + 1,
                "last_at": max(session.last_at, run.started_at + run.duration),
            }
        )
        await self._sessions.put(counted.id, counted, group=counted.client, at=counted.last_at)

    async def run(self, id: str) -> AgentRun | None:
        return await self._runs.get(id)

    async def session_runs(self, session: str) -> list[AgentRun]:
        """The session's runs, the oldest first."""
        return list(await self._runs.list(group=session))

    async def runs(self, limit: int) -> list[AgentRun]:
        """The latest runs, newest first."""
        return list(await self._runs.list(newest_first=True, limit=limit))

    async def runs_since(self, at: float) -> int:
        return await self._runs.count(since=at)

    async def prune(self, *, before: float) -> None:
        """Forget runs that started and sessions that ended before `before`, and count again
        the runs of the sessions that stay."""
        await self._sessions.delete(before=before)
        await self._runs.delete(before=before)
        for session in await self._sessions.list():
            runs = await self._runs.count(group=session.id)
            if runs == session.runs:
                continue
            oldest = await self._runs.list(group=session.id, limit=1)
            recounted = session.model_copy(
                update={"runs": runs, "title": oldest[0].request if oldest else ""}
            )
            await self._sessions.put(session.id, recounted, group=session.client)

    # -- facts ----------------------------------------------------------------------

    async def facts(self) -> list[Fact]:
        """In the order they were remembered."""
        return list(await self._facts.list())

    async def add_fact(self, text: str, *, run: str | None = None) -> Fact | None:
        """None when the list is full: an owner removes some first."""
        async with self._adding_fact:
            if await self._facts.count() >= MAX_FACTS:
                return None
            now = self._clock()
            fact = Fact(id=uuid.uuid4().hex, text=text, created_at=now, run=run)
            await self._facts.put(fact.id, fact, at=now)
            return fact

    async def delete_fact(self, id: str) -> bool:
        return await self._facts.delete(id) > 0
