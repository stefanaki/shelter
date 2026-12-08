from collections.abc import Callable, Mapping
from typing import Annotated

from pydantic import Field, JsonValue
from shelter_core import InvalidArguments, OneOf, Range, State, Timestamp, Value, Within, action

from shelter_zigbee.entities.part import Part, choices, integer
from shelter_zigbee.exposes import Description, Expose, check_value
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec
from shelter_zigbee.timers import Timers

WARNING = "warning"
STOP = "stop"
# The device's setting (IAS WD's MaxDuration): the siren ends any alarm by then.
MAX_DURATION = "max_duration"
# The longest that Zigbee's warning command takes.
MAX_SECONDS = 65535


class SirenFeatures(Value):
    strobe: bool = Field(description="It flashes as it sounds")


class SirenState(State):
    alarm_until: Timestamp | None = Field(
        default=None, description="When the alarm it was last told to sound ends; None after stop"
    )
    modes: list[str] = Field(description="Such as burglar, fire or emergency")
    levels: list[str] = Field(description="Its sound levels, if it has them")
    strobe_levels: list[str] = Field(description="Its strobe's brightness levels, if it has them")
    strobe_duty_cycle_range: Range | None = Field(
        default=None, description="Each flash's share of the strobe's cycle, in tenths"
    )
    seconds_range: Range
    max_duration: int | None = Field(
        default=None,
        description="The device's Max duration setting, in seconds; it caps seconds_range",
    )
    features: SirenFeatures


class Siren(Part[SirenState]):
    def __init__(
        self,
        spec: EntitySpec,
        description: Description,
        link: Link,
        clock: Callable[[], float],
        timers: Timers,
    ) -> None:
        super().__init__(spec, description, link)
        self._clock = clock
        self._timers = timers
        self._alarm_until: float | None = None
        self._values: Mapping[str, JsonValue] = {}

    def show(self, values: Mapping[str, JsonValue], available: bool | None) -> None:
        self._values = values
        super().show(values, available)

    def read(self, values: Mapping[str, JsonValue]) -> SirenState:
        max_duration = integer(values.get(MAX_DURATION))
        return SirenState(
            alarm_until=self._alarm_until,
            modes=self._modes(),
            levels=choices(self._feature("level")),
            strobe_levels=choices(self._feature("strobe_level")),
            strobe_duty_cycle_range=_range(self._feature("strobe_duty_cycle")),
            seconds_range=self._seconds_range(max_duration),
            max_duration=max_duration,
            features=SirenFeatures(strobe=self._feature("strobe") is not None),
        )

    @action(
        "Sound a siren for some seconds. `mode`: the kind of alarm, its first one when not "
        "given; `level`: how loud; `strobe`: flash as well, `strobe_level` how brightly and "
        "`strobe_duty_cycle` how long each flash lasts, in tenths of its cycle.",
        guests=True,
    )
    async def alarm(
        self,
        seconds: Annotated[int, Within("seconds_range"), Field(ge=1, le=MAX_SECONDS)],
        mode: Annotated[str, OneOf("modes")] | None = None,
        level: Annotated[str, OneOf("levels")] | None = None,
        strobe: bool | None = None,
        strobe_level: Annotated[str, OneOf("strobe_levels")] | None = None,
        strobe_duty_cycle: Annotated[int, Within("strobe_duty_cycle_range")] | None = None,
    ) -> None:
        modes = self._modes()
        if mode is None and not modes:
            raise InvalidArguments(f"{self.name} has no alarm mode")
        warning: dict[str, JsonValue] = {"mode": mode or modes[0], "duration": seconds}
        if level is not None:
            warning["level"] = level
        if strobe is not None:
            warning["strobe"] = strobe
        if strobe_level is not None:
            warning["strobe_level"] = strobe_level
        if strobe_duty_cycle is not None:
            warning["strobe_duty_cycle"] = strobe_duty_cycle
        await self._warn(warning)
        until = self._clock() + seconds
        self._alarm_until = until
        self._refresh()
        self._timers.at(self.local_id, until, self._ended)

    @action("Stop a siren.", guests=True)
    async def stop(self) -> None:
        await self._warn({"mode": STOP})
        self._timers.cancel(self.local_id)
        self._ended()

    def _ended(self) -> None:
        self._alarm_until = None
        self._refresh()

    def _refresh(self) -> None:
        # An offline siren stays offline; its next `show` carries the new time.
        if self.status == "live":
            self.state = self.read(self._values)

    def _modes(self) -> list[str]:
        return [mode for mode in choices(self._feature("mode")) if mode != STOP]

    def _seconds_range(self, max_duration: int | None) -> Range:
        low = 1
        high = MAX_SECONDS
        duration = self._feature("duration")
        if duration is not None and duration.value_min is not None and duration.value_min > 1:
            low = round(duration.value_min)
        if duration is not None and duration.value_max is not None:
            high = min(high, round(duration.value_max))
        # A max_duration below the shortest alarm would leave no seconds to offer.
        if max_duration is not None and max_duration >= low:
            high = min(high, max_duration)
        return Range(min=low, max=high)

    async def _warn(self, warning: dict[str, JsonValue]) -> None:
        key, expose = self.needed(WARNING)
        # Refuses what this siren lacks, such as a level or a strobe.
        check_value(expose, warning)
        await self.send({key: warning})

    def _feature(self, name: str) -> Expose | None:
        warning = self.spec.expose(WARNING)
        features = warning.features if warning is not None else []
        return next((f for f in features if f.name == name), None)


def _range(expose: Expose | None) -> Range | None:
    if expose is None or expose.value_min is None or expose.value_max is None:
        return None
    return Range(min=round(expose.value_min), max=round(expose.value_max))
