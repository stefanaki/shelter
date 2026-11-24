"""The automations connection: each saved automation is an `automation` entity. Saving and
the editor's lists are the connection's operations; the rest act on one automation and are
its entity's (§7.3).

Steps are checked with `catalog.validate` when saved and run through `hub.call`. Time and sun
triggers are checked once a minute against local wall time; state and event triggers fire on
a change or an event of a watched entity.
"""

import asyncio
import logging
import time
import uuid
from datetime import tzinfo
from typing import Annotated, ClassVar

from pydantic import Field
from shelter_core import (
    Change,
    Connection,
    ConnectionHost,
    EventEmitted,
    NotFound,
    OperationFailed,
    StateChanged,
    action,
    query,
)

from shelter_automation.checks import check
from shelter_automation.conditions import holds
from shelter_automation.entities import Automation, AutomationState
from shelter_automation.events import TypeEvents, type_events
from shelter_automation.model import Conditions, Name, SavedAutomation, Steps, Triggers, slug
from shelter_automation.references import Seen, fill
from shelter_automation.runs import Run, outcome, run_steps
from shelter_automation.schedule import Schedule
from shelter_automation.settings import AutomationSettings
from shelter_automation.steps import StepOperation, step_operations
from shelter_automation.store import AutomationStore
from shelter_automation.summary import summary
from shelter_automation.ticker import MINUTE, Ticker, minute_of
from shelter_automation.triggers import EntityTriggers, Firing

DAY = 86400.0


