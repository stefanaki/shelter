import json
import re

from pydantic import JsonValue
from shelter_core.form_spec import Choice, Node

from shelter.forms.jsonschema import as_list, as_str, def_name

_ACRONYMS = frozenset(
    {
        "api",
        "ca",
        "dns",
        "fps",
        "http",
        "https",
        "id",
        "ip",
        "lqi",
        "mac",
        "tls",
        "tv",
        "uri",
        "url",
    }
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
    """The first of a field's examples, as text. A list of plain values gives its items, joined
    by commas."""
    if not isinstance(examples, list) or not examples:
        return None
    first = examples[0]
    if isinstance(first, list) and all(isinstance(i, str | int | float) for i in first):
        return ", ".join(i if isinstance(i, str) else json.dumps(i) for i in first) or None
    return first if isinstance(first, str) else json.dumps(first)
