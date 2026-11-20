"""Entities: things with a typed state value, capability flags and per-device options."""

import builtins
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import ClassVar, Generic, Never, TypeVar, cast

from pydantic import BaseModel, ConfigDict

from shelter_core.errors import PluginContractError
from shelter_core.steps import Step

_TYPE_NAME = re.compile(r"^[a-z][a-z0-9_]*$")
_WORD_START = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")


def _snake(name: str) -> str:
    return _WORD_START.sub("_", name).lower()


class EntityType(BaseModel):
    """A kind of entity. The model is the type: its fields are the entity's state value.

    Class keywords: `capabilities` (flags its entities may declare; inherited when not
    given), `contract` (a type in `shelter-core` that several plugins share; its id is
    bare; not inherited, so a subclass of a contract type is a plugin type) and `name`
    (default: the class name in snake case).
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    capabilities: ClassVar[frozenset[str]] = frozenset()
    contract: ClassVar[bool] = False
    _name: ClassVar[str] = ""

    def __init_subclass__(
        cls,
        *,
        name: str | None = None,
        capabilities: Iterable[str] | None = None,
        contract: bool = False,
    ) -> None:
        super().__init_subclass__()
        if clash := {"capabilities", "contract"} & set(cls.__annotations__):
            raise PluginContractError(
                f"{cls.__name__}: rename fields {sorted(clash)}; "
                "they clash with EntityType class settings"
            )
        type_name = name if name is not None else _snake(cls.__name__)
        if not _TYPE_NAME.match(type_name):
            raise PluginContractError(f"entity type name {type_name!r} must match {_TYPE_NAME}")
        cls._name = type_name
        cls.contract = contract
        if capabilities is not None:
            cls.capabilities = frozenset(capabilities)

    @classmethod
    def type_name(cls) -> str:
        return cls._name

    @classmethod
    def type_id(cls, plugin: str) -> str:
        """`<plugin>.<name>` for a plugin's own type (`tapo.light`), bare for a contract type."""
        return cls._name if cls.contract else f"{plugin}.{cls._name}"

    @classmethod
    def check_capabilities(cls, capabilities: Iterable[str]) -> frozenset[str]:
        given = frozenset(capabilities)
        if unknown := given - cls.capabilities:
            raise PluginContractError(f"{cls._name} has no capabilities {sorted(unknown)}")
        return given

    def describe(self) -> str:
        """One line for the agent's home snapshot. Default: the fields that are set."""
        set_fields = self.model_dump(mode="json", exclude_none=True)
        return ", ".join(f"{key}={value}" for key, value in set_fields.items())

    # `Ref[Never]` lets each type narrow the parameter to its own `Ref["Light"]`.
    def capture(self, entity: "Ref[Never]") -> Step | None:
        """A step that puts `entity` back in this state ("add as it is now"), if there is one."""
        return None


@dataclass(frozen=True, slots=True)
class Entity:
    """One registered entity. Its id is `<connection>.<local_id>`."""

    id: str
    connection: str
    plugin: str
    type: type[EntityType]
    name: str
    capabilities: frozenset[str] = frozenset()
    # Allowed values that differ per device, e.g. {"effects": ("Aurora", …)}; see `Option`.
    options: Mapping[str, tuple[str, ...]] = field(
        default_factory=dict[str, tuple[str, ...]], hash=False
    )
    guests: bool = False
    # Integer bounds that differ per device, e.g. {"color_temp": (2500, 6500)}; see `Range`.
    ranges: Mapping[str, tuple[int, int]] = field(
        default_factory=dict[str, tuple[int, int]], hash=False
    )

    @classmethod
    def create(
        cls,
        connection: str,
        plugin: str,
        local_id: str,
        type: builtins.type[EntityType],
        name: str,
        capabilities: Iterable[str] = (),
        options: Mapping[str, Iterable[str]] | None = None,
        guests: bool = False,
        ranges: Mapping[str, tuple[int, int]] | None = None,
    ) -> "Entity":
        """An entity of `connection`, checked against its type."""
        if any(isinstance(values, str) for values in (options or {}).values()):
            raise PluginContractError(f"{connection}: option values must be a list, not a str")
        for key, bounds in (ranges or {}).items():
            if not _is_range(bounds):
                raise PluginContractError(
                    f"{connection}: range {key!r} must be two integers, low first"
                )
        if not local_id or "." in local_id:
            raise PluginContractError(
                f"{connection}: local id {local_id!r} must be non-empty and have no dots"
            )
        return cls(
            id=f"{connection}.{local_id}",
            connection=connection,
            plugin=plugin,
            type=type,
            name=name,
            capabilities=type.check_capabilities(capabilities),
            options={key: tuple(values) for key, values in (options or {}).items()},
            guests=guests,
            ranges={key: (low, high) for key, (low, high) in (ranges or {}).items()},
        )

    @property
    def local_id(self) -> str:
        return self.id.removeprefix(f"{self.connection}.")

    @property
    def type_id(self) -> str:
        return self.type.type_id(self.plugin)

    def supports(self, capability: str) -> bool:
        return capability in self.capabilities


# Covariant: a `Ref[Light]` is also a reference to some entity type.
T = TypeVar("T", bound=EntityType, covariant=True)


@dataclass(frozen=True, slots=True)
class Ref(Generic[T]):  # noqa: UP046 (PEP 695 syntax cannot declare variance)
    """An operation's target entity. `T` is the entity type the operation accepts."""

    entity: Entity

    @property
    def id(self) -> str:
        return self.entity.id

    @property
    def local_id(self) -> str:
        return self.entity.local_id

    @property
    def connection(self) -> str:
        return self.entity.connection


@dataclass(frozen=True, slots=True)
class Option:
    """Parameter metadata: allowed values come from the target entity's `options[key]`.

    `effect: Annotated[str, Option("effects")]`
    """

    key: str


@dataclass(frozen=True, slots=True)
class Range:
    """Parameter metadata: the value lies within the target entity's `ranges[key]`.

    `kelvin: Annotated[int, Range("color_temp")]`
    """

    key: str


def _is_range(bounds: object) -> bool:
    """Two integers, low first. Plugins are untyped at runtime, so the hint is not trusted."""
    if not isinstance(bounds, tuple):
        return False
    pair = cast(tuple[object, ...], bounds)
    return (
        len(pair) == 2
        and all(isinstance(v, int) and not isinstance(v, bool) for v in pair)
        and cast(int, pair[0]) <= cast(int, pair[1])
    )
