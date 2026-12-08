"""Backups of the database, `config.toml` and the connections' process data (§5.7).

One archive per run, `shelter-YYYYmmdd-HHMMSS.tar.gz`, with `shelter.db`, a consistent
snapshot taken while the hub runs, and `config.toml` at the top level, and each connection's
process data under `processes/<connection>/`. Archives hold secrets, so they are written
with mode 0600. Only the newest `keep` archives stay.

To restore: stop the hub, extract `shelter.db` and `processes/` into the data directory and
`config.toml` into the config directory, start the hub.
"""

import io
import os
import re
import sqlite3
import tarfile
import tempfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

from shelter_core import OperationFailed

from shelter.config import Paths

_NAME = re.compile(r"^shelter-\d{8}-\d{6}\.tar\.gz$")


@dataclass(frozen=True, slots=True)
class BackupResult:
    archive: Path
    files: tuple[str, ...]
    removed: tuple[Path, ...]


def run_backup(paths: Paths, dest: Path, keep: int, now: datetime) -> BackupResult:
    # Never created here: if a NAS share is not mounted, an archive in the empty local
    # folder would only look like a backup.
    if not dest.is_dir():
        raise OperationFailed(f"backup folder {dest} does not exist (is the share mounted?)")
    archive = dest / f"shelter-{now:%Y%m%d-%H%M%S}.tar.gz"
    mtime = int(now.timestamp())
    files: list[str] = []
    fd, tmp_name = tempfile.mkstemp(dir=dest, prefix=".shelter-", suffix=".tmp")
    tmp = Path(tmp_name)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as raw, tarfile.open(fileobj=raw, mode="w:gz") as tar:
            if paths.database.exists():
                _add(tar, "shelter.db", _snapshot(paths.database), mtime)
                files.append("shelter.db")
            if paths.config_file.exists():
                _add(tar, "config.toml", paths.config_file.read_bytes(), mtime)
                files.append("config.toml")
            for directory in _process_data(paths):
                name = f"processes/{directory.name}"
                tar.add(directory, arcname=name)
                files.append(name)
            if not files:
                raise OperationFailed("nothing to back up: no database or config.toml found")
        os.replace(tmp, archive)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise
    return BackupResult(archive, tuple(files), prune(dest, keep))


def prune(dest: Path, keep: int) -> tuple[Path, ...]:
    """Delete all but the newest `keep` (1 or more) archives. Other files are never touched."""
    archives = sorted(p for p in dest.iterdir() if _NAME.match(p.name))
    old = tuple(archives[: -max(keep, 1)])
    for path in old:
        path.unlink()
    return old


def _process_data(paths: Paths) -> list[Path]:
    if not paths.processes_data_dir.is_dir():
        return []
    return sorted(p for p in paths.processes_data_dir.iterdir() if p.is_dir())


def _snapshot(db: Path) -> bytes:
    """A consistent copy of a live WAL database, through SQLite's online backup."""
    with tempfile.TemporaryDirectory() as tmpdir:
        copy = Path(tmpdir) / "shelter.db"
        src = sqlite3.connect(f"{db.resolve().as_uri()}?mode=ro", uri=True)
        try:
            dst = sqlite3.connect(copy)
            try:
                src.backup(dst)
                # A standalone file: no -wal or -shm next to it on restore.
                dst.execute("PRAGMA journal_mode=DELETE")
            finally:
                dst.close()
        finally:
            src.close()
        return copy.read_bytes()


def _add(tar: tarfile.TarFile, name: str, data: bytes, mtime: int) -> None:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o600
    info.mtime = mtime
    tar.addfile(info, io.BytesIO(data))
