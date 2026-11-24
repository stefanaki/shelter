"""Store (§4.6): a connection's key-value pairs and collections of typed records, which the
hub keeps in its database."""

from collections.abc import Sequence
from typing import Protocol

from pydantic import BaseModel, JsonValue


class Collection[M: BaseModel](Protocol):
    """Records of one model. A record is an id, an optional `group`, a time `at` (epoch
    seconds) and its value. `since` and `before` bound `at`: `since <= at < before`. Records
    with the same `at` keep the order they were added in. A stored record that no longer
    validates is skipped and logged."""

    async def put(
        self, id: str, value: M, *, group: str | None = None, at: float | None = None
    ) -> None:
        """Add the record `id`, or replace its value and group. Without `at`, a new record
        is at now and a replaced one keeps its time."""
        ...

    async def get(self, id: str) -> M | None: ...

    async def count(
        self, *, group: str | None = None, since: float | None = None, before: float | None = None
    ) -> int: ...

    async def delete(
        self,
        id: str | None = None,
        *,
        group: str | None = None,
        since: float | None = None,
        before: float | None = None,
    ) -> int:
        """Delete the records that match every given argument; how many there were."""
        ...

    async def list(
        self,
        *,
        group: str | None = None,
        since: float | None = None,
        before: float | None = None,
        newest_first: bool = False,
        limit: int | None = None,
    ) -> Sequence[M]:
        """The records by `at`, oldest first unless `newest_first`."""
        ...


class Store(Protocol):
    """Scoped to one connection."""

    async def get(self, key: str) -> JsonValue:
        """None for a key that is not set."""
        ...

    async def set(self, key: str, value: JsonValue) -> None: ...
    async def delete(self, key: str) -> None: ...

    def collection[M: BaseModel](self, name: str, model: type[M]) -> Collection[M]: ...
