import asyncio
import logging
import time
import uuid
from collections.abc import Awaitable, Callable, Sequence
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue
from shelter_core import Call, Hub, InvalidArguments, ShelterError, describe_error

from shelter_automation.model import Delay
from shelter_automation.steps import refusal

log = logging.getLogger(__name__)

type Sleep = Callable[[float], Awaitable[None]]
type Outcome = Literal["ok", "partial", "failed"]


class StepResult(BaseModel):
    """One step's result: an operation call (`target`, `op`) or a wait (`delay`)."""

    model_config = ConfigDict(frozen=True)

    target: str | None = None
    op: str | None = None
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
    delay: float | None = None
    ok: bool
    error: str | None = None
    duration: float = Field(description="Seconds")


class Run(BaseModel):
    """One run of an automation: why, when, and each step's result."""

    model_config = ConfigDict(frozen=True)

    id: str
    automation: str = Field(description="Its entity id")
    name: str
    cause: str
    started_at: float = Field(description="Epoch s")
    duration: float = Field(description="Seconds")
    outcome: Outcome
    steps: list[StepResult]

    @property
    def error(self) -> str | None:
        """The first failed step's error."""
        return next((s.error for s in self.steps if not s.ok), None)


async def run_automation(
    hub: Hub,
    steps: Sequence[Call | Delay],
    *,
    automation: str,
    name: str,
    cause: str,
    started_at: float,
    seconds: float,
) -> Run:
    """Run the steps of the automation `automation` (its entity id) and record the run."""
    clock = time.monotonic()
    results = await run_steps(hub, steps, seconds=seconds)
    return Run(
        id=uuid.uuid4().hex,
        automation=automation,
        name=name,
        cause=cause,
        started_at=started_at,
        duration=round(time.monotonic() - clock, 3),
        outcome=outcome(results),
        steps=results,
    )


async def run_steps(
    hub: Hub, steps: Sequence[Call | Delay], *, seconds: float, sleep: Sleep = asyncio.sleep
) -> list[StepResult]:
    """Each step in order, through `hub.call` as confirmed: an owner approved the steps by
    saving them. A failed step is recorded and the next runs. After `seconds` the step under
    way and those after it fail."""
    results: list[StepResult] = []
    try:
        async with asyncio.timeout(seconds):
            await _run_steps(hub, steps, sleep, results)
    except TimeoutError:
        late = f"the run took over {seconds:g} s"
        # The step under way ran until the deadline; the ones after it never started.
        under_way = round(max(0.0, seconds - sum(r.duration for r in results)), 3)
        for n, s in enumerate(steps[len(results) :]):
            duration = under_way if n == 0 else 0.0
            results.append(
                StepResult(delay=s.delay, ok=False, error=late, duration=duration)
                if isinstance(s, Delay)
                else StepResult(
                    target=s.target, op=s.op, args=s.args, ok=False, error=late, duration=duration
                )
            )
    return results


async def _run_steps(
    hub: Hub, steps: Sequence[Call | Delay], sleep: Sleep, results: list[StepResult]
) -> None:
    for step in steps:
        started = time.monotonic()
        if isinstance(step, Delay):
            await sleep(step.delay)
            duration = round(time.monotonic() - started, 3)
            results.append(StepResult(delay=step.delay, ok=True, duration=duration))
            continue
        error: str | None = None
        try:
            # Re-check in case a plugin later marked the operation `confirm=True` or `ui=False`.
            if (why := refusal(hub.catalog.spec(step.op))) is not None:
                raise InvalidArguments(f"{step.op}: {why}")
            await hub.call(step.target, step.op, step.args, confirmed=True)
        except ShelterError as err:
            error = describe_error(err)
        except Exception as err:  # a bug in one plugin must not stop the other steps
            log.exception("step %s failed", step.op)
            error = describe_error(err)
        duration = round(time.monotonic() - started, 3)
        results.append(
            StepResult(
                target=step.target,
                op=step.op,
                args=step.args,
                ok=error is None,
                error=error,
                duration=duration,
            )
        )


def outcome(results: Sequence[StepResult]) -> Outcome:
    """`ok` when every call worked, `failed` when none did, else `partial`. Waits count for
    nothing."""
    calls = [r for r in results if r.op is not None]
    worked = sum(1 for r in calls if r.ok)
    if worked == len(calls):
        return "ok"
    return "failed" if worked == 0 else "partial"
