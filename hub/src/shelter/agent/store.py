"""Where the agent keeps conversations, runs and remembered facts: the hub's `agent_*`
tables."""

import logging
import uuid
from collections.abc import Callable

from pydantic import JsonValue, ValidationError
from sqlalchemy import Select, delete, func, select

from shelter.agent.messages import Message
from shelter.agent.records import AgentRun, Conversation, Fact, Shown, Step
from shelter.db import Database
from shelter.db.tables import AgentFactRow, AgentRunRow, AgentSessionRow
from shelter.validation import summarize

log = logging.getLogger(__name__)

MAX_FACTS = 50


class AgentStore:
    def __init__(self, db: Database, clock: Callable[[], float]) -> None:
        self._db = db
        self._clock = clock

    # -- sessions -------------------------------------------------------------------

    async def current_session(self, client: str, idle: float) -> str:
        """The client's conversation, or a new one after `idle` seconds without a run."""
        return await self.recent_session(client, idle) or await self.new_session(client)

    async def recent_session(self, client: str, idle: float) -> str | None:
        """The client's conversation unless it has been idle for `idle` seconds."""
        async with self._db.session() as session:
            row = await session.scalar(
                select(AgentSessionRow)
                .where(AgentSessionRow.client_id == client)
                .order_by(AgentSessionRow.last_at.desc())
                .limit(1)
            )
        if row is not None and self._clock() - row.last_at < idle:
            return row.id
        return None

    async def new_session(self, client: str) -> str:
        now = self._clock()
        row = AgentSessionRow(id=uuid.uuid4().hex, client_id=client, created_at=now, last_at=now)
        async with self._db.session.begin() as session:
            session.add(row)
        return row.id

    async def conversations(self, limit: int) -> list[Conversation]:
        """Sessions with at least one run, the latest first."""
        return await self._conversations(
            _counted().order_by(AgentSessionRow.last_at.desc()).limit(limit)
        )

    async def conversation(self, id: str) -> Conversation | None:
        """The session, while it has a run."""
        found = await self._conversations(_counted().where(AgentSessionRow.id == id))
        return found[0] if found else None

    async def _conversations(self, counted: Select[AgentSessionRow, int]) -> list[Conversation]:
        async with self._db.session() as session:
            rows = [(row, int(runs)) for row, runs in (await session.execute(counted)).all()]
            requests = await session.execute(
                select(AgentRunRow.session_id, AgentRunRow.request)
                .where(AgentRunRow.session_id.in_([row.id for row, _ in rows]))
                .order_by(AgentRunRow.started_at.desc())
            )
            # Newest first, so the first request is written last.
            titles = {id: request for id, request in requests}
        return [
            Conversation(
                id=row.id,
                client=row.client_id,
                created_at=row.created_at,
                last_at=row.last_at,
                title=titles.get(row.id, ""),
                runs=runs,
            )
            for row, runs in rows
        ]

    async def delete_conversation(self, id: str) -> bool:
        """Forget a session and its runs. False when there is no such session."""
        async with self._db.session.begin() as session:
            await session.execute(delete(AgentRunRow).where(AgentRunRow.session_id == id))
            row = await session.get(AgentSessionRow, id)
            if row is None:
                return False
            await session.delete(row)
            return True

    # -- runs -----------------------------------------------------------------------

    async def save_run(self, run: AgentRun) -> None:
        def dump(value: list[Message] | list[Step] | list[Shown]) -> list[JsonValue]:
            return [item.model_dump(mode="json") for item in value]

        async with self._db.session.begin() as session:
            session.add(
                AgentRunRow(
                    id=run.id,
                    session_id=run.session,
                    client_id=run.client,
                    role=run.role,
                    model=run.model,
                    started_at=run.started_at,
                    duration=run.duration,
                    outcome=run.outcome,
                    error=run.error,
                    spoken=run.spoken,
                    request=run.request,
                    reply=run.reply,
                    messages=dump(run.messages),
                    steps=dump(run.steps),
                    shown=dump(run.shown),
                    input_tokens=run.input_tokens,
                    output_tokens=run.output_tokens,
                )
            )
            row = await session.get(AgentSessionRow, run.session)
            if row is not None:
                row.last_at = max(row.last_at, run.started_at + run.duration)

    async def run(self, id: str) -> AgentRun | None:
        async with self._db.session() as session:
            row = await session.get(AgentRunRow, id)
        return None if row is None else _valid(row)

    async def session_runs(self, session: str) -> list[AgentRun]:
        """The session's runs, the oldest first."""
        return await self._runs(
            select(AgentRunRow)
            .where(AgentRunRow.session_id == session)
            .order_by(AgentRunRow.started_at)
        )

    async def runs(self, limit: int) -> list[AgentRun]:
        """The latest runs, newest first."""
        return await self._runs(
            select(AgentRunRow).order_by(AgentRunRow.started_at.desc()).limit(limit)
        )

    async def runs_since(self, at: float) -> int:
        count = select(func.count()).select_from(AgentRunRow).where(AgentRunRow.started_at >= at)
        async with self._db.session() as session:
            return int(await session.scalar(count) or 0)

    async def prune(self, *, before: float) -> None:
        """Forget runs that started and sessions that ended before `before`."""
        async with self._db.session.begin() as session:
            await session.execute(delete(AgentRunRow).where(AgentRunRow.started_at < before))
            await session.execute(delete(AgentSessionRow).where(AgentSessionRow.last_at < before))

    async def _runs(self, query: Select[AgentRunRow]) -> list[AgentRun]:
        async with self._db.session() as session:
            rows = list(await session.scalars(query))
        return [run for row in rows if (run := _valid(row)) is not None]

    # -- facts ----------------------------------------------------------------------

    async def facts(self) -> list[Fact]:
        async with self._db.session() as session:
            rows = await session.scalars(select(AgentFactRow).order_by(AgentFactRow.id))
            return [_fact(row) for row in rows]

    async def add_fact(self, text: str, *, run: str | None = None) -> Fact | None:
        """None when the list is full: an owner removes some first."""
        async with self._db.session.begin() as session:
            count = await session.scalar(select(func.count()).select_from(AgentFactRow))
            if (count or 0) >= MAX_FACTS:
                return None
            row = AgentFactRow(text=text, created_at=self._clock(), run_id=run)
            session.add(row)
            await session.flush()
            return _fact(row)

    async def delete_fact(self, id: int) -> bool:
        async with self._db.session.begin() as session:
            row = await session.get(AgentFactRow, id)
            if row is None:
                return False
            await session.delete(row)
            return True


