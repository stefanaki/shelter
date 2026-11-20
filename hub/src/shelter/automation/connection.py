"""The automations connection: each saved automation is an `automation` entity, and its
operations save, change, run and delete them (§6.1).

Steps are checked with `catalog.validate` when saved and run through `hub.run`: as the hub,
since an owner approved them by saving.
"""

import asyncio
import logging
import time
import uuid
from typing import Annotated, ClassVar

from pydantic import Field
from shelter_core import (
    Connection,
    InvalidArguments,
    NotFound,
    OperationFailed,
    Ref,
    Scope,
    Step,
    action,
    query,
)
from shelter_core.automation import Automation

from shelter.automation.model import (
    Conditions,
    Delay,
    Name,
    SavedAutomation,
    Steps,
    SunCondition,
    SunTrigger,
    Triggers,
    slug,
)
from shelter.automation.runs import Run, outcome, run_steps
from shelter.automation.settings import AutomationSettings
from shelter.automation.store import AutomationStore
from shelter.automation.summary import summary
from shelter.operations import KERNEL_NAMESPACES
from shelter.scope import hub_database

DAY = 86400.0


class Automations(Connection[AutomationSettings]):
    # Under `automation.run`'s timeout, so a run by hand that runs long is still recorded.
    run_seconds: ClassVar[float] = 3000.0

    def __init__(self, scope: Scope, settings: AutomationSettings) -> None:
        super().__init__(scope, settings)
        self._store = AutomationStore(hub_database(scope), self.id)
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

    async def start(self) -> None:
        await self._store.drop_runs(before=self._keep_after())
        self._last = await self._store.last_runs()
        for saved in await self._store.automations():
            self._saved[saved.id] = saved
            self._made[saved.id] = object()
            self._publish(saved, added=True)

    async def stop(self) -> None:
        self._stopped = True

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
        if conditions and not triggers:
            raise InvalidArguments("conditions need a trigger: a scene runs only when asked")
        sun = any(isinstance(t, SunTrigger) for t in triggers) or any(
            isinstance(c, SunCondition) for c in conditions
        )
        if sun and not self.settings.located:
            raise InvalidArguments(
                "sunrise and sunset need the home's location: set latitude and longitude "
                "in config.toml [automation]"
            )
        self._check_steps(steps)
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
            self.entities.remove(local)

    @action("Switch an automation's triggers on or off")
    async def enable(self, automation: Ref[Automation], enabled: bool) -> None:
        async with self._lock:
            local = self._known(automation.id)
            saved = self._saved[local].model_copy(update={"enabled": enabled})
            await self._store.put(saved, self.now())
            self._saved[local] = saved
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

    # -- saving -------------------------------------------------------------------------

    def _check_steps(self, steps: list[Step | Delay]) -> None:
        catalog = self.hub.catalog
        for n, step in enumerate(steps, 1):
            if isinstance(step, Delay):
                continue
            where = f"step {n} ({step.op})"
            try:
                spec = catalog.spec(step.op)
            except NotFound:
                raise InvalidArguments(f"{where}: no such operation") from None
            if step.op.partition(".")[0] in KERNEL_NAMESPACES:
                raise InvalidArguments(f"{where}: the hub's own operations cannot be steps")
            if spec.meta.confirm:
                raise InvalidArguments(f"{where}: it asks a person first, so it cannot run alone")
            try:
                catalog.validate(step.op, step.args)
            except (InvalidArguments, NotFound) as err:
                raise InvalidArguments(f"step {n}: {err}") from None

    def _known(self, ref: str) -> str:
        """The local id of a saved automation, from it or its entity id."""
        prefix = f"{self.id}."
        local = ref.removeprefix(prefix)
        if local not in self._saved:
            raise NotFound(f"no automation {ref!r}")
        return local

    # -- running ------------------------------------------------------------------------

    async def _run(self, local: str, cause: str) -> Run:
        saved = self._saved[local]
        if local in self._running:
            raise OperationFailed(f"{saved.name} is already running")
        made = self._made[local]
        token = self._running[local] = object()
        self._republish(local)
        started, clock = self.now(), time.monotonic()
        try:
            results = await run_steps(self.hub, saved.steps, seconds=self.run_seconds)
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
            self._last[local] = run
            self._republish(local)
            try:
                await self._store.add_run(local, run)
                await self._store.drop_runs(before=self._keep_after())
            except Exception:
                self.log.exception("could not keep the run of %s", local)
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
                last_run=last.started_at if last else None,
                last_outcome=last.outcome if last else None,
                last_error=last.error if last else None,
            )
        )
