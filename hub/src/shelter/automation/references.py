"""Trigger references in step arguments (D15): `{entity}`, `{old.<path>}` and
`{new.<path>}` in a string, filled in from the state change that fired the run."""

import json
import re
from collections.abc import Mapping, Sequence

from pydantic import JsonValue
from shelter_core import Step

from shelter.automation.model import Delay
from shelter.automation.triggers import Change

REFERENCE = re.compile(r"\{(entity|(?:old|new)(?:\.[A-Za-z0-9_-]+)+)\}")


def fill(steps: Sequence[Step | Delay], change: Change | None) -> list[Step | Delay]:
    """The steps with their references filled in. Without a state change (a run by hand,
    a time or sun trigger) and for a path the value lacks, a reference becomes empty."""
    return [
        s if isinstance(s, Delay) else Step(op=s.op, args=_fill_args(s.args, change)) for s in steps
    ]


def _fill_args(args: Mapping[str, JsonValue], change: Change | None) -> dict[str, JsonValue]:
    return {key: _fill(value, change) for key, value in args.items()}


def _fill(value: JsonValue, change: Change | None) -> JsonValue:
    if isinstance(value, str):
        return REFERENCE.sub(lambda m: _text(_lookup(m.group(1), change)), value)
    if isinstance(value, list):
        return [_fill(v, change) for v in value]
    if isinstance(value, dict):
        return _fill_args(value, change)
    return value


def _lookup(reference: str, change: Change | None) -> JsonValue:
    if change is None:
        return None
    if reference == "entity":
        return change.entity
    side, *path = reference.split(".")
    found: JsonValue = dict(change.old if side == "old" else change.new)
    for key in path:
        if isinstance(found, dict):
            found = found.get(key)
        elif isinstance(found, list) and key.isdigit() and int(key) < len(found):
            found = found[int(key)]
        else:
            return None
    return found


def _text(value: JsonValue) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return value
    if isinstance(value, dict | list):
        return json.dumps(value, ensure_ascii=False)
    return str(value)
