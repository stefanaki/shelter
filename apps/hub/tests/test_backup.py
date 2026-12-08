"""Backups of a live database and the config, as `shelter backup` makes them."""

import sqlite3
import stat
import tarfile
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from assembled import make_hub
from shelter.backup import run_backup
from shelter.cli import main
from shelter.config import Paths
from shelter_core import OperationFailed


@pytest.fixture
def paths(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Paths:
    monkeypatch.setenv("SHELTER_CONFIG_DIR", str(tmp_path / "config"))
    monkeypatch.setenv("SHELTER_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("SHELTER_RUNTIME_DIR", str(tmp_path / "run"))
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    paths.config_dir.mkdir()
    return paths


def write_config(paths: Paths, text: str) -> None:
    paths.config_file.write_text(text)
    paths.config_file.chmod(0o600)


async def make_database(paths: Paths) -> None:
    async with make_hub(paths).running():
        pass


def nas(tmp_path: Path) -> Path:
    dest = tmp_path / "nas"
    dest.mkdir()
    return dest


async def test_an_archive_holds_a_snapshot_of_the_live_database_and_the_config(
    paths: Paths, tmp_path: Path
) -> None:
    await make_database(paths)
    write_config(paths, '[hub]\nlocale = "el"\n')
    dest = nas(tmp_path)
    # A writer holds the database open in WAL mode, as the running hub does.
    live = sqlite3.connect(paths.database)
    live.execute("CREATE TABLE marker (value TEXT)")
    live.execute("INSERT INTO marker VALUES ('kept')")
    live.commit()
    try:
        result = run_backup(paths, dest, keep=3, now=datetime(2026, 11, 20, 3, 30))
    finally:
        live.close()

    assert result.archive.name == "shelter-20261120-033000.tar.gz"
    assert result.files == ("shelter.db", "config.toml")
    assert stat.S_IMODE(result.archive.stat().st_mode) == 0o600
    out = tmp_path / "restore"
    with tarfile.open(result.archive) as tar:
        tar.extractall(out, filter="data")
    assert 'locale = "el"' in (out / "config.toml").read_text()
    restored = sqlite3.connect(out / "shelter.db")
    try:
        assert restored.execute("SELECT value FROM marker").fetchall() == [("kept",)]
        assert restored.execute("PRAGMA journal_mode").fetchone() == ("delete",)
    finally:
        restored.close()
    assert [p.name for p in dest.iterdir()] == [result.archive.name]


def test_an_archive_holds_each_connection_s_process_data_to_restore_into_the_data_directory(
    paths: Paths, tmp_path: Path
) -> None:
    write_config(paths, "")
    zigbee = paths.processes_data_dir / "zigbee"
    (zigbee / "backup").mkdir(parents=True)
    (zigbee / "database.db").write_text("devices")
    (zigbee / "backup" / "coordinator.json").write_text("network key")
    (paths.processes_data_dir / "spare").mkdir()

    result = run_backup(paths, nas(tmp_path), keep=3, now=datetime(2026, 11, 20, 3, 30))

    assert result.files == ("config.toml", "processes/spare", "processes/zigbee")
    restored = tmp_path / "restored-data"
    with tarfile.open(result.archive) as tar:
        tar.extractall(restored, filter="data")
    restored_zigbee = restored / "processes" / "zigbee"
    assert (restored_zigbee / "database.db").read_text() == "devices"
    assert (restored_zigbee / "backup" / "coordinator.json").read_text() == "network key"
    assert (restored / "processes" / "spare").is_dir()


def test_only_the_newest_archives_stay_and_other_files_are_left(
    paths: Paths, tmp_path: Path
) -> None:
    write_config(paths, "")
    dest = nas(tmp_path)
    (dest / "notes.txt").write_text("mine")
    first = datetime(2026, 11, 1, 3, 30)

    results = [run_backup(paths, dest, keep=3, now=first + timedelta(days=d)) for d in range(5)]

    assert sorted(p.name for p in dest.iterdir()) == [
        "notes.txt",
        "shelter-20261103-033000.tar.gz",
        "shelter-20261104-033000.tar.gz",
        "shelter-20261105-033000.tar.gz",
    ]
    assert [p.name for p in results[-1].removed] == ["shelter-20261102-033000.tar.gz"]


def test_a_folder_that_is_not_there_is_refused(paths: Paths, tmp_path: Path) -> None:
    write_config(paths, "")

    with pytest.raises(OperationFailed, match="does not exist"):
        run_backup(paths, tmp_path / "not-mounted", keep=3, now=datetime(2026, 11, 20))

    assert not (tmp_path / "not-mounted").exists()


async def test_the_cli_backs_up_to_the_configured_folder(
    paths: Paths, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    await make_database(paths)
    main(["backup", "--scheduled"])
    assert "backups are off" in capsys.readouterr().out
    with pytest.raises(SystemExit):
        main(["backup"])

    dest = nas(tmp_path)
    write_config(paths, f'[backup]\npath = "{dest}"\nkeep = 2\n')
    main(["backup"])

    assert "(shelter.db, config.toml)" in capsys.readouterr().out
    assert len(list(dest.glob("shelter-*.tar.gz"))) == 1
