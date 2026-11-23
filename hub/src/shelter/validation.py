"""Validation errors: said briefly for people, and placed by field for forms."""

from pydantic import JsonValue, TypeAdapter, ValidationError
from pydantic_core import to_jsonable_python
from shelter_core import Issue, describe_error

_CTX = TypeAdapter(dict[str, JsonValue])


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


def issues(err: ValidationError) -> tuple[Issue, ...]:
    """Each problem at its place, for a form to show on its field. A validator's exception
    in `ctx` becomes its text."""
    return tuple(
        Issue(
            loc=tuple(error["loc"]),
            type=error["type"],
            message=error["msg"],
            ctx=_CTX.validate_python(to_jsonable_python(error.get("ctx", {}), fallback=str)),
        )
        for error in err.errors(include_url=False, include_input=False)
    )
