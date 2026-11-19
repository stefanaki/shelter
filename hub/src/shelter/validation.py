"""Validation errors said briefly, for people."""

from pydantic import ValidationError
from shelter_core import describe_error


def summarize(err: ValidationError, whole: str) -> str:
    """`where: what` for each problem, joined by `; `. `whole` names a problem with the
    value as a whole."""
    parts: list[str] = []
    for error in err.errors():
        where = ".".join(str(part) for part in error["loc"]) or whole
        parts.append(f"{where}: {error['msg']}")
    return "; ".join(parts)


def explain(err: Exception, whole: str) -> str:
    """What a failed `model_validate` found wrong. A plugin's validator may raise more than
    ValueError, so any error is said."""
    return summarize(err, whole) if isinstance(err, ValidationError) else describe_error(err)
