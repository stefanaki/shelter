"""Operations: `@action` and `@query` methods, read into an args model and a JSON Schema."""

import copy
import inspect
import typing
from collections.abc import Awaitable, Callable, Mapping, Sequence
from dataclasses import dataclass, field
from types import UnionType
from typing import Literal, Union, cast, get_args, get_origin

from pydantic import BaseModel, ConfigDict, Field, JsonValue, PydanticUserError, create_model
from pydantic.json_schema import GenerateJsonSchema

from shelter_core.entities import Entity, EntityType, Option, Range, Ref
from shelter_core.errors import PluginContractError

type OperationFn = Callable[..., Awaitable[object]]

_META_ATTR = "__shelter_operation__"

# An operation without a Ref takes its connection as this argument (several connections).
CONNECTION_ARG = "connection"


@dataclass(frozen=True, slots=True)
class OperationMeta:
    """What `@action` and `@query` declare. See `action` for the fields."""

    kind: Literal["action", "query"]
    description: str
    guests: bool = False
    confirm: bool = False
    timeout: float = 10.0
    agent: bool = True
    ui: bool = True

    def __post_init__(self) -> None:
        if self.timeout <= 0:
            raise PluginContractError(f"timeout must be positive, not {self.timeout}")


def action[F: OperationFn](
    description: str,
    *,
    guests: bool = False,
    confirm: bool = False,
    timeout: float = 10.0,
    agent: bool = True,
    ui: bool = True,
) -> Callable[[F], F]:
    """Declare an operation that changes something.

    `description` is written for the model. `guests`: guests may call it (on entities they
    see). `confirm`: refused without a person's approval. `agent`: an agent tool. `ui`: shown
    in the UI's forms.
    """
    return _mark(OperationMeta("action", description, guests, confirm, timeout, agent, ui))


def query[F: OperationFn](
    description: str,
    *,
    guests: bool = False,
    confirm: bool = False,
    timeout: float = 10.0,
    agent: bool = False,
    ui: bool = True,
) -> Callable[[F], F]:
    """Declare an operation that reads something and returns a model or bytes.

    The fields are those of `action`; a query is not an agent tool unless `agent=True`.
    """
    return _mark(OperationMeta("query", description, guests, confirm, timeout, agent, ui))


def _mark[F: OperationFn](meta: OperationMeta) -> Callable[[F], F]:
    def mark(fn: F) -> F:
        setattr(fn, _META_ATTR, meta)
        return fn

    return mark


def operation_meta(fn: object) -> OperationMeta | None:
    """The metadata `@action` or `@query` put on `fn`, if any."""
    meta = getattr(fn, _META_ATTR, None)
    return meta if isinstance(meta, OperationMeta) else None


@dataclass(frozen=True, slots=True)
class OperationSpec:
    """One operation as the hub sees it: its id, metadata and argument model."""

    id: str
    meta: OperationMeta
    method: str
    params: tuple[str, ...]
    args: type[BaseModel] = field(repr=False)
    entity_param: str | None = None
    entity_type: type[EntityType] | None = None
    # A later `Ref` parameter's name -> its type: another entity the call names, not its target.
    refs: Mapping[str, type[EntityType]] = field(
        default_factory=dict[str, type[EntityType]], hash=False
    )
    # Parameter name -> the entity option key its allowed values come from.
    options: Mapping[str, str] = field(default_factory=dict[str, str], hash=False)
    # Parameter name -> the entity range key that bounds its value.
    ranges: Mapping[str, str] = field(default_factory=dict[str, str], hash=False)

    def json_schema(
        self,
        entities: Sequence[Entity],
        *,
        connections: Sequence[str] = (),
        generator: type[GenerateJsonSchema] = GenerateJsonSchema,
    ) -> dict[str, JsonValue]:
        """The args schema, with enums from `entities` (those this operation may target).
        Without an entity target, more than one of `connections` (the running ones that
        serve it) adds the implicit `connection` argument, required (§4.3). `generator`
        writes the args model's schema."""
        schema: dict[str, JsonValue] = copy.deepcopy(
            self.args.model_json_schema(schema_generator=generator)
        )
        properties = schema.get("properties")
        assert isinstance(properties, dict)
        if self.entity_param:
            _set_enum(properties[self.entity_param], [e.id for e in entities])
        elif len(connections) > 1:
            properties[CONNECTION_ARG] = {
                "description": "The connection to run it on",
                "enum": list[JsonValue](connections),
                "type": "string",
            }
            required = schema.get("required")
            schema["required"] = [*(required if isinstance(required, list) else []), CONNECTION_ARG]
        for param, key in self.options.items():
            values = sorted({value for e in entities for value in e.options.get(key, ())})
            _set_enum(properties[param], values)
        for param, key in self.ranges.items():
            bounds = [e.ranges[key] for e in entities if key in e.ranges]
            if bounds:
                low, high = min(b[0] for b in bounds), max(b[1] for b in bounds)
                _set_bounds(properties[param], low, high)
        return schema


