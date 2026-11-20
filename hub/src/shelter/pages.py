"""A running connection's pages (§4.5), checked against its plugin's operations."""

import re
from collections.abc import Iterable
from dataclasses import dataclass

from shelter_core import Page, Plugin, PluginContractError

_PAGE_ID = re.compile(r"^[a-z][a-z0-9_]*$")


@dataclass(frozen=True, slots=True)
class ShownPage:
    """A page with its ids made global: entity ids, and its queries' operation ids."""

    id: str
    connection: str
    title: str | dict[str, str]
    icon: str | None
    guests: bool
    entities: tuple[str, ...]
    queries: tuple[str, ...]


def read_pages(connection: str, plugin: Plugin, pages: Iterable[Page]) -> tuple[ShownPage, ...]:
    """Raises `PluginContractError` for a bad id, a repeated one, or a query that is not
    the plugin's or that a guest page's guests could not call."""
    queries = {spec.method: spec for spec in plugin.operations.values()}
    shown: dict[str, ShownPage] = {}
    for page in pages:
        if not _PAGE_ID.match(page.id):
            raise PluginContractError(
                f"{connection}: page id {page.id!r} must match {_PAGE_ID.pattern}"
            )
        if page.id in shown:
            raise PluginContractError(f"{connection}: two pages {page.id!r}")
        if isinstance(page.entities, str) or isinstance(page.queries, str):
            raise PluginContractError(f"{connection}.{page.id}: entities and queries are lists")
        ops: list[str] = []
        for name in page.queries:
            spec = queries.get(name)
            if spec is None:
                raise PluginContractError(f"{connection}.{page.id}: no query {name!r}")
            if spec.meta.kind != "query":
                raise PluginContractError(f"{connection}.{page.id}: {name!r} is not a query")
            if page.guests and not spec.meta.guests:
                raise PluginContractError(
                    f"{connection}.{page.id}: guests cannot call {spec.id}, a query of a guest page"
                )
            ops.append(spec.id)
        shown[page.id] = ShownPage(
            id=f"{connection}.{page.id}",
            connection=connection,
            title=page.title if isinstance(page.title, str) else dict(page.title),
            icon=page.icon,
            guests=page.guests,
            entities=tuple(f"{connection}.{local_id}" for local_id in page.entities),
            queries=tuple(ops),
        )
    return tuple(shown.values())
