"""The operations of a class: an entity type's and a connection's."""

import typing
from types import NoneType

from shelter_core.connection import Connection
from shelter_core.entities import Entity
from shelter_core.errors import PluginContractError
from shelter_core.oauth import OpenUrl
from shelter_core.operations import OperationFn, OperationMeta, operation_meta
from shelter_core.specs import OperationSpec, read_operation
from shelter_core.state import State


def entity_operations(cls: type[Entity[State]]) -> dict[str, OperationSpec]:
    """Every operation of an entity type, its own and those of the classes above it, by id.

    The id is `<type id>.<method>` of the type that declares it: `media.player.play` for
    every player. An operation that a helper or a mixin declares takes the id of the type
    nearest below it.
    """
    if cls.helper:
        raise PluginContractError(f"{cls.__name__} is a helper, not an entity type")
    specs: dict[str, OperationSpec] = {}
    for name, owner, fn, meta in _declared(cls, Entity):
        if meta.setup:
            raise PluginContractError(
                f"{cls.__name__}.{name}: a setup action belongs to a connection"
            )
        target = _nearest_type(cls, owner)
        spec = read_operation(f"{target.type_id}.{name}", fn, meta, target)
        specs[spec.id] = spec
    return specs


def connection_operations(cls: type, namespace: str) -> dict[str, OperationSpec]:
    """Every operation of a connection class, by id: `<namespace>.<method>`, where the
    namespace is its plugin's id. The kernel reads its own operations the same way."""
    reserved = Connection if Connection in cls.__mro__ else object
    specs: dict[str, OperationSpec] = {}
    for name, _, fn, meta in _declared(cls, reserved):
        spec = read_operation(f"{namespace}.{name}", fn, meta)
        if meta.setup:
            _check_setup(spec, fn)
        specs[spec.id] = spec
    return specs


# The shell runs a setup action from a button with no arguments, and opens its URL if any.
_SETUP_RESULTS = (OpenUrl, None, NoneType, OpenUrl | None)


def _check_setup(spec: OperationSpec, fn: OperationFn) -> None:
    required = [name for name, field in spec.args.model_fields.items() if field.is_required()]
    if required:
        raise PluginContractError(
            f"{spec.id}: a setup action is a button; it takes no required argument {required[0]!r}"
        )
    if typing.get_type_hints(fn)["return"] not in _SETUP_RESULTS:
        raise PluginContractError(f"{spec.id}: a setup action returns OpenUrl or None")


def _declared(cls: type, base: type) -> list[tuple[str, type, OperationFn, OperationMeta]]:
    """Each operation of `cls` by name, with the class that declares it and its declaration.
    A subclass implements an operation without the decorator, so pyright checks the
    signature against the declaration."""
    found: list[tuple[str, type, OperationFn, OperationMeta]] = []
    for name in sorted({name for klass in cls.__mro__ for name in vars(klass)}):
        declarations = [
            (klass, meta)
            for klass in cls.__mro__
            if (meta := operation_meta(vars(klass).get(name))) is not None
        ]
        if not declarations:
            continue
        if hasattr(base, name):
            raise PluginContractError(
                f"{cls.__name__}.{name}: a member of {base.__name__} is not an operation"
            )
        owner, meta = declarations[-1]
        if len(declarations) > 1:
            raise PluginContractError(_declared_twice(cls, name, [k for k, _ in declarations]))
        found.append((name, owner, vars(owner)[name], meta))
    return found


def _declared_twice(cls: type, name: str, declaring: list[type]) -> str:
    """`declaring` runs from the most derived class to the one above all others."""
    first, top = declaring[0], declaring[-1]
    if all(issubclass(first, klass) for klass in declaring):
        return (
            f"{cls.__name__}.{name}: {top.__name__} declares it; implement it without a decorator"
        )
    names = " and ".join(klass.__name__ for klass in declaring)
    every = "both" if len(declaring) == 2 else "all"
    return f"{cls.__name__}.{name}: {names} {every} declare {name}"


def _nearest_type(cls: type[Entity[State]], owner: type) -> type[Entity[State]]:
    """`owner` if it is a type, else the one type in `cls`'s bases nearest below it."""
    below_owner: list[type[Entity[State]]] = [
        klass
        for klass in cls.__mro__
        if issubclass(klass, Entity) and not klass.helper and issubclass(klass, owner)
    ]
    nearest = [
        klass
        for klass in below_owner
        if not any(other is not klass and issubclass(klass, other) for other in below_owner)
    ]
    if len(nearest) > 1:
        names = " and ".join(klass.__name__ for klass in nearest)
        raise PluginContractError(
            f"{cls.__name__}: {names} each bring the operations of {owner.__name__}, "
            "so they would have two ids"
        )
    return nearest[0]
