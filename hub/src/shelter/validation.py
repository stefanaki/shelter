"""Validation errors said briefly, for people."""

from pydantic import ValidationError


def summarize(err: ValidationError, whole: str) -> str:
    """`where: what` for each problem, joined by `; `. `whole` names a problem with the
    value as a whole."""
    parts: list[str] = []
    for error in err.errors():
        where = ".".join(str(part) for part in error["loc"]) or whole
        parts.append(f"{where}: {error['msg']}")
    return "; ".join(parts)
