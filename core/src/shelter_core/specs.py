"""Operation specs: an operation's method, read into an argument model and a JSON Schema."""

import inspect
import typing
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from types import UnionType
from typing import Any, TypeGuard, Union, get_args, get_origin

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    PydanticUserError,
    TypeAdapter,
    create_model,
)
from pydantic.json_schema import GenerateJsonSchema

from shelter_core.caller import Caller
from shelter_core.entities import Entity
from shelter_core.errors import PluginContractError
from shelter_core.operations import OperationFn, OperationMeta
from shelter_core.state import ONE_OF_KEY, WITHIN_KEY, OneOf, State, Within
from shelter_core.values import Range

_ENTITY_KEY = "x-shelter-entity"
# An agent tool takes what it acts on under this name, so no operation's parameter has it.
TARGET_PARAM = "target"


@dataclass(frozen=True, slots=True, eq=False)
class OperationSpec:
    """One operation as the hub reads it from its method.

    `target`: the entity class whose operation it is; `None` for a connection's. `args`: the
    argument model, where a parameter typed as an entity class (`entities`) is the entity's
    id. `caller`: the parameter typed `Caller`, which the kernel passes and no call sends;
    it is in neither `params` nor `args`. `one_of` and `within`: the parameters that a
    target's state limits.
    """

    id: str
    meta: OperationMeta
    method: str
    target: type[Entity[State]] | None
    params: tuple[str, ...]
    args: type[BaseModel]
    result: TypeAdapter[object]
    entities: Mapping[str, type[Entity[State]]]
    caller: str | None
    one_of: Mapping[str, OneOf]
    within: Mapping[str, Within]

    def json_schema(
        self,
        states: Sequence[State] | None = None,
        *,
        generator: type[GenerateJsonSchema] = GenerateJsonSchema,
    ) -> dict[str, JsonValue]:
        """The argument schema, written by `generator`. Given `states`, those of the entities
        it may target now, a `OneOf` parameter's enum is the values they offer, and a
        `Within` parameter's bounds span their ranges."""
        schema: dict[str, JsonValue] = self.args.model_json_schema(schema_generator=generator)
        if states is None:
            return schema
        for param, one_of in self.one_of.items():
            values = sorted({value for state in states for value in one_of.allowed(state)})
            for variant in _marked(schema, param, ONE_OF_KEY):
                variant["enum"] = list[JsonValue](values)
        for param, within in self.within.items():
            ranges = [found for state in states if (found := within.bounds(state)) is not None]
            if not ranges:
                continue
            for variant in _marked(schema, param, WITHIN_KEY):
                variant["minimum"] = min(r.min for r in ranges)
                variant["maximum"] = max(r.max for r in ranges)
        return schema


def _marked(schema: dict[str, JsonValue], param: str, key: str) -> list[dict[str, JsonValue]]:
    """The parts of a parameter's schema that carry a marker's `key`: the property itself, or
    one of its `anyOf` variants when the parameter is optional."""
    properties = schema.get("properties")
    prop = properties.get(param) if isinstance(properties, dict) else None
    if not isinstance(prop, dict):
        return []
    variants = prop.get("anyOf", [prop])
    if not isinstance(variants, list):
        return []
    return [variant for variant in variants if isinstance(variant, dict) and key in variant]


def read_operation(
    op_id: str,
    fn: OperationFn,
    meta: OperationMeta,
    target: type[Entity[State]] | None = None,
) -> OperationSpec:
    """Read `fn`'s signature into an `OperationSpec`. `target` is the entity class whose
    operation it is; `None` for a connection's."""
    try:
        hints = typing.get_type_hints(fn, include_extras=True)
    except Exception as err:
        raise PluginContractError(f"{op_id}: cannot resolve type hints: {err}") from err

    # An annotation and a default, or `Field`, by parameter. `Any`: pyright checks a `**`
    # mapping against every keyword of `create_model`, `__doc__` and `__base__` too.
    fields: dict[str, Any] = {}
    params: list[str] = []
    caller: str | None = None
    entities: dict[str, type[Entity[State]]] = {}
    one_of: dict[str, OneOf] = {}
    within: dict[str, Within] = {}
    for param in inspect.signature(fn).parameters.values():
        if param.name == "self":
            continue
        if param.kind not in (param.POSITIONAL_OR_KEYWORD, param.KEYWORD_ONLY):
            raise PluginContractError(f"{op_id}: *args and **kwargs are not allowed")
        if param.name == TARGET_PARAM:
            raise PluginContractError(f"{op_id}: no parameter may be named {TARGET_PARAM!r}")
        if param.name not in hints:
            raise PluginContractError(f"{op_id}: parameter {param.name!r} needs a type")
        hint = hints[param.name]
        if _is_caller(op_id, hint):
            if caller is not None:
                raise PluginContractError(f"{op_id}: an operation takes one Caller parameter")
            caller = param.name
            continue
        default = ... if param.default is param.empty else param.default
        params.append(param.name)
        if (entity_class := _entity_class(op_id, hint)) is not None:
            entities[param.name] = entity_class
            extra: dict[str, JsonValue] = {_ENTITY_KEY: entity_class.type_id}
            fields[param.name] = (
                str,
                Field(default, description="Entity id", json_schema_extra=extra),
            )
            continue
        if (found := _marker(op_id, hint, OneOf, str)) is not None:
            one_of[param.name] = _checked_one_of(op_id, found, target)
        if (found := _marker(op_id, hint, Within, int)) is not None:
            within[param.name] = _checked_within(op_id, found, target)
        fields[param.name] = (hint, default)
    if "return" not in hints:
        raise PluginContractError(f"{op_id}: needs a return type")
    return OperationSpec(
        id=op_id,
        meta=meta,
        method=fn.__name__,
        target=target,
        params=tuple(params),
        args=_args_model(op_id, fields),
        result=_result(op_id, hints["return"]),
        entities=entities,
        caller=caller,
        one_of=one_of,
        within=within,
    )


