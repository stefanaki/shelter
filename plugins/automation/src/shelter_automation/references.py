"""Trigger references in step arguments (D15): `{entity}`, `{old.<path>}`, `{new.<path>}` and
`{event.<path>}` in a string, filled in from what fired the run."""

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from pydantic import JsonValue
from shelter_core import Call

from shelter_automation.model import PATH, Delay

REFERENCE = re.compile(rf"\{{(entity|(?:old|new|event)\.{PATH})\}}")


@dataclass(frozen=True, slots=True)
class Seen:
    """What a state or an event trigger saw: the entity, and its value before and after a
    change or the event it emitted."""

    entity: str
    old: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue])
    new: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue])
    event: Mapping[str, JsonValue] = field(default_factory=dict[str, JsonValue])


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


def fill(steps: Sequence[Call | Delay], seen: Seen | None) -> list[Call | Delay]:
    """Without a trigger that saw something (a run by hand, a time or sun trigger), and for
    a path the value lacks, a reference becomes empty."""
    return [
        step
        if isinstance(step, Delay)
        else Call(target=step.target, op=step.op, args=_fill_args(step.args, seen))
        for step in steps
    ]


def _fill_args(args: Mapping[str, JsonValue], seen: Seen | None) -> dict[str, JsonValue]:
    return {key: _fill(value, seen) for key, value in args.items()}


def _fill(value: JsonValue, seen: Seen | None) -> JsonValue:
    if isinstance(value, str):
        return REFERENCE.sub(lambda m: _text(_lookup(m.group(1), seen)), value)
    if isinstance(value, list):
        return [_fill(v, seen) for v in value]
    if isinstance(value, dict):
        return _fill_args(value, seen)
    return value


def _lookup(reference: str, seen: Seen | None) -> JsonValue:
    if seen is None:
        return None
    if reference == "entity":
        return seen.entity
    side, path = reference.split(".", 1)
    values = {"old": seen.old, "new": seen.new, "event": seen.event}
    return resolve(values[side], path)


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
