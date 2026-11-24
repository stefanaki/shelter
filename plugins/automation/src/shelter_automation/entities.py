"""The `automation` entity: one per saved automation. One without triggers is a scene (D14):
it runs only when asked, guests included."""

from typing import Annotated, Protocol

from pydantic import Field
from shelter_core import Entity, State, Timestamp, action, query

from shelter_automation.model import SavedAutomation
from shelter_automation.runs import Outcome, Run
from shelter_automation.summary import summary


class AutomationState(State):
    enabled: bool = Field(default=True, description="Off: its triggers do not fire")
    triggers: int = Field(default=0, ge=0, description="How many triggers; 0 is a scene")
    steps: int = Field(default=0, ge=0, description="How many steps")
    summary: str = Field(default="", description="When and what, in English")
    running: bool = Field(default=False, description="A run is in progress")
    next_run: Timestamp | None = Field(
        default=None, description="When a time or sun trigger next fires"
    )
    last_run: Timestamp | None = Field(default=None, description="When it last ran")
    last_outcome: Outcome | None = Field(
        default=None, description="ok, partial (some steps failed) or failed (all did)"
    )
    last_error: str | None = Field(default=None, description="The first failed step's error")

    @property
    def scene(self) -> bool:
        return self.triggers == 0


def automation_state(
    saved: SavedAutomation, *, running: bool, next_run: float | None, last: Run | None
) -> AutomationState:
    return AutomationState(
        enabled=saved.enabled,
        triggers=len(saved.triggers),
        steps=len(saved.steps),
        summary=summary(saved),
        running=running,
        next_run=next_run,
        last_run=last.started_at if last else None,
        last_outcome=last.outcome if last else None,
        last_error=last.error if last else None,
    )


class Keeper(Protocol):
    """What an automation asks of the connection that keeps it, by its local id."""

    async def run_now(self, local_id: str) -> Run: ...

    async def set_enabled(self, local_id: str, enabled: bool) -> None: ...

    async def delete(self, local_id: str) -> None: ...

    async def latest_runs(self, local_id: str, limit: int) -> list[Run]: ...

    def saved(self, local_id: str) -> SavedAutomation: ...


class Automation(Entity[AutomationState]):
    def __init__(self, local_id: str, *, name: str, scene: bool, keeper: Keeper) -> None:
        super().__init__(local_id, name=name, guests=scene)
        self._keeper = keeper

    @action(
        "Run an automation's or a scene's steps now, without waiting for a trigger or "
        "checking the conditions. Returns each step's result.",
        guests=True,
        timeout=3600.0,
    )
    async def run(self) -> Run:
        return await self._keeper.run_now(self.local_id)

    @action("Switch an automation's triggers on or off")
    async def enable(self, enabled: bool) -> None:
        await self._keeper.set_enabled(self.local_id, enabled)

    @action("Delete an automation or a scene", confirm=True, ui=False)
    async def delete(self) -> None:
        await self._keeper.delete(self.local_id)

    @query("An automation's latest runs, newest first: why, when, each step's result", ui=False)
    async def runs(self, limit: Annotated[int, Field(ge=1, le=100)] = 20) -> list[Run]:
        return await self._keeper.latest_runs(self.local_id, limit)

    @query("An automation or a scene as saved, in the shape `save` takes", ui=False)
    async def definition(self) -> SavedAutomation:
        return self._keeper.saved(self.local_id)
