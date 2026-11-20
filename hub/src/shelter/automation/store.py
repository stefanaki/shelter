"""Where automations and their runs are kept: the hub's `automations` and `automation_runs`
tables (§4.7). Rows hold local ids; runs come back with their automation's entity id."""

import logging

from pydantic import ValidationError
from sqlalchemy import delete, func, select

from shelter.automation.model import SavedAutomation
from shelter.automation.runs import Run
from shelter.db import Database
from shelter.db.tables import AutomationRow, AutomationRunRow
from shelter.validation import summarize

log = logging.getLogger(__name__)


class AutomationStore:
    def __init__(self, db: Database, connection: str) -> None:
        self._db = db
        self._connection = connection

    async def automations(self) -> list[SavedAutomation]:
        """Every saved automation, oldest first."""
        async with self._db.session() as session:
            rows = await session.scalars(select(AutomationRow).order_by(AutomationRow.created_at))
            found: list[SavedAutomation] = []
            for r in rows:
                try:
                    found.append(
                        SavedAutomation.model_validate(
                            {
                                "id": r.id,
                                "name": r.name,
                                "enabled": r.enabled,
                                "triggers": r.triggers,
                                "conditions": r.conditions,
                                "steps": r.steps,
                            }
                        )
                    )
                except ValidationError as err:
                    # Kept, so it loads again once the model accepts it.
                    log.warning("automation %s no longer fits: %s", r.id, summarize(err, "it"))
            return found

    async def put(self, automation: SavedAutomation, now: float) -> None:
        values = automation.model_dump(mode="json", exclude={"id"})
        async with self._db.session.begin() as session:
            row = await session.get(AutomationRow, automation.id)
            if row is None:
                session.add(
                    AutomationRow(id=automation.id, created_at=now, updated_at=now, **values)
                )
                return
            for key, value in values.items():
                setattr(row, key, value)
            row.updated_at = now

    async def delete(self, automation: str) -> None:
        """Forget the automation and its runs."""
        async with self._db.session.begin() as session:
            await session.execute(delete(AutomationRow).where(AutomationRow.id == automation))
            await session.execute(
                delete(AutomationRunRow).where(AutomationRunRow.automation == automation)
            )

    async def add_run(self, automation: str, run: Run) -> None:
        values = run.model_dump(mode="json", exclude={"automation"})
        async with self._db.session.begin() as session:
            session.add(AutomationRunRow(automation=automation, **values))

    async def drop_runs(self, *, before: float) -> None:
        """Forget the runs that started before `before`."""
        async with self._db.session.begin() as session:
            await session.execute(
                delete(AutomationRunRow).where(AutomationRunRow.started_at < before)
            )

    async def runs(self, automation: str, limit: int) -> list[Run]:
        """The automation's latest runs, newest first."""
        stmt = (
            select(AutomationRunRow)
            .where(AutomationRunRow.automation == automation)
            .order_by(AutomationRunRow.started_at.desc())
            .limit(limit)
        )
        async with self._db.session() as session:
            return [self._run(row) for row in await session.scalars(stmt)]

    async def last_runs(self) -> dict[str, Run]:
        """The latest run of each automation, by its local id."""
        latest = (
            select(AutomationRunRow.automation, func.max(AutomationRunRow.started_at).label("at"))
            .group_by(AutomationRunRow.automation)
            .subquery()
        )
        stmt = select(AutomationRunRow).join(
            latest,
            (AutomationRunRow.automation == latest.c.automation)
            & (AutomationRunRow.started_at == latest.c.at),
        )
        async with self._db.session() as session:
            return {row.automation: self._run(row) for row in await session.scalars(stmt)}

    def _run(self, row: AutomationRunRow) -> Run:
        return Run.model_validate(
            {
                "id": row.id,
                "automation": f"{self._connection}.{row.automation}",
                "name": row.name,
                "cause": row.cause,
                "started_at": row.started_at,
                "duration": row.duration,
                "outcome": row.outcome,
                "steps": row.steps,
            }
        )
