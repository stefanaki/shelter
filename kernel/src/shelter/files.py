"""Files only this user may read."""

from pathlib import Path


def private_dir(path: Path) -> None:
    """An existing directory keeps its mode: the person chose it."""
    if not path.exists():
        path.mkdir(parents=True)
        # mkdir's mode is masked by the umask.
        path.chmod(0o700)
