"""Where automations and their runs are kept: the collections `automations`, by local id, and
`runs`, grouped by their automation's local id at their start.

Each call is its own transaction, so the order of two calls decides what a crash between
them leaves: a run is kept before anything refers to it, and an automation goes before its
runs, so it never fires again after a crash. A crash then leaves only runs without an
automation, which nothing lists: a new automation of that id drops them before it is kept,
and age drops the rest."""

from shelter_core import Store

from shelter_automation.model import SavedAutomation
from shelter_automation.runs import Run


class AutomationStore:
    def __init__(self, store: Store) -> None:
        self._automations = store.collection("automations", SavedAutomation)
        self._runs = store.collection("runs", Run)

    async def automations(self) -> list[SavedAutomation]:
        """Every saved automation, oldest first."""
        return list(await self._automations.list())

    async def put(self, automation: SavedAutomation, *, new: bool) -> None:
        if new:
            await self._runs.delete(group=automation.id)
        await self._automations.put(automation.id, automation)

    async def delete(self, automation: str) -> None:
        """Forget the automation and its runs."""
        await self._automations.delete(automation)
        await self._runs.delete(group=automation)

    async def add_run(self, automation: str, run: Run) -> None:
        await self._runs.put(run.id, run, group=automation, at=run.started_at)

    async def drop_runs(self, *, before: float) -> None:
        """Forget the runs that started before `before`."""
        await self._runs.delete(before=before)

    async def runs(self, automation: str, limit: int) -> list[Run]:
        """The automation's latest runs, newest first."""
        return list(await self._runs.list(group=automation, newest_first=True, limit=limit))

    async def last_run(self, automation: str) -> Run | None:
        latest = await self.runs(automation, 1)
        return latest[0] if latest else None
