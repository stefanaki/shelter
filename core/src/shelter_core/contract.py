"""Contracts: operation interfaces in `shelter-core` that plugins implement by subclassing."""

import re

from shelter_core.entities import EntityType
from shelter_core.errors import PluginContractError

_NAMESPACE = re.compile(r"^[a-z][a-z0-9_]*$")


class Contract[T: EntityType]:
    """Base class of a contract, an interface for entities of type `T`.

    `class Player(Contract[MediaPlayer], namespace="media")` defines one; its `@action` and
    `@query` methods are operations `media.<method>`, whichever plugin implements them.
    A plugin implements it as `class Spotify(Connection[S], Player)` and overrides each
    operation without a decorator, so pyright checks the signatures. Methods without a
    decorator are hub-only: called in-process, never operations.
    """

    def __init_subclass__(cls, *, namespace: str | None = None) -> None:
        super().__init_subclass__()
        if namespace is None:
            return
        if not _NAMESPACE.match(namespace):
            raise PluginContractError(f"contract namespace {namespace!r} must match {_NAMESPACE}")
        # Read with `vars()`: only the defining class counts, not one that implements it.
        cls.__shelter_namespace__ = namespace


def contract_namespace(cls: type) -> str | None:
    """The namespace if `cls` defines a contract (not only implements one)."""
    namespace = vars(cls).get("__shelter_namespace__")
    return namespace if isinstance(namespace, str) else None
