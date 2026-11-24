"""Suggestions on demand: a settings field's source, found by the field's path in the form,
run within a time limit."""

import asyncio
import logging
from collections.abc import Mapping, Sequence

from shelter_core import Plugin, describe_error
from shelter_core.forms import SuggestRequest

from shelter.admin.models import SuggestionOut
from shelter.forms import FormSpec, Node
from shelter.forms.spec import (
    JsonNode,
    ListNode,
    MapNode,
    ObjectNode,
    RefNode,
    TextNode,
    TupleNode,
    UnionNode,
)

log = logging.getLogger(__name__)

SUGGEST_TIMEOUT = 3.0


def source_at(form: FormSpec, path: Sequence[str | int]) -> str | None:
    """The suggestion source of the text field at `path`: names into objects and maps, an
    index into a list (any index matches its item) or a tuple. A union tries each variant."""
    return _source(form.root, tuple(path), form.defs)


def _source(
    node: Node | ObjectNode | JsonNode, path: tuple[str | int, ...], defs: Mapping[str, Node]
) -> str | None:
    if isinstance(node, RefNode):
        target = defs.get(node.name)
        return None if target is None else _source(target, path, defs)
    if isinstance(node, UnionNode):
        found = (_source(variant.node, path, defs) for variant in node.variants)
        return next((source for source in found if source is not None), None)
    if not path:
        return node.suggest if isinstance(node, TextNode) else None
    head, rest = path[0], path[1:]
    match node:
        case ObjectNode() if isinstance(head, str):
            slot = next((slot for slot in node.fields if slot.name == head), None)
            return None if slot is None else _source(slot.node, rest, defs)
        case ListNode() if isinstance(head, int):
            return _source(node.item, rest, defs)
        case TupleNode() if isinstance(head, int) and 0 <= head < len(node.items):
            return _source(node.items[head], rest, defs)
        case MapNode() if isinstance(head, str):
            return _source(node.value, rest, defs)
        case _:
            return None


async def suggestions(plugin: Plugin, source: str, request: SuggestRequest) -> list[SuggestionOut]:
    """What the plugin's `source` suggests; nothing when it fails, is slow or gives values
    that do not read."""
    limit = asyncio.timeout(SUGGEST_TIMEOUT)
    try:
        async with limit:
            found = await plugin.suggest[source](request)
        return [
            SuggestionOut(value=s.value, label=s.label or s.value, detail=s.detail) for s in found
        ]
    except Exception as err:
        # A form without suggestions still works: the person types the value.
        if isinstance(err, TimeoutError) and limit.expired():
            log.warning(
                "%s: suggestions from %s took over %s s", plugin.id, source, SUGGEST_TIMEOUT
            )
        else:
            log.warning(
                "%s: suggestions from %s failed: %s", plugin.id, source, describe_error(err)
            )
        return []
