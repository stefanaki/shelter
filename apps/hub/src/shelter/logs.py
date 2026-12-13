import logging
from typing import TextIO

FORMAT = "%(levelname)s:     [%(name)s] %(message)s"


def configure(level: str, stream: TextIO | None = None) -> logging.Handler:
    """The hub's log, on the root logger so that every package of ours shares it: the hub
    (`shelter`), core (`shelter_core`), the interfaces and the plugins (`shelter_*`), each
    module logging by `__name__`. An error a person reads as "the hub's log says why" is
    logged there. Other libraries log their warnings and above only."""
    handler = logging.StreamHandler(stream)
    handler.setFormatter(logging.Formatter(FORMAT))
    handler.addFilter(_ours_or_a_warning)
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(level)
    return handler


def _ours_or_a_warning(record: logging.LogRecord) -> bool:
    ours = record.name == "shelter" or record.name.startswith(("shelter.", "shelter_"))
    return ours or record.levelno >= logging.WARNING
