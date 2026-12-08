from abc import abstractmethod
from collections.abc import Mapping
from typing import Annotated

from pydantic import JsonValue
from shelter_core import OneOf, Series, SeriesData, State, Timestamp, query

from shelter_zigbee.entities.part import Part, number
from shelter_zigbee.exposes import Description
from shelter_zigbee.history import Readings
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec


class Measured[S: State](Part[S], helper=True):
    def __init__(
        self, spec: EntitySpec, description: Description, link: Link, readings: Readings
    ) -> None:
        super().__init__(spec, description, link)
        self._readings = readings

    @abstractmethod
    def measured(self) -> list[str]:
        """The fields it stores, each the name of an expose of its spec. Its state lists them
        as `measured`, which `history` takes."""

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        # A retained message is the last state, of an unknown time: no reading of now.
        if retained:
            return
        found: dict[str, float] = {}
        for name in self.measured():
            reading = number(self.value(message, name))
            if reading is not None:
                found[name] = reading
        if found:
            self._readings.note(self.local_id, found)

    @query(
        "The stored readings of one field over time, such as a temperature or a power: at "
        "most one point every 5 minutes, kept for the days the connection's settings say. "
        "`since` and `until` are epoch seconds; `until` is now when it is not given.",
        guests=True,
        agent=True,
    )
    async def history(
        self,
        field: Annotated[str, OneOf("measured")],
        since: Timestamp,
        until: Timestamp | None = None,
    ) -> SeriesData:
        points = await self._readings.points(self.local_id, field, since, until)
        expose = self.spec.expose(field)
        return SeriesData(
            unit=expose.unit if expose is not None else None,
            times=[point.at for point in points],
            series=[Series(name=self.name, values=[point.value for point in points])],
        )
