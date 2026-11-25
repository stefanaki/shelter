"""`shelter import-v2` on a v2 home the test writes, with stand-ins for the four plugins it
adds connections of. The plugins' own tests read what it copied in their shapes."""

import asyncio
import sqlite3
import stat
import subprocess
import time
from contextlib import closing
from pathlib import Path

import pytest
from assembled import hub_paths
from pydantic import BaseModel, ConfigDict, JsonValue
from shelter.admin_socket import hold_directory
from shelter.cli import main
from shelter.config import Paths
from shelter.db import ConnectionRows, Database, StoredConnection, Stores
from shelter.import_v2 import import_v2, run
from shelter_core import (
    ConfigError,
    Connection,
    InvalidArguments,
    Plugin,
    Secret,
    Settings,
    ShelterError,
)
from v2_home import HOME, automation_row, automation_run_row, v2_config, v2_database

V2_TABLES = {
    "automations",
    "automation_runs",
    "agent_sessions",
    "agent_runs",
    "agent_facts",
    "push_subscriptions",
}


class AgentSettings(Settings):
    base_url: str = ""
    model: str = ""
    api_key: Secret[str] | None = None
    max_rounds: int = 8


class MediaSettings(Settings):
    api_port: int = 1984
    encoder: str = "auto"
    allow_any_screen: bool = False


class AutomationSettings(Settings):
    latitude: float | None = None
    longitude: float | None = None
    keep_days: int = 30


class NotifySettings(Settings):
    subject: str = "mailto:shelter@localhost"


class Agent(Connection[AgentSettings]):
    async def start(self) -> None:
        pass


class Media(Connection[MediaSettings]):
    async def start(self) -> None:
        pass


class Automations(Connection[AutomationSettings]):
    async def start(self) -> None:
        pass


class Notify(Connection[NotifySettings]):
    async def start(self) -> None:
        pass


PLUGINS = [
    Plugin("agent", "Assistant", Agent),
    Plugin("media", "Media", Media),
    Plugin("automation", "Automations", Automations),
    Plugin("notify", "Notifications", Notify),
]


class AnyRecord(BaseModel):
    model_config = ConfigDict(extra="allow")


def records(paths: Paths, connection: str, collection: str) -> list[tuple[str | None, float, str]]:
    """Each record's group, time and id, in the store's order."""
    with closing(sqlite3.connect(paths.database)) as db:
        rows = db.execute(
            'SELECT "group", at, id FROM records WHERE connection_id = ? AND collection = ? '
            "ORDER BY at, seq",
            (connection, collection),
        )
        return list(rows)


async def values(paths: Paths, connection: str, collection: str) -> list[dict[str, JsonValue]]:
    db = Database(paths.database)
    try:
        found = (
            await Stores(db, time.time).store(connection).collection(collection, AnyRecord).list()
        )
        return [record.model_dump(mode="json") for record in found]
    finally:
        await db.close()


