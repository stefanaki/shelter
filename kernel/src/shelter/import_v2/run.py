"""`shelter import-v2`: v2's plugin sections and tables into connections and their stores
(§10). It plans the whole import before it changes anything, so a step it cannot map
leaves the database as it was. Then it copies the database beside itself, migrates it and
writes the import in one transaction; a failure from there names the copy to restore."""

import asyncio
import os
import shlex
import sqlite3
from collections import Counter
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from pydantic import ValidationError
from shelter_core import ConfigError, Plugin
from sqlalchemy import text, update
from sqlalchemy.ext.asyncio import AsyncSession

from shelter.admin_socket import hold_directory
from shelter.config import Paths
from shelter.db import ConnectionRows, Database, StoredConnection
from shelter.db.database import migrate
from shelter.db.tables import ConnectionKVRow, ConnectionRow, RecordRow
from shelter.import_v2.records import V2_TABLES, Record, V2Tables, copy_tables
from shelter.import_v2.sections import FromSections, Table, connections, read_sections
from shelter.import_v2.steps import Steps
from shelter.supervisor.rows import new_row

# The last revision that keeps v2's tables; the next one drops them.
WITH_V2_TABLES = "0006"
# The import reads and writes every row of v2's tables in one go.
TIMEOUT = 120.0


@dataclass(frozen=True, slots=True)
class Imported:
    connections: list[StoredConnection]
    # Records copied, by connection and collection.
    records: Mapping[tuple[str, str], int]
    # Steps and automations left out, and why.
    dropped: list[str]
    # Kept steps that will fail in v3.
    warnings: list[str]
    # The database as it was before the import.
    backup: Path
    # v2's sections, which the person now removes from config.toml.
    sections: list[str]


async def import_v2(
    paths: Paths,
    plugins: Sequence[Plugin],
    clock: Callable[[], float],
    say: Callable[[str], None] = lambda _: None,
) -> Imported:
    """`say` tells the person, as it happens, where the copy is and how to restore it."""
    if not paths.database.exists():
        raise ConfigError(f"no database at {paths.database}")
    sections = read_sections(paths.config_file)
    with hold_directory(paths.data_dir):
        db = Database(paths.database, timeout=TIMEOUT)
        try:
            return await _import(db, paths, plugins, sections, clock, say)
        finally:
            await db.close()


async def _import(
    db: Database,
    paths: Paths,
    plugins: Sequence[Plugin],
    sections: Mapping[str, Table],
    clock: Callable[[], float],
    say: Callable[[str], None],
) -> Imported:
    stored = await ConnectionRows(db, clock).load()
    if stored.keys() >= IMPORTED:
        raise ConfigError(
            f"{paths.database} was imported already: it has the connections "
            + ", ".join(sorted(IMPORTED))
            + ". If an earlier import failed, restore its shelter.db.before-import-* copy"
        )
    added = _new_connections(plugins, connections(sections), stored)
    steps = Steps({row.id: row.plugin for row in [*stored.values(), *added]})
    async with db.reading() as session:
        present = await _tables(session)
        copied = await copy_tables(V2Tables(session, present), steps)
        revision = await session.scalar(text("SELECT version_num FROM alembic_version"))
    if copied.problems:
        raise ConfigError(
            "nothing was imported. Change these steps in v2 first:\n  "
            + "\n  ".join(copied.problems)
        )
    backup = await asyncio.to_thread(_copy, paths.database, datetime.fromtimestamp(clock()))
    database = paths.database
    restore = (
        f"rm -f {shlex.quote(str(database))} {shlex.quote(f'{database}-wal')} "
        f"{shlex.quote(f'{database}-shm')} && mv {shlex.quote(str(backup))} "
        f"{shlex.quote(str(database))}"
    )
    say(f"copied {database} as it was to {backup}")
    try:
        if revision is None or revision < WITH_V2_TABLES:
            await asyncio.to_thread(migrate, paths.database, WITH_V2_TABLES)
        async with db.writing() as session:
            _add_connections(session, added, clock())
            # v2's go2rtc password was its `streams` connection's; v3's media connection runs
            # go2rtc.
            await session.execute(
                update(ConnectionKVRow)
                .where(ConnectionKVRow.connection_id == "streams")
                .values(connection_id="media")
            )
            session.add_all(_record_row(record) for record in copied.records)
            for table in present & set(V2_TABLES):
                await session.execute(text(f"DELETE FROM {table}"))
        await asyncio.to_thread(migrate, paths.database)
    except Exception as err:
        raise ConfigError(
            f"the import failed after it changed {database}: {err}\n"
            f"Restore the database as it was: {restore}"
        ) from err
    except BaseException:
        # Interrupted (Ctrl-C, a cancelled task): the error stays, the person still learns how
        # to restore.
        say(f"the import stopped after it changed {database}. Restore it: {restore}")
        raise
    counts = Counter((record.connection, record.collection) for record in copied.records)
    warnings = [*copied.warnings, *_unfit_connections(plugins, stored.values())]
    return Imported(added, dict(counts), copied.dropped, warnings, backup, sorted(sections))


