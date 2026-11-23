"""Contracts: operation interfaces in `shelter-core` that plugins implement by subclassing."""

import re

from shelter_core.entities import EntityType
from shelter_core.errors import PluginContractError
from shelter_core.operations import OperationFn, operation_meta, read_operation

_NAMESPACE = re.compile(r"^[a-z][a-z0-9_]*$")
_DEFAULT_ATTR = "__shelter_default__"


class Contract:
    """Base class of a contract, an interface for entities of one contract type.

    `class Player(Contract, namespace="media", entity_type=MediaPlayer)` defines one; its
    `@action` and `@query` methods are operations `media.<method>`, whichever plugin
    implements them. An operation's `Ref` parameter must target `entity_type`.
    A plugin implements it as `class Spotify(Connection[S], Player)` and overrides each
    operation without a decorator, so pyright checks the signatures. An operation marked
    `@default` may be left out; its body runs instead. Methods without a decorator are
    hub-only: called in-process, never operations.
    """

    # A class keyword, not `Contract[T]`: pyright refuses a class with two specializations
    # of one generic base, and a plugin may implement two contracts (Player and Source).
    def __init_subclass__(
        cls, *, namespace: str | None = None, entity_type: type[EntityType] | None = None
    ) -> None:
        super().__init_subclass__()
        if namespace is None and entity_type is None:
            return
        if namespace is None or entity_type is None:
            raise PluginContractError(f"{cls.__name__}: give both namespace and entity_type")
        if not _NAMESPACE.match(namespace):
            raise PluginContractError(f"contract namespace {namespace!r} must match {_NAMESPACE}")
        if not entity_type.contract:
            raise PluginContractError(
                f"{cls.__name__}: {entity_type.type_name()} is not a contract type"
            )
        _check_operations(cls, namespace, entity_type)
        # Read with `vars()`: only the defining class counts, not one that implements it.
        cls.__shelter_namespace__ = namespace


def default[F: OperationFn](fn: F) -> F:
    """Mark a contract operation whose body is the implementation of a plugin that leaves
    it out (typically a refusal)."""
    setattr(fn, _DEFAULT_ATTR, True)
    return fn


def has_default(fn: object) -> bool:
    """Whether `fn` is marked `@default`."""
    return getattr(fn, _DEFAULT_ATTR, False) is True


def contract_namespace(cls: type) -> str | None:
    """The namespace if `cls` defines a contract (not only implements one)."""
    namespace = vars(cls).get("__shelter_namespace__")
    return namespace if isinstance(namespace, str) else None


def _check_operations(cls: type, namespace: str, target: type[EntityType]) -> None:
    for name, fn in vars(cls).items():
        if (meta := operation_meta(fn)) is None:
            if has_default(fn):
                raise PluginContractError(f"{cls.__name__}.{name}: @default needs an operation")
            continue
        spec = read_operation(f"{namespace}.{name}", fn, meta)
        if spec.entity_type is not None and spec.entity_type is not target:
            raise PluginContractError(
                f"{spec.id}: targets {spec.entity_type.type_name()}, "
                f"not the contract's {target.type_name()}"
            )
