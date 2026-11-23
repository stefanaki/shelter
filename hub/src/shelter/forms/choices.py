"""Choices: an enum, or a union of choices and consts, as one choice node (§4.1)."""

from collections.abc import Sequence

from pydantic import JsonValue

from shelter.forms.jsonschema import Schema, as_list, as_str
from shelter.forms.labels import choice_label
from shelter.forms.spec import Choice, ChoiceNode, ChoiceOption, ConstNode, Node

# On a field whose enum the hub fills (a step's entities and their options): a choice at any
# length, even of one value or none, so the person sees what a step targets.
CHOICE_KEY = "x-shelter-choice"


def enum_node(flat: Schema, enum: Sequence[JsonValue]) -> ChoiceNode | ConstNode | None:
    """The node of an enum: a const for one value, else a choice. None if a value is not
    plain, or there is none."""
    values = [v for v in enum if isinstance(v, str | int | float | bool)]
    filled = flat.get(CHOICE_KEY) is True
    if len(values) != len(enum) or not (values or filled):
        return None
    if len(values) == 1 and not filled:
        return ConstNode(value=values[0])
    return ChoiceNode(options=_labelled([_option(v) for v in values], flat))


def union_choice(flat: Schema, nodes: Sequence[Node]) -> ChoiceNode | None:
    """A union of choices and consts as one choice (`Encoder | Literal["auto"]`), or None."""
    options: list[ChoiceOption] = []
    for node in nodes:
        if isinstance(node, ChoiceNode):
            options += node.options
        elif isinstance(node, ConstNode) and isinstance(node.value, str | int | float | bool):
            options.append(_option(node.value))
        else:
            return None
    return ChoiceNode(options=_labelled(options, flat))


def _option(value: Choice) -> ChoiceOption:
    return ChoiceOption(value=value, label=choice_label(value))


def _labelled(options: list[ChoiceOption], flat: Schema) -> list[ChoiceOption]:
    """`options` with the labels of a `Labels` marker."""
    pairs = [p for p in as_list(flat.get("x-shelter-labels")) if isinstance(p, dict)]

    def label(choice: ChoiceOption) -> str:
        for pair in pairs:
            value = pair.get("value")
            if type(value) is type(choice.value) and value == choice.value:
                return as_str(pair.get("label")) or choice.label
        return choice.label

    return [ChoiceOption(value=o.value, label=label(o)) for o in options]