def _set_enum(prop: JsonValue, values: list[str]) -> None:
    """Add an enum to a string property, also when it is optional (`anyOf`)."""
    if not isinstance(prop, dict):
        return
    variants = prop.get("anyOf", [prop])
    for variant in variants if isinstance(variants, list) else []:
        if isinstance(variant, dict) and variant.get("type") == "string":
            variant["enum"] = list[JsonValue](values)


def _set_bounds(prop: JsonValue, low: int, high: int) -> None:
    """Add bounds to an integer property, also when it is optional (`anyOf`)."""
    if not isinstance(prop, dict):
        return
    variants = prop.get("anyOf", [prop])
    for variant in variants if isinstance(variants, list) else []:
        if isinstance(variant, dict) and variant.get("type") == "integer":
            variant["minimum"], variant["maximum"] = low, high


def _inner(hint: object) -> list[object]:
    """Every type and `Annotated` metadata nested inside `hint`, `hint` excluded."""
    found: list[object] = [*getattr(hint, "__metadata__", ())]
    for arg in get_args(hint):
        found += [arg, *_inner(arg)]
    return found


def _ref_type(op_id: str, hint: object) -> type[EntityType] | None:
    """The `T` of a `Ref[T]` parameter. A `Ref` must be the whole annotation."""
    if get_origin(hint) is not Ref:
        if any(get_origin(inner) is Ref or inner is Ref for inner in _inner(hint)):
            raise PluginContractError(f"{op_id}: a Ref must be a parameter's whole type")
        return None
    (target,) = get_args(hint)
    if not (isinstance(target, type) and issubclass(target, EntityType)):
        raise PluginContractError(f"{op_id}: Ref[{target}] must name an entity type")
    return target


def _metadata_key(
    op_id: str, hint: object, kind: type[Option] | type[Range], base: type
) -> str | None:
    """The key of `Annotated[base, kind(key)]`, also as `... | None`."""
    members = get_args(hint) if get_origin(hint) in (Union, UnionType) else (hint,)
    for member in members:
        found = next((m for m in getattr(member, "__metadata__", ()) if isinstance(m, kind)), None)
        if found is not None and get_args(member)[0] is base:
            return found.key
    if any(isinstance(inner, kind) for inner in _inner(hint)):
        name = kind.__name__
        raise PluginContractError(
            f"{op_id}: write a {name} as Annotated[{base.__name__}, {name}(key)], or that | None"
        )
    return None


def read_operation(op_id: str, fn: OperationFn, meta: OperationMeta) -> OperationSpec:
    """Read `fn`'s signature into an `OperationSpec`. A `Ref[T]` parameter is sent as an
    entity id; the first is the target."""
    try:
        hints = typing.get_type_hints(fn, include_extras=True)
    except Exception as err:
        raise PluginContractError(f"{op_id}: cannot resolve type hints: {err}") from err

    fields: dict[str, tuple[object, object]] = {}
    params: list[str] = []
    entity_param: str | None = None
    entity_type: type[EntityType] | None = None
    refs: dict[str, type[EntityType]] = {}
    options: dict[str, str] = {}
    ranges: dict[str, str] = {}
    for param in inspect.signature(fn).parameters.values():
        if param.name == "self":
            continue
        if param.kind not in (param.POSITIONAL_OR_KEYWORD, param.KEYWORD_ONLY):
            raise PluginContractError(f"{op_id}: *args and **kwargs are not allowed")
        if param.name not in hints:
            raise PluginContractError(f"{op_id}: parameter {param.name!r} needs a type")
        hint = hints[param.name]
        default = ... if param.default is param.empty else param.default
        params.append(param.name)
        if (target := _ref_type(op_id, hint)) is not None:
            if entity_param:
                refs[param.name] = target
            else:
                entity_param, entity_type = param.name, target
            fields[param.name] = (str, Field(default, description="Entity id"))
            continue
        if (key := _metadata_key(op_id, hint, Option, str)) is not None:
            options[param.name] = key
        if (key := _metadata_key(op_id, hint, Range, int)) is not None:
            ranges[param.name] = key
        fields[param.name] = (hint, default)

    if options and not entity_param:
        raise PluginContractError(f"{op_id}: an Option parameter needs a Ref parameter")
    if ranges and not entity_param:
        raise PluginContractError(f"{op_id}: a Range parameter needs a Ref parameter")
    if not entity_param and CONNECTION_ARG in params:
        raise PluginContractError(
            f"{op_id}: {CONNECTION_ARG!r} is the implicit argument of an operation without a Ref"
        )
    try:
        args = cast(
            type[BaseModel],
            create_model(  # pyright: ignore[reportCallIssue]
                op_id.replace(".", "_") + "_args",
                __config__=ConfigDict(extra="forbid"),
                **fields,  # pyright: ignore[reportArgumentType]
            ),
        )
    except (PydanticUserError, TypeError) as err:
        raise PluginContractError(f"{op_id}: unsupported parameter type: {err}") from err
    return OperationSpec(
        id=op_id,
        meta=meta,
        method=fn.__name__,
        params=tuple(params),
        args=args,
        entity_param=entity_param,
        entity_type=entity_type,
        refs=refs,
        options=options,
        ranges=ranges,
    )