def _args_model(op_id: str, fields: dict[str, Any]) -> type[BaseModel]:
    try:
        return create_model(
            op_id.replace(".", "_") + "_args", __config__=ConfigDict(extra="forbid"), **fields
        )
    except (PydanticUserError, TypeError) as err:
        raise PluginContractError(f"{op_id}: unsupported parameter type: {err}") from err


# `get_type_hints` gives an annotation as `Any`, which pydantic takes as a type form.
def _result(op_id: str, hint: Any) -> TypeAdapter[object]:
    try:
        return TypeAdapter[object](hint)
    except PydanticUserError as err:
        raise PluginContractError(f"{op_id}: unsupported return type: {err}") from err


def _inner(hint: object) -> list[object]:
    """Every type and `Annotated` metadata nested inside `hint`, `hint` excluded."""
    found: list[object] = [*getattr(hint, "__metadata__", ())]
    for arg in get_args(hint):
        found += [arg, *_inner(arg)]
    return found


def _is_entity_class(hint: object) -> TypeGuard[type[Entity[State]]]:
    return isinstance(hint, type) and issubclass(hint, Entity)


def _entity_class(op_id: str, hint: object) -> type[Entity[State]] | None:
    """The class of a parameter typed as an entity class; that must be its whole type."""
    if _is_entity_class(hint):
        if hint.helper:
            raise PluginContractError(f"{op_id}: {hint.__name__} is a helper, not an entity type")
        return hint
    if any(_is_entity_class(inner) for inner in _inner(hint)):
        raise PluginContractError(f"{op_id}: an entity class must be a parameter's whole type")
    return None


def _is_caller(op_id: str, hint: object) -> bool:
    """Whether a parameter is the caller; `Caller` must be its whole type."""
    if hint is Caller:
        return True
    if Caller in _inner(hint):
        raise PluginContractError(f"{op_id}: Caller must be a parameter's whole type")
    return False


def _marker[M: (OneOf, Within)](op_id: str, hint: object, kind: type[M], base: type) -> M | None:
    """The marker of `Annotated[base, kind(field)]`, also as `... | None`."""
    members = get_args(hint) if get_origin(hint) in (Union, UnionType) else (hint,)
    for member in members:
        metadata: tuple[object, ...] = getattr(member, "__metadata__", ())
        found = next((m for m in metadata if isinstance(m, kind)), None)
        if found is not None and get_args(member)[0] is base:
            return found
    if any(isinstance(inner, kind) for inner in _inner(hint)):
        name = kind.__name__
        raise PluginContractError(
            f"{op_id}: write a {name} as Annotated[{base.__name__}, {name}(field)], or that | None"
        )
    return None


def _checked_one_of(op_id: str, one_of: OneOf, target: type[Entity[State]] | None) -> OneOf:
    model = _state_model(op_id, "OneOf", target)
    members = _field_types(model, one_of.field)
    if not any(
        get_origin(m) in (list, tuple, set, frozenset) and any(map(_has_id, get_args(m)))
        for m in members
    ):
        raise PluginContractError(
            f"{op_id}: OneOf({one_of.field!r}) must name a list field of {model.__name__}, "
            "of str or of values with an id"
        )
    return one_of


def _has_id(element: object) -> bool:
    """A string is its own id; a model has a field `id`, a string."""
    if element is str:
        return True
    if isinstance(element, type) and issubclass(element, BaseModel):
        id_field = element.model_fields.get("id")
        return id_field is not None and id_field.annotation is str
    return False


def _checked_within(op_id: str, within: Within, target: type[Entity[State]] | None) -> Within:
    model = _state_model(op_id, "Within", target)
    members = _field_types(model, within.field)
    if not any(isinstance(m, type) and issubclass(m, Range) for m in members):
        raise PluginContractError(
            f"{op_id}: Within({within.field!r}) must name a Range field of {model.__name__}"
        )
    return within


def _state_model(op_id: str, kind: str, target: type[Entity[State]] | None) -> type[State]:
    if target is None:
        raise PluginContractError(
            f"{op_id}: a {kind} parameter reads its target's state; a connection's operation "
            "has no target"
        )
    return target.state_model


def _field_types(model: type[State], name: str) -> tuple[object, ...]:
    """The types a state field may hold, besides `None`; none for a field the model lacks."""
    field = model.model_fields.get(name)
    if field is None:
        return ()
    annotation = field.annotation
    members = (
        get_args(annotation) if get_origin(annotation) in (Union, UnionType) else (annotation,)
    )
    return tuple(m for m in members if m is not type(None))
