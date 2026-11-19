"""Files only this user may read."""

from pathlib import Path


def private_dir(path: Path) -> None:
    """Create `path` as 0700 when it does not exist; an existing one is the person's choice."""
    if not path.exists():
        path.mkdir(parents=True)
        # mkdir's mode is masked by the umask.
        path.chmod(0o700)