def _counted() -> Select[AgentSessionRow, int]:
    return (
        select(AgentSessionRow, func.count(AgentRunRow.id))
        .join(AgentRunRow, AgentRunRow.session_id == AgentSessionRow.id)
        .group_by(AgentSessionRow.id)
    )


def _valid(row: AgentRunRow) -> AgentRun | None:
    try:
        return _run(row)
    except ValidationError as err:
        # Kept, so it reads again once the model accepts it.
        log.warning("agent run %s no longer fits: %s", row.id, summarize(err, "it"))
        return None


def _run(row: AgentRunRow) -> AgentRun:
    return AgentRun.model_validate(
        {
            "id": row.id,
            "session": row.session_id,
            "client": row.client_id,
            "role": row.role,
            "model": row.model,
            "started_at": row.started_at,
            "duration": row.duration,
            "outcome": row.outcome,
            "error": row.error,
            "spoken": row.spoken,
            "request": row.request,
            "reply": row.reply,
            "messages": row.messages,
            "steps": row.steps,
            "shown": row.shown,
            "input_tokens": row.input_tokens,
            "output_tokens": row.output_tokens,
        }
    )


def _fact(row: AgentFactRow) -> Fact:
    return Fact(id=row.id, text=row.text, created_at=row.created_at, run=row.run_id)
