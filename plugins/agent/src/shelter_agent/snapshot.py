"""The home right now: the last message of each round, rebuilt every time and never saved
(D20).

Each entity is a summary of its state: the top-level scalar fields, as compact JSON. Lists,
objects, empty values and long strings are detail, which the agent reads with `state`.
"""

import json
import logging
import typing
from collections.abc import Callable, Sequence
from datetime import datetime

from shelter_core import EntityInfo, EntityState, State, Timestamp

log = logging.getLogger(__name__)

MAX_STRING = 60  # characters; a longer string is detail
DIGITS = 2  # a float's decimals

SPOKEN = (
    "Your reply to this request will be read aloud: answer in one or two short, natural "
    "sentences, with no lists, symbols or ids."
)

type Scalar = bool | int | float | str
type StateOf = Callable[[str], EntityState | None]


def home_snapshot(
    entities: Sequence[EntityInfo], state_of: StateOf, *, now: float, locale: str, aloud: bool
) -> str:
    """The states of `entities`, read with `state_of` (`hub.state`). It is sent as a user
    message, so it says it comes from the hub."""
    lines = [
        f"Home right now ({_local(now, '%A %Y-%m-%d %H:%M')}, local time). UI language: {locale}.",
        "The hub adds this message to each request; the person did not write it.",
        "",
        "Entities, as `id: {top-level fields}`:",
    ]
    lines += [f"- {e.id}: {_entry(e.id, state_of(e.id))}" for e in entities] or ["- (none)"]
    if aloud:
        lines += ["", SPOKEN]
    return "\n".join(lines)


def summary(state: State) -> str:
    """The state's top-level scalar fields as compact JSON, a `Timestamp` as local time."""
    fields: dict[str, Scalar] = {}
    for name, field in type(state).model_fields.items():
        raw: object = getattr(state, name)
        if isinstance(raw, (int, float)) and _is_timestamp(field.annotation):
            fields[name] = _local(raw, "%Y-%m-%d %H:%M")
        elif isinstance(raw, float):
            rounded = round(raw, DIGITS)
            fields[name] = int(rounded) if rounded.is_integer() else rounded
        elif isinstance(raw, (bool, int)) or (isinstance(raw, str) and 0 < len(raw) <= MAX_STRING):
            fields[name] = raw
    return json.dumps(fields, ensure_ascii=False, separators=(",", ":"))


def _entry(entity_id: str, state: EntityState | None) -> str:
    if state is None or state.value is None:
        return "unknown"
    if state.status == "offline":
        return "offline"
    try:
        shown = summary(state.value)
    except Exception:
        log.exception("could not summarise %s", entity_id)
        shown = "unreadable"
    return f"{shown} (last known)" if state.status == "restored" else shown


def _is_timestamp(annotation: object) -> bool:
    return annotation is Timestamp or Timestamp in typing.get_args(annotation)


def _local(at: float, form: str) -> str:
    return datetime.fromtimestamp(at).astimezone().strftime(form)