# The connections the import adds; with all of them there, it ran.
IMPORTED = frozenset({"agent", "media", "automation", "notify"})


async def _tables(session: AsyncSession) -> set[str]:
    found = await session.scalars(text("SELECT name FROM sqlite_master WHERE type = 'table'"))
    return set(found)


def _copy(database: Path, now: datetime) -> Path:
    """A standalone copy of `database` beside it. Blocking."""
    copy = database.with_name(f"{database.name}.before-import-{now:%Y%m%d-%H%M%S}")
    try:
        # Created private before SQLite writes it: it holds the connections' secrets.
        os.close(os.open(copy, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    except OSError as err:
        raise ConfigError(f"cannot make the copy {copy}: {err.strerror or err}") from None
    try:
        backup_database(database, copy)
    except (OSError, sqlite3.Error) as err:
        copy.unlink(missing_ok=True)
        raise ConfigError(f"cannot copy {database} to {copy}: {err}") from None
    return copy


def backup_database(source: Path, target: Path) -> None:
    """Through SQLite's online backup, into a file with no -wal or -shm beside it."""
    from_db = sqlite3.connect(source)
    try:
        to_db = sqlite3.connect(target)
        try:
            from_db.backup(to_db)
            to_db.execute("PRAGMA journal_mode=DELETE")
        finally:
            to_db.close()
    finally:
        from_db.close()


def _unfit_connections(plugins: Sequence[Plugin], stored: Iterable[StoredConnection]) -> list[str]:
    """v2's connections whose settings v3's plugin refuses: each stays in error until an
    owner edits it."""
    installed = {plugin.id: plugin for plugin in plugins}
    unfit: list[str] = []
    for row in stored:
        plugin = installed.get(row.plugin)
        if plugin is None:
            unfit.append(f"connection {row.id}: plugin {row.plugin} is not installed")
            continue
        try:
            plugin.settings.model_validate(row.settings)
        except ValidationError as err:
            # Only the fields: the values may be secrets.
            fields = ", ".join(
                ".".join(str(part) for part in error["loc"]) or "the settings"
                for error in err.errors(include_input=False)
            )
            unfit.append(f"connection {row.id}: v3 refuses its settings ({fields})")
    return unfit


def _new_connections(
    plugins: Sequence[Plugin],
    wanted: Sequence[FromSections],
    stored: Mapping[str, StoredConnection],
) -> list[StoredConnection]:
    installed = {plugin.id: plugin for plugin in plugins}
    added: list[StoredConnection] = []
    for connection in wanted:
        plugin = installed.get(connection.plugin)
        if plugin is None:
            raise ConfigError(f"plugin {connection.plugin} is not installed")
        taken = [*stored, *(row.id for row in added)]
        added.append(
            new_row(
                plugin,
                connection.settings,
                taken,
                connection=connection.plugin,
                enabled=connection.enabled,
            )
        )
    return added


def _add_connections(session: AsyncSession, added: Sequence[StoredConnection], now: float) -> None:
    for row in added:
        session.add(
            ConnectionRow(
                id=row.id,
                plugin=row.plugin,
                enabled=row.enabled,
                settings=row.settings,
                guests=row.guests,
                created_at=now,
                updated_at=now,
            )
        )


def _record_row(record: Record) -> RecordRow:
    return RecordRow(
        connection_id=record.connection,
        collection=record.collection,
        id=record.id,
        group=record.group,
        at=record.at,
        value=record.value,
    )
