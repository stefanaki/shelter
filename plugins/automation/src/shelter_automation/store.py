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
        await self._automations.delete(automation)
        await self._runs.delete(group=automation)

    async def add_run(self, automation: str, run: Run) -> None:
        await self._runs.put(run.id, run, group=automation, at=run.started_at)

    async def drop_runs(self, *, before: float) -> None:
        await self._runs.delete(before=before)

    async def runs(self, automation: str, limit: int) -> list[Run]:
        """The automation's latest runs, newest first."""
        return list(await self._runs.list(group=automation, newest_first=True, limit=limit))

    async def last_run(self, automation: str) -> Run | None:
        latest = await self.runs(automation, 1)
        return latest[0] if latest else None
