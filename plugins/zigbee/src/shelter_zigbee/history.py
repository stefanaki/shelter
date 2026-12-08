import asyncio
import logging
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

from pydantic import BaseModel
from shelter_core import Collection, ShelterError, Store

COLLECTION = "readings"
INTERVAL = 5 * 60.0
DAY = 24 * 3600.0


class Reading(BaseModel):
    at: float
    value: float


@dataclass(frozen=True, slots=True)
class _Noted:
    group: str
    reading: Reading


class Readings:
    def __init__(self, store: Store, clock: Callable[[], float], log: logging.Logger) -> None:
        self._records: Collection[Reading] = store.collection(COLLECTION, Reading)
        self._clock = clock
        self._log = log
        self._noted: asyncio.Queue[_Noted] = asyncio.Queue()
        # The time of the newest stored point of each group, once read.
        self._newest: dict[str, float] = {}

    def note(self, local_id: str, values: Mapping[str, float]) -> None:
        """Readings of an entity now. `run` stores those of a field that has no point in the
        last 5 minutes."""
        at = self._clock()
        for field, value in values.items():
            self._noted.put_nowait(_Noted(_group(local_id, field), Reading(at=at, value=value)))

    async def run(self) -> None:
        while True:
            noted = await self._noted.get()
            try:
                await self._keep(noted)
            except ShelterError as err:
                self._log.warning("a reading of %s is not stored: %s", noted.group, err)

    async def points(
        self, local_id: str, field: str, since: float, until: float | None
    ) -> Sequence[Reading]:
        """Oldest first, `since <= at < until`."""
        return await self._records.list(group=_group(local_id, field), since=since, before=until)

    async def prune(self, days: int) -> None:
        deleted = await self._records.delete(before=self._clock() - days * DAY)
        if deleted:
            self._log.info("deleted %d readings older than %d days", deleted, days)

    async def _keep(self, noted: _Noted) -> None:
        newest = self._newest.get(noted.group)
        if newest is None:
            # After a start, the store knows the last point.
            last = await self._records.list(group=noted.group, newest_first=True, limit=1)
            newest = last[0].at if last else None
        at = noted.reading.at
        if newest is not None and at - newest < INTERVAL:
            self._newest[noted.group] = newest
            return
        await self._records.put(f"{noted.group}@{at}", noted.reading, group=noted.group, at=at)
        self._newest[noted.group] = at


def _group(local_id: str, field: str) -> str:
    return f"{local_id}/{field}"
