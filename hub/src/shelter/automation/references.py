"""Trigger references in step arguments (D15): `{entity}`, `{old.<path>}` and
`{new.<path>}` in a string, filled in from the state change that fired the run."""

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import Step

from shelter.automation.model import PATH, Delay

REFERENCE = re.compile(rf"\{{(entity|(?:old|new)\.{PATH})\}}")


@dataclass(frozen=True, slots=True)
class Change:
    """A change of an entity's value: what trigger references are filled from."""

    entity: str
    old: Mapping[str, JsonValue]
    new: Mapping[str, JsonValue]


def reaches(value: Mapping[str, JsonValue], path: str) -> bool:
    """Whether the value has something, null included, at a dotted path."""
    return _walk(value, path)[0]


def resolve(value: Mapping[str, JsonValue], path: str) -> JsonValue:
    """What is at a dotted path in the value (`current.temperature`, `daily.0.precip_prob`);
    None where the value lacks it."""
    return _walk(value, path)[1]


def _walk(value: Mapping[str, JsonValue], path: str) -> tuple[bool, JsonValue]:
    found: JsonValue = dict(value)
    for key in path.split("."):
        if isinstance(found, dict) and key in found:
            found = found[key]
        elif isinstance(found, list) and key.isdigit() and int(key) < len(found):
            found = found[int(key)]
        else:
            return False, None
    return True, found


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
    side, path = reference.split(".", 1)
    return resolve(change.old if side == "old" else change.new, path)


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
