"""The automations connection: each saved automation is an `automation` entity, and its
operations save, change, run and delete them (§6.1).

Steps are checked with `catalog.validate` when saved and run through `hub.run`: as the hub,
since an owner approved them by saving. Time and sun triggers are checked once a minute
against local wall time; state triggers fire on a change of a watched entity's value.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import Sequence
from datetime import tzinfo
from typing import Annotated, ClassVar

from pydantic import Field
from shelter_core import (
    Connection,
    EntityState,
    NotFound,
    OperationFailed,
    Page,
    Ref,
    Scope,
    action,
    query,
)
from shelter_core.automation import Automation

from shelter.automation.checks import check
from shelter.automation.conditions import holds
from shelter.automation.model import Conditions, Name, SavedAutomation, Steps, Triggers, slug
from shelter.automation.references import fill
from shelter.automation.runs import Run, outcome, run_steps
from shelter.automation.schedule import Schedule
from shelter.automation.settings import AutomationSettings
from shelter.automation.steps import StepOperation, step_operations
from shelter.automation.store import AutomationStore
from shelter.automation.summary import summary
from shelter.automation.ticker import MINUTE, Ticker, minute_of
from shelter.automation.triggers import Change, StateTriggers, change_of
from shelter.scope import hub_database

DAY = 86400.0


class Automations(Connection[AutomationSettings]):
    # Under `automation.run`'s timeout, so a run by hand that runs long is still recorded.
    run_seconds: ClassVar[float] = 3000.0
    # The home's time zone (None: the system's); a seam for tests, as `now` is.
    tz: ClassVar[tzinfo | None] = None

    def __init__(self, scope: Scope, settings: AutomationSettings) -> None:
        super().__init__(scope, settings)
        self._store = AutomationStore(hub_database(scope), self.id)
        self._schedule = Schedule(self.tz, settings.location)
        self._ticker = Ticker(self._schedule)
        self._state_triggers = StateTriggers()
        self._saved: dict[str, SavedAutomation] = {}
        self._last: dict[str, Run] = {}
        # Local id -> a token made when the id was saved new, so a run outlived by a delete
        # is not kept for a later automation of the same id.
        self._made: dict[str, object] = {}
        # Local id -> the token of the run under way.
        self._running: dict[str, object] = {}
        # Changes and run records one at a time: two new names never get one id, and a run
        # is kept only if its automation was not deleted meanwhile.
        self._lock = asyncio.Lock()
        # A run by hand goes on in its caller's task after a stop; its entity stays offline.
        self._stopped = False

    def now(self) -> float:
        return time.time()

    async def next_minute(self) -> None:  # the ticker's clock seam, for tests
        await asyncio.sleep(MINUTE - self.now() % MINUTE + 0.05)

    async def start(self) -> None:
        await self._store.drop_runs(before=self._keep_after())
        self._last = await self._store.last_runs()
        for saved in await self._store.automations():
            self._saved[saved.id] = saved
            self._made[saved.id] = object()
            self._publish(saved, added=True)
        self._state_triggers.index(self._saved.values())
        self.hub.on_change(self._changed)
        self.spawn(self._minutes())

    async def stop(self) -> None:
        self._stopped = True

    def pages(self) -> Sequence[Page]:
        # Scenes stay on home, where guests run them too.
        return [
            Page(
                "automations",
                {"en": "Automations", "el": "Αυτοματισμοί"},
                icon="automation",
                entities=[local for local, saved in self._saved.items() if not saved.scene],
                queries=["runs", "definition", "operations"],
            )
        ]

    # -- operations ---------------------------------------------------------------------

    @action(
        "Make an automation or a scene, or change one (give `automation`). Use operation ids "
        "and arguments from your tools; it runs them as given.",
        confirm=True,
        ui=False,
    )
    async def save(
        self,
        name: Name,
        steps: Steps,
        triggers: Triggers | None = None,
        conditions: Conditions | None = None,
        enabled: bool | None = None,
        automation: Annotated[
            str | None, Field(description="The one to change, e.g. automation.morning")
        ] = None,
    ) -> dict[str, str]:
        triggers, conditions = triggers or [], conditions or []
        check(
            self.hub,
            located=self.settings.located,
            triggers=triggers,
            conditions=conditions,
            steps=steps,
        )
        async with self._lock:
            local = self._known(automation) if automation else slug(name, set(self._saved))
            if enabled is None:
                kept = self._saved.get(local)
                enabled = kept.enabled if kept else True
            saved = SavedAutomation(
                id=local,
                name=name,
                enabled=enabled,
                triggers=triggers,
                conditions=conditions,
                steps=steps,
            )
            await self._store.put(saved, self.now())
            self._saved[local] = saved
            self._made.setdefault(local, object())
            self._state_triggers.index(self._saved.values())
            self._publish(saved, added=True)
        return {"saved": f"{self.id}.{local}"}

    @action("Delete an automation or a scene", confirm=True, ui=False)
    async def delete(self, automation: Ref[Automation]) -> None:
        async with self._lock:
            local = self._known(automation.id)
            await self._store.delete(local)
            del self._saved[local]
            del self._made[local]
            self._running.pop(local, None)
            self._last.pop(local, None)
            self._state_triggers.index(self._saved.values())
            self.entities.remove(local)

    @action("Switch an automation's triggers on or off")
    async def enable(self, automation: Ref[Automation], enabled: bool) -> None:
        async with self._lock:
            local = self._known(automation.id)
            saved = self._saved[local].model_copy(update={"enabled": enabled})
            await self._store.put(saved, self.now())
            self._saved[local] = saved
            self._state_triggers.index(self._saved.values())
            self._publish(saved)

    @action(
        "Run an automation's or a scene's steps now, without waiting for a trigger or "
        "checking the conditions. Returns each step's result.",
        guests=True,
        timeout=3600.0,
    )
    async def run(self, automation: Ref[Automation]) -> Run:
        return await self._run(self._known(automation.id), "by hand")

    @query("An automation's latest runs, newest first: why, when, each step's result", ui=False)
    async def runs(
        self, automation: Ref[Automation], limit: Annotated[int, Field(ge=1, le=100)] = 20
    ) -> list[Run]:
        return await self._store.runs(self._known(automation.id), limit)

    @query("An automation or a scene as saved, in the shape `save` takes", ui=False)
    async def definition(self, automation: Ref[Automation]) -> SavedAutomation:
        return self._saved[self._known(automation.id)]

    @query("The actions a step may use, with the JSON Schema of their arguments", ui=False)
    async def operations(self) -> list[StepOperation]:
        return step_operations(self.hub.catalog)

    # -- saving -------------------------------------------------------------------------

    def _known(self, ref: str) -> str:
        """The local id of a saved automation, from it or its entity id."""
        prefix = f"{self.id}."
        local = ref.removeprefix(prefix)
        if local not in self._saved:
            raise NotFound(f"no automation {ref!r}")
        return local

    # -- triggers -----------------------------------------------------------------------

    async def _minutes(self) -> None:
        previous = minute_of(self.now())  # the minute it starts in does not fire
        while True:
            await self.next_minute()
            minute = minute_of(self.now())
            for firing in self._ticker.tick(previous, minute, self._saved.values()):
                try:
                    self._fire(firing.automation, firing.cause, None)
                except Exception:  # one automation's bug must not stop the ticker
                    self.log.exception("%s (%s): firing failed", firing.automation, firing.cause)
            previous = max(previous, minute)
            for saved in self._saved.values():
                self._publish(saved)  # next_run moves on

    def _changed(self, entity: str, old: EntityState | None, new: EntityState) -> None:
        if not self._state_triggers.watches(entity):
            return
        change = change_of(entity, old, new)
        if change is None:
            return
        for firing in self._state_triggers.fired(change):
            self._fire(firing.automation, firing.cause, firing.change)

    def _fire(self, local: str, cause: str, change: Change | None) -> None:
        """A trigger fired: if the conditions hold, run in a task of the connection's, so a
        stop ends it."""
        saved = self._saved[local]
        if local in self._running:
            self.log.info("%s (%s): skipped, it is still running", local, cause)
            return
        now = self.now()
        if not all(holds(c, self.hub.state, self._schedule, now) for c in saved.conditions):
            self.log.debug("%s (%s): its conditions do not hold", local, cause)
            return
        self.spawn(self._fired(local, cause, change))

    async def _fired(self, local: str, cause: str, change: Change | None) -> None:
        # Raising here would crash the connection.
        if local not in self._saved:
            return
        try:
            await self._run(local, cause, change)
        except OperationFailed as err:  # fired twice at once: the other run won
            self.log.info("%s (%s): skipped: %s", local, cause, err)
        except Exception:
            self.log.exception("%s (%s): the run failed", local, cause)

    # -- running ------------------------------------------------------------------------

    async def _run(self, local: str, cause: str, change: Change | None = None) -> Run:
        saved = self._saved[local]
        if local in self._running:
            raise OperationFailed(f"{saved.name} is already running")
        made = self._made[local]
        token = self._running[local] = object()
        self._republish(local)
        started, clock = self.now(), time.monotonic()
        try:
            steps = fill(saved.steps, change)
            results = await run_steps(self.hub, steps, seconds=self.run_seconds)
        finally:
            if self._running.get(local) is token:
                del self._running[local]
            self._republish(local)
        run = Run(
            id=uuid.uuid4().hex,
            automation=f"{self.id}.{local}",
            name=saved.name,
            cause=cause,
            started_at=started,
            duration=round(time.monotonic() - clock, 3),
            outcome=outcome(results),
            steps=results,
        )
        async with self._lock:
            if self._made.get(local) is not made:
                return run
            # Stored before its entity says it ran, so a UI that reloads the runs finds it.
            try:
                await self._store.add_run(local, run)
                await self._store.drop_runs(before=self._keep_after())
            except Exception:
                self.log.exception("could not keep the run of %s", local)
            self._last[local] = run
            self._republish(local)
        error = f": {run.error}" if run.error else ""
        level = logging.INFO if run.outcome == "ok" else logging.WARNING
        self.log.log(level, "%s (%s): %s%s", local, cause, run.outcome, error)
        return run

    def _keep_after(self) -> float:
        return self.now() - self.settings.keep_days * DAY

    # -- entities -----------------------------------------------------------------------

    def _republish(self, local: str) -> None:
        saved = self._saved.get(local)
        if saved is not None:
            self._publish(saved)

    def _publish(self, saved: SavedAutomation, *, added: bool = False) -> None:
        if self._stopped:
            return
        if added:
            self.entities.add(saved.id, Automation, saved.name, guests=saved.scene)
        last = self._last.get(saved.id)
        self.entities[saved.id].set(
            Automation(
                enabled=saved.enabled,
                triggers=len(saved.triggers),
                steps=len(saved.steps),
                summary=summary(saved),
                running=saved.id in self._running,
                next_run=self._schedule.next_run(saved.triggers, self.now())
                if saved.enabled
                else None,
                last_run=last.started_at if last else None,
                last_outcome=last.outcome if last else None,
                last_error=last.error if last else None,
            )
        )
