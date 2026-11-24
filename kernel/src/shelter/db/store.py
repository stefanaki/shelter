"""Each connection's store (§4.6) in the database: its keys and its collections of records."""

import logging
from collections.abc import Callable, Sequence

from pydantic import BaseModel, JsonValue, ValidationError
from shelter_core import Collection, Store
from sqlalchemy import ColumnElement, delete, func, select
from sqlalchemy.dialects.sqlite import insert

from shelter.db.database import Database
from shelter.db.tables import ConnectionKVRow, RecordRow

log = logging.getLogger(__name__)


class Stores:
    def __init__(self, db: Database, clock: Callable[[], float]) -> None:
        self._db = db
        self._clock = clock

    def store(self, connection: str) -> Store:
        return _Store(self._db, self._clock, connection)


class _Store:
    def __init__(self, db: Database, clock: Callable[[], float], connection: str) -> None:
        self._db = db
        self._clock = clock
        self._connection = connection

    async def get(self, key: str) -> JsonValue:
        async with self._db.reading() as session:
            return await session.scalar(
                select(ConnectionKVRow.value).where(
                    ConnectionKVRow.connection_id == self._connection, ConnectionKVRow.key == key
                )
            )

    async def set(self, key: str, value: JsonValue) -> None:
        stmt = insert(ConnectionKVRow).values(connection_id=self._connection, key=key, value=value)
        stmt = stmt.on_conflict_do_update(
            index_elements=[ConnectionKVRow.connection_id, ConnectionKVRow.key],
            set_={"value": stmt.excluded.value},
        )
        async with self._db.writing() as session:
            await session.execute(stmt)

    async def delete(self, key: str) -> None:
        async with self._db.writing() as session:
            await session.execute(
                delete(ConnectionKVRow).where(
                    ConnectionKVRow.connection_id == self._connection, ConnectionKVRow.key == key
                )
            )

    def collection[M: BaseModel](self, name: str, model: type[M]) -> Collection[M]:
        return _Collection(self._db, self._clock, self._connection, name, model)


class _Collection[M: BaseModel]:
    def __init__(
        self,
        db: Database,
        clock: Callable[[], float],
        connection: str,
        name: str,
        model: type[M],
    ) -> None:
        self._db = db
        self._clock = clock
        self._connection = connection
        self._name = name
        self._model = model

    async def put(
        self, id: str, value: M, *, group: str | None = None, at: float | None = None
    ) -> None:
        stmt = insert(RecordRow).values(
            connection_id=self._connection,
            collection=self._name,
            id=id,
            group=group,
            at=self._clock() if at is None else at,
            value=value.model_dump(mode="json"),
        )
        replaced = {"group": stmt.excluded.group, "value": stmt.excluded.value}
        if at is not None:
            replaced["at"] = stmt.excluded.at
        stmt = stmt.on_conflict_do_update(
            index_elements=[RecordRow.connection_id, RecordRow.collection, RecordRow.id],
            set_=replaced,
        )
        async with self._db.writing() as session:
            await session.execute(stmt)

    async def get(self, id: str) -> M | None:
        async with self._db.reading() as session:
            row = await session.scalar(select(RecordRow).where(*self._matching(id=id)))
        return None if row is None else self._parsed(row)

    async def count(
        self, *, group: str | None = None, since: float | None = None, before: float | None = None
    ) -> int:
        stmt = (
            select(func.count())
            .select_from(RecordRow)
            .where(*self._matching(group=group, since=since, before=before))
        )
        async with self._db.reading() as session:
            return await session.scalar(stmt) or 0

    async def delete(
        self,
        id: str | None = None,
        *,
        group: str | None = None,
        since: float | None = None,
        before: float | None = None,
    ) -> int:
        matching = self._matching(id=id, group=group, since=since, before=before)
        async with self._db.writing() as session:
            found = await session.scalar(
                select(func.count()).select_from(RecordRow).where(*matching)
            )
            await session.execute(delete(RecordRow).where(*matching))
        return found or 0

    async def list(
        self,
        *,
        group: str | None = None,
        since: float | None = None,
        before: float | None = None,
        newest_first: bool = False,
        limit: int | None = None,
    ) -> Sequence[M]:
        order = (
            (RecordRow.at.desc(), RecordRow.seq.desc())
            if newest_first
            else (RecordRow.at, RecordRow.seq)
        )
        stmt = (
            select(RecordRow)
            .where(*self._matching(group=group, since=since, before=before))
            .order_by(*order)
            .limit(limit)
        )
        async with self._db.reading() as session:
            rows = list(await session.scalars(stmt))
        return [value for row in rows if (value := self._parsed(row)) is not None]

    def _matching(
        self,
        *,
        id: str | None = None,
        group: str | None = None,
        since: float | None = None,
        before: float | None = None,
    ) -> Sequence[ColumnElement[bool]]:
        conditions = [
            RecordRow.connection_id == self._connection,
            RecordRow.collection == self._name,
        ]
        if id is not None:
            conditions.append(RecordRow.id == id)
        if group is not None:
            conditions.append(RecordRow.group == group)
        if since is not None:
            conditions.append(RecordRow.at >= since)
        if before is not None:
            conditions.append(RecordRow.at < before)
        return conditions

    def _parsed(self, row: RecordRow) -> M | None:
        try:
            return self._model.model_validate(row.value)
        except ValidationError as err:
            # Kept, so it reads again once the model accepts it.
            log.warning(
                "%s: record %r of collection %r no longer fits %s, skipped: %s",
                self._connection,
                row.id,
                self._name,
                self._model.__name__,
                _problems(err),
            )
            return None


def _problems(err: ValidationError) -> str:
    problems: list[str] = []
    for error in err.errors():
        where = ".".join(str(part) for part in error["loc"]) or "the value"
        problems.append(f"{where}: {error['msg']}")
    return "; ".join(problems)