def tables(paths: Paths) -> set[str]:
    with closing(sqlite3.connect(paths.database)) as db:
        return {name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def schema_and_rows(paths: Paths) -> list[object]:
    with closing(sqlite3.connect(paths.database)) as db:
        found: list[object] = list(db.execute("SELECT sql FROM sqlite_master ORDER BY name"))
        for table in sorted(tables(paths)):
            found += db.execute(f"SELECT * FROM {table}").fetchall()
        return found


@pytest.fixture
def paths(tmp_path: Path) -> Paths:
    paths = hub_paths(tmp_path)
    v2_database(paths.database, HOME)
    v2_config(paths.config_file)
    return paths


async def test_it_adds_a_connection_of_each_plugin_with_v2s_sections(paths: Paths) -> None:
    imported = await import_v2(paths, PLUGINS, time.time)

    db = Database(paths.database)
    try:
        connections = await ConnectionRows(db, time.time).load()
    finally:
        await db.close()
    assert list(connections) == ["tapo", "agent", "automation", "media", "notify"]
    assert connections["agent"] == StoredConnection(
        "agent",
        "agent",
        False,
        {
            "base_url": "https://llm.example/v1",
            "model": "some/model",
            "api_key": "sk-123",
            "max_rounds": 5,
        },
        {},
    )
    assert connections["media"].settings == {
        "api_port": 1985,
        "encoder": "libx264",
        "allow_any_screen": True,
    }
    assert connections["automation"].settings == {
        "latitude": 37.98,
        "longitude": 23.73,
        "keep_days": 14,
    }
    assert connections["notify"].settings == {"subject": "mailto:me@example.com"}
    assert [row.id for row in imported.connections] == ["agent", "media", "automation", "notify"]
    assert imported.sections == ["agent", "automation", "llm", "notify", "screen", "streams"]


async def test_without_a_config_file_each_connection_runs_on_its_defaults(paths: Paths) -> None:
    paths.config_file.unlink()

    imported = await import_v2(paths, PLUGINS, time.time)

    assert [(row.id, row.enabled) for row in imported.connections] == [
        ("agent", True),
        ("media", True),
        ("automation", True),
        ("notify", True),
    ]
    assert imported.sections == []


async def test_it_copies_the_automations_and_their_runs_with_v3_calls(paths: Paths) -> None:
    imported = await import_v2(paths, PLUGINS, time.time)

    assert await values(paths, "automation", "automations") == [
        {
            "id": "evening",
            "name": "Evening",
            "enabled": True,
            "triggers": [{"kind": "state", "entity": "media.living_room", "field": "playing"}],
            "conditions": [],
            "steps": [
                {"target": "tapo.lamp", "op": "tapo.light.set", "args": {"on": True}},
                {"delay": 5},
            ],
        }
    ]
    assert records(paths, "automation", "automations") == [(None, 1.0, "evening")]
    assert records(paths, "automation", "runs") == [("evening", 60.0, "r1")]
    (run,) = await values(paths, "automation", "runs")
    assert run["automation"] == "automation.evening"
    assert run["steps"] == [
        {
            "target": "tapo.lamp",
            "op": "tapo.light.set",
            "args": {"on": True},
            "ok": True,
            "duration": 0.1,
        },
        {"delay": 5, "ok": True, "duration": 5.0},
    ]
    assert imported.records[("automation", "automations")] == 1
    assert imported.dropped == []


async def test_it_copies_the_conversations_runs_and_facts(paths: Paths) -> None:
    await import_v2(paths, PLUGINS, time.time)

    assert records(paths, "agent", "sessions") == [("phone", 130.0, "s1"), ("phone", 200.0, "s2")]
    first, second = await values(paths, "agent", "sessions")
    assert (first["title"], first["runs"], first["created_at"]) == ("Lamp on", 2, 100.0)
    assert (second["title"], second["runs"]) == ("", 0)
    assert records(paths, "agent", "agent_runs") == [("s1", 100.0, "a1"), ("s1", 120.0, "a2")]
    run, _ = await values(paths, "agent", "agent_runs")
    assert run["session"] == "s1"
    assert run["client"] == "phone"
    assert run["messages"] == [{"role": "user", "content": "Lamp on"}]
    assert run["steps"] == [
        {
            "call": "c1",
            "target": "tapo.lamp",
            "op": "tapo.light.set",
            "args": {"on": True},
            "status": "ok",
            "duration": 0.2,
        },
        {"call": "c2", "target": None, "op": "remember", "args": {"text": "x"}, "status": "ok"},
    ]
    assert await values(paths, "agent", "facts") == [
        {"id": "7", "text": "The cat is Rex", "created_at": 110.0, "run": "a1"}
    ]


async def test_it_copies_the_push_subscriptions_and_go2rtcs_password(paths: Paths) -> None:
    await import_v2(paths, PLUGINS, time.time)

    assert records(paths, "notify", "subscriptions") == [("phone", 50.0, "hash-of-endpoint")]
    assert await values(paths, "notify", "subscriptions") == [
        {
            "id": "hash-of-endpoint",
            "client": "phone",
            "endpoint": "https://push.example/1",
            "p256dh": "key",
            "auth": "auth",
        }
    ]
    db = Database(paths.database)
    try:
        stores = Stores(db, time.time)
        assert await stores.store("media").get("go2rtc_password") == "pw"
        assert await stores.store("streams").get("go2rtc_password") is None
    finally:
        await db.close()


async def test_then_v2s_tables_are_gone_and_a_second_import_is_refused(paths: Paths) -> None:
    await import_v2(paths, PLUGINS, time.time)

    assert not tables(paths) & V2_TABLES
    with pytest.raises(ConfigError, match="imported already") as refused:
        await import_v2(paths, PLUGINS, time.time)

    assert str(refused.value).endswith(
        "If an earlier import failed, restore its shelter.db.before-import-* copy"
    )


async def test_a_setup_action_step_is_left_out_and_reported(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    renew = {"op": "lgtv.renew_devmode", "args": {"tv": "lgtv.tv"}}
    toast = {"op": "tv.toast", "args": {"tv": "lgtv.tv", "message": "Renewed"}}
    v2_database(
        paths.database,
        automation_row("devmode", [renew], at=1.0)
        + automation_run_row("r1", "devmode", [{**renew, "ok": True, "duration": 1.0}], 5.0)
        + automation_row("both", [renew, toast], at=2.0),
    )

    imported = await import_v2(paths, PLUGINS, time.time)

    assert [record["id"] for record in await values(paths, "automation", "automations")] == ["both"]
    assert records(paths, "automation", "runs") == []
    assert imported.dropped == [
        "automation devmode (Devmode), step 1 lgtv.renew_devmode: it is a setup action now: "
        "the connection's daily job renews Developer Mode",
        "automation devmode (Devmode): no step is left, so it goes",
        "automation both (Both), step 1 lgtv.renew_devmode: it is a setup action now: "
        "the connection's daily job renews Developer Mode",
    ]


async def test_an_unknown_step_stops_the_import_and_leaves_the_database_as_it_was(
    tmp_path: Path,
) -> None:
    paths = hub_paths(tmp_path)
    v2_database(
        paths.database,
        automation_row("blink", [{"op": "hue.blink", "args": {"light": "hue.lamp"}}])
        + automation_row("tidy", [{"op": "automation.delete", "args": {"automation": "a.b"}}]),
    )
    before = schema_and_rows(paths)

    with pytest.raises(ConfigError) as refused:
        await import_v2(paths, PLUGINS, time.time)

    assert str(refused.value) == (
        "nothing was imported. Change these steps in v2 first:\n"
        "  automation blink (Blink), step 1 hue.blink: no v3 operation takes its place\n"
        "  automation tidy (Tidy), step 1 automation.delete: v3's automation.automation.delete "
        "asks the person to confirm: no step may"
    )
    assert schema_and_rows(paths) == before


async def test_an_invalid_section_stops_the_import(paths: Paths) -> None:
    v2_config(paths.config_file, '[agent]\nmax_rounds = "many"\n')
    before = schema_and_rows(paths)

    with pytest.raises(InvalidArguments, match="agent: invalid settings"):
        await import_v2(paths, PLUGINS, time.time)

    assert schema_and_rows(paths) == before


async def test_a_plugin_that_is_not_installed_stops_the_import(paths: Paths) -> None:
    with pytest.raises(ConfigError, match="plugin notify is not installed"):
        await import_v2(paths, PLUGINS[:3], time.time)


async def test_a_connection_id_already_taken_stops_the_import(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    v2_database(
        paths.database,
        "INSERT INTO connections VALUES ('media', 'media', 1, '{}', '{}', 1.0, 1.0);",
    )

    with pytest.raises(InvalidArguments, match="connection id 'media' is taken"):
        await import_v2(paths, PLUGINS, time.time)


async def test_it_is_refused_while_a_hub_runs(paths: Paths) -> None:
    with hold_directory(paths.data_dir), pytest.raises(ShelterError, match="another hub"):
        await import_v2(paths, PLUGINS, time.time)


async def test_without_a_database_there_is_nothing_to_import(tmp_path: Path) -> None:
    with pytest.raises(ConfigError, match="no database"):
        await import_v2(hub_paths(tmp_path), PLUGINS, time.time)


def test_the_command_says_what_it_did_and_which_sections_go(
    paths: Paths, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setenv("SHELTER_CONFIG_DIR", str(paths.config_dir))
    monkeypatch.setenv("SHELTER_DATA_DIR", str(paths.data_dir))
    monkeypatch.setenv("SHELTER_RUNTIME_DIR", str(paths.runtime_dir))

    main(["import-v2"], plugins=lambda: PLUGINS)

    out = capsys.readouterr().out
    assert "added connection agent (disabled)\nadded connection media\n" in out
    assert "copied 2 agent_runs of agent\n" in out
    assert "copied 1 subscriptions of notify\n" in out
    assert out.endswith(
        "Now remove [agent], [automation], [llm], [notify], [screen], [streams] from "
        f"{paths.config_file}: the hub refuses them.\n"
    )


async def test_it_keeps_a_private_copy_of_the_database_as_it_was(paths: Paths) -> None:
    before = schema_and_rows(paths)

    imported = await import_v2(paths, PLUGINS, lambda: 1764000000.0)

    assert imported.backup.parent == paths.data_dir
    assert imported.backup.name.startswith("shelter.db.before-import-2025")
    assert stat.S_IMODE(imported.backup.stat().st_mode) == 0o600
    assert schema_and_rows(paths) != before
    with closing(sqlite3.connect(imported.backup)) as copy:
        assert copy.execute("SELECT version_num FROM alembic_version").fetchall() == [("0004",)]
        assert copy.execute("SELECT count(*) FROM agent_runs").fetchall() == [(2,)]


async def test_a_failure_after_the_copy_prints_a_command_that_restores_it(
    tmp_path: Path,
) -> None:
    paths = hub_paths(tmp_path / "the home's data")
    v2_database(paths.database, HOME)
    # A table v3's migration 0005 means to create: the migration fails after the copy.
    with closing(sqlite3.connect(paths.database)) as db:
        db.execute("CREATE TABLE records (x INTEGER)")
        db.commit()
    before = schema_and_rows(paths)
    said: list[str] = []

    with pytest.raises(ConfigError) as failed:
        await import_v2(paths, PLUGINS, time.time, say=said.append)

    message = str(failed.value)
    (copy,) = paths.data_dir.glob("shelter.db.before-import-*")
    assert said == [f"copied {paths.database} as it was to {copy}"]
    assert f"the import failed after it changed {paths.database}" in message
    command = message.rpartition("Restore the database as it was: ")[2]
    await asyncio.to_thread(subprocess.run, ["sh", "-c", command], check=True)
    assert schema_and_rows(paths) == before
    assert list(paths.data_dir.glob("shelter.db*")) == [paths.database]


async def test_a_copy_that_fails_is_removed_and_nothing_else_changes(
    paths: Paths, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full_disk(source: Path, target: Path) -> None:
        target.write_bytes(b"partial")
        raise sqlite3.OperationalError("database or disk is full")

    monkeypatch.setattr(run, "backup_database", full_disk)
    before = schema_and_rows(paths)

    with pytest.raises(ConfigError, match=r"cannot copy .* database or disk is full"):
        await import_v2(paths, PLUGINS, time.time)

    assert list(paths.data_dir.glob("shelter.db.before-import-*")) == []
    assert schema_and_rows(paths) == before


async def test_a_row_v2_did_not_write_names_its_table_and_id_but_no_values(
    tmp_path: Path,
) -> None:
    paths = hub_paths(tmp_path)
    v2_database(
        paths.database,
        "INSERT INTO push_subscriptions VALUES ('p1', 'phone', 'https://push', 'k', 'a', 'x');",
    )

    with pytest.raises(ConfigError) as refused:
        await import_v2(paths, PLUGINS, time.time)

    assert str(refused.value) == (
        "v2's table push_subscriptions, row 'p1': created_at not as v2 wrote it"
    )


async def test_a_step_that_runs_an_automation_that_goes_is_reported(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    renew = {"op": "lgtv.renew_devmode", "args": {"tv": "lgtv.tv"}}
    run = {"op": "automation.run", "args": {"automation": "automation.devmode"}}
    v2_database(
        paths.database,
        automation_row("devmode", [renew]) + automation_row("morning", [run], at=2.0),
    )

    imported = await import_v2(paths, PLUGINS, time.time)

    assert imported.warnings == [
        "automation morning (Morning), automation.automation.run: its target "
        "automation.devmode goes, so the step will fail"
    ]


async def test_a_database_without_v2s_tables_still_gets_the_connections(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    await (await Database.open(paths.database)).close()

    imported = await import_v2(paths, PLUGINS, time.time)

    assert [row.id for row in imported.connections] == ["agent", "media", "automation", "notify"]
    assert imported.records == {}


async def test_it_reports_a_stored_connection_whose_settings_v3_refuses(tmp_path: Path) -> None:
    paths = hub_paths(tmp_path)
    v2_database(
        paths.database,
        "INSERT INTO connections VALUES "
        "('old', 'notify', 1, '{\"subject\": \"mailto:a@b.c\", \"key\": \"s\"}', '{}', 1, 1),"
        "('hue', 'hue', 1, '{}', '{}', 2.0, 2.0);",
    )

    imported = await import_v2(paths, PLUGINS, time.time)

    assert imported.warnings == [
        "connection old: v3 refuses its settings (key)",
        "connection hue: plugin hue is not installed",
    ]


async def test_an_interrupted_import_still_says_how_to_restore(
    paths: Paths, monkeypatch: pytest.MonkeyPatch
) -> None:
    def interrupted(path: Path, revision: str = "head") -> None:
        raise asyncio.CancelledError

    monkeypatch.setattr(run, "migrate", interrupted)
    said: list[str] = []

    with pytest.raises(asyncio.CancelledError):
        await import_v2(paths, PLUGINS, time.time, say=said.append)

    (copy,) = paths.data_dir.glob("shelter.db.before-import-*")
    assert said[-1].startswith(f"the import stopped after it changed {paths.database}. Restore")
    assert said[-1].endswith(f"&& mv {copy} {paths.database}")
