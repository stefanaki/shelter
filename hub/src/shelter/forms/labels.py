"""The text a form shows: labels from names, choice labels and placeholders."""

import json
import re
from collections.abc import Sequence

from pydantic import JsonValue

from shelter.forms.jsonschema import Schema, as_list, as_str, def_name
from shelter.forms.spec import Choice, ChoiceNode, ChoiceOption, ConstNode, Node

_ACRONYMS = frozenset(
    {"api", "ca", "dns", "fps", "http", "https", "id", "ip", "mac", "tls", "tv", "uri", "url"}
)
_CAMEL = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")
_SEPARATORS = re.compile(r"[\s_\-]+")


def label_of(name: str) -> str:
    """`name` in sentence case, with acronyms in upper case: `ca_cert` gives "CA cert". Snake,
    kebab and camel case; a word in capitals (`PC`) stays as it is."""
    words = [_word(w) for w in _SEPARATORS.split(_CAMEL.sub(" ", name)) if w]
    if not words:
        return name
    return " ".join([words[0][:1].upper() + words[0][1:], *words[1:]])


def _word(word: str) -> str:
    if word.lower() in _ACRONYMS:
        return word.upper()
    return word.lower() if word.istitle() else word


def choice_label(value: Choice) -> str:
    """A choice's value as a label: `is_not` gives "Is not". Its case stays: it may be a name."""
    if not isinstance(value, str):
        return json.dumps(value)
    words = [w.upper() if w in _ACRONYMS else w for w in value.split("_") if w]
    text = " ".join(words) or value
    return text[:1].upper() + text[1:]


def option(value: Choice) -> ChoiceOption:
    return ChoiceOption(value=value, label=choice_label(value))


def plain_options(nodes: Sequence[Node]) -> list[ChoiceOption] | None:
    """The options of a union of choices and consts (`Encoder | Literal["auto"]`), or None."""
    options: list[ChoiceOption] = []
    for node in nodes:
        if isinstance(node, ChoiceNode):
            options += node.options
        elif isinstance(node, ConstNode) and isinstance(node.value, str | int | float | bool):
            options.append(option(node.value))
        else:
            return None
    return options


def labelled(options: list[ChoiceOption], flat: Schema) -> list[ChoiceOption]:
    """`options` with the labels of a `Labels` marker."""
    pairs = [p for p in as_list(flat.get("x-shelter-labels")) if isinstance(p, dict)]

    def label(choice: ChoiceOption) -> str:
        for pair in pairs:
            value = pair.get("value")
            if type(value) is type(choice.value) and value == choice.value:
                return as_str(pair.get("label")) or choice.label
        return choice.label

    return [ChoiceOption(value=o.value, label=label(o)) for o in options]


def field_title(schema: JsonValue) -> str | None:
    """The title written on a field, also on a member of its union. A model's title is in its
    definition, never beside a `$ref`, so it is not the field's."""
    if not isinstance(schema, dict):
        return None
    members = [*as_list(schema.get("anyOf")), *as_list(schema.get("oneOf"))]
    found = [schema, *(m for m in members if isinstance(m, dict))]
    return next((t for m in found if (t := as_str(m.get("title")))), None)


def variant_label(member: JsonValue, node: Node) -> str:
    """A variant of a union without a tag: its title, its model's name, else its kind."""
    if node.label:
        return node.label
    ref = member.get("$ref") if isinstance(member, dict) else None
    return label_of(def_name(ref) if isinstance(ref, str) else node.kind)


def placeholder(examples: JsonValue) -> str | None:
    """The first of a field's examples, as text."""
    if not isinstance(examples, list) or not examples:
        return None
    first = examples[0]
    return first if isinstance(first, str) else json.dumps(first)