class Automations(Connection[AutomationSettings]):
    # Under the `run` operation's timeout, so a run that runs long is still recorded.
    run_seconds: ClassVar[float] = 3000.0
    # The home's time zone (None: the system's); a seam for tests, as `now` is.
    tz: ClassVar[tzinfo | None] = None

    def __init__(self, host: ConnectionHost[AutomationSettings]) -> None:
        super().__init__(host)
        self._store = AutomationStore(self.store)
        self._schedule = Schedule(self.tz, self.settings.location)
        self._ticker = Ticker(self._schedule)
        self._triggers = EntityTriggers()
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

    def now(self) -> float:
        return time.time()

    async def next_minute(self) -> None:  # the ticker's clock seam, for tests
        await asyncio.sleep(MINUTE - self.now() % MINUTE + 0.05)

    async def start(self) -> None:
        await self._store.drop_runs(before=self._keep_after())
        for saved in await self._store.automations():
            self._saved[saved.id] = saved
            self._made[saved.id] = object()
            last = await self._store.last_run(saved.id)
            if last is not None:
                self._last[saved.id] = last
            self._add(saved)
        self._triggers.index(self._saved.values())
        self.hub.watch(self._changed)
        self.spawn(self._minutes())

    # -- operations -----------------------------------------------------------------------

    @action(
        "Make an automation or a scene, or change one (give `automation`); its entity id. "
        "Use operation ids and arguments from your tools; it runs them as given. An edit "
        "keeps `enabled` unless it is given.",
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
    ) -> str:
        triggers, conditions = triggers or [], conditions or []
        check(
            self.hub,
            located=self.settings.location is not None,
            triggers=triggers,
            conditions=conditions,
            steps=steps,
        )
        async with self._lock:
            local = self._known(automation) if automation else slug(name, set(self._saved))
            kept = self._saved.get(local)
            if enabled is None:
                enabled = kept.enabled if kept else True
            saved = SavedAutomation(
                id=local,
                name=name,
                enabled=enabled,
                triggers=triggers,
                conditions=conditions,
                steps=steps,
            )
            await self._store.put(saved, new=kept is None)
            self._saved[local] = saved
            self._made.setdefault(local, object())
            self._triggers.index(self._saved.values())
            if kept is None:
                self._add(saved)
            elif (kept.name, kept.scene) != (saved.name, saved.scene):
                # An entity's name and its guests' default are fixed when it is added.
                self.remove(local)
                self._add(saved)
            else:
                self._publish(saved)
        return f"{self.id}.{local}"

    @query("The actions a step may use, with what each may target now and its form", ui=False)
    async def operations(self) -> list[StepOperation]:
        return step_operations(self.hub.catalog)

    @query("The events an event trigger may wait for, by entity type", ui=False)
    async def events(self) -> list[TypeEvents]:
        return type_events(self.hub.catalog)

    # -- what an automation's operations ask (`Keeper`) ---------------------------------

    async def run_now(self, local_id: str) -> Run:
        return await self._run(self._known(local_id), "by hand")

    async def set_enabled(self, local_id: str, enabled: bool) -> None:
        async with self._lock:
            local = self._known(local_id)
            saved = self._saved[local].model_copy(update={"enabled": enabled})
            await self._store.put(saved, new=False)
            self._saved[local] = saved
            self._triggers.index(self._saved.values())
            self._publish(saved)

    async def delete(self, local_id: str) -> None:
        async with self._lock:
            local = self._known(local_id)
            await self._store.delete(local)
            del self._saved[local]
            del self._made[local]
            self._running.pop(local, None)
            self._last.pop(local, None)
            self._triggers.index(self._saved.values())
            self.remove(local)

    async def latest_runs(self, local_id: str, limit: int) -> list[Run]:
        return await self._store.runs(self._known(local_id), limit)

    def saved(self, local_id: str) -> SavedAutomation:
        return self._saved[self._known(local_id)]

    def _known(self, automation: str) -> str:
        """The local id of a saved automation, from it or its entity id."""
        local = automation.removeprefix(f"{self.id}.")
        if local not in self._saved:
            raise NotFound(f"no automation {automation!r}")
        return local

    # -- triggers -------------------------------------------------------------------------

    async def _minutes(self) -> None:
        previous = minute_of(self.now())  # the minute it starts in does not fire
        while True:
            await self.next_minute()
            minute = minute_of(self.now())
            for firing in self._ticker.tick(previous, minute, self._saved.values()):
                try:
                    self._fire(firing)
                except Exception:  # one automation's bug must not stop the ticker
                    self.log.exception("%s (%s): firing failed", firing.automation, firing.cause)
            previous = max(previous, minute)
            for saved in self._saved.values():
                self._publish(saved)  # next_run moves on

    def _changed(self, change: Change) -> None:
        if isinstance(change, StateChanged):
            firings = self._triggers.changed(change)
        elif isinstance(change, EventEmitted):
            firings = self._triggers.emitted(change)
        else:
            return
        for firing in firings:
            self._fire(firing)

    def _fire(self, firing: Firing) -> None:
        """If the conditions hold, run in a task of the connection's, so a stop ends it."""
        local, cause = firing.automation, firing.cause
        saved = self._saved[local]
        if local in self._running:
            self.log.info("%s (%s): skipped, it is still running", local, cause)
            return
        now = self.now()
        if not all(holds(c, self.hub.state, self._schedule, now) for c in saved.conditions):
            self.log.debug("%s (%s): its conditions do not hold", local, cause)
            return
        self.spawn(self._fired(firing))

    async def _fired(self, firing: Firing) -> None:
        # Raising here would crash the connection.
        local, cause = firing.automation, firing.cause
        if local not in self._saved:
            return
        try:
            await self._run(local, cause, firing.seen)
        except OperationFailed as err:  # fired twice at once: the other run won
            self.log.info("%s (%s): skipped: %s", local, cause, err)
        except Exception:
            self.log.exception("%s (%s): the run failed", local, cause)

    # -- running --------------------------------------------------------------------------

    async def _run(self, local: str, cause: str, seen: Seen | None = None) -> Run:
        saved = self._saved[local]
        if local in self._running:
            raise OperationFailed(f"{saved.name} is already running")
        made = self._made[local]
        token = self._running[local] = object()
        self._republish(local)
        started, clock = self.now(), time.monotonic()
        try:
            steps = fill(saved.steps, seen)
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
            # Kept before its entity says it ran, so a UI that reloads the runs finds it.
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

    # -- entities -------------------------------------------------------------------------

    def _add(self, saved: SavedAutomation) -> None:
        self.add(Automation(saved.id, name=saved.name, scene=saved.scene, keeper=self))
        self._publish(saved)

    def _republish(self, local: str) -> None:
        saved = self._saved.get(local)
        if saved is not None:
            self._publish(saved)

    def _publish(self, saved: SavedAutomation) -> None:
        last = self._last.get(saved.id)
        next_run = self._schedule.next_run(saved.triggers, self.now()) if saved.enabled else None
        # After a stop the entity is detached, so a run by hand that goes on reports nothing.
        self.entities[saved.id].state = AutomationState(
            enabled=saved.enabled,
            triggers=len(saved.triggers),
            steps=len(saved.steps),
            summary=summary(saved),
            running=saved.id in self._running,
            next_run=next_run,
            last_run=last.started_at if last else None,
            last_outcome=last.outcome if last else None,
            last_error=last.error if last else None,
        )
