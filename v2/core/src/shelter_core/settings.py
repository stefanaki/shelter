"""A connection's settings: a form in the UI, stored in the DB with its secrets (D8)."""

import types
from typing import Annotated, Any, Union, cast, get_args, get_origin

from pydantic import BaseModel, ConfigDict, Field, JsonValue, Secret, TypeAdapter

from shelter_core.errors import PluginContractError
from shelter_core.forms import Managed

__all__ = ["PublicSettings", "Secret", "Settings"]


class PublicSettings(BaseModel):
    """What a client may see: the values without secrets, and which secrets are set."""

    model_config = ConfigDict(frozen=True)

    values: dict[str, JsonValue]
    secrets_set: frozenset[str] = Field(default_factory=frozenset[str])


def _union_members(annotation: Any) -> tuple[Any, ...]:
    """The members of a union, or the annotation itself, without their `Annotated` metadata."""
    members = get_args(annotation) if get_origin(annotation) in (Union, types.UnionType) else ()
    return tuple(_bare(member) for member in members or (annotation,))


def _bare(annotation: Any) -> Any:
    return get_args(annotation)[0] if get_origin(annotation) is Annotated else annotation


def _marked_managed(annotation: Any, metadata: list[Any]) -> bool:
    """True if a field's own metadata, or that of one of its union members, has `Managed`."""
    members = get_args(annotation) if get_origin(annotation) in (Union, types.UnionType) else ()
    found = [*metadata, *(m for member in members for m in getattr(member, "__metadata__", ()))]
    return any(isinstance(m, Managed) for m in found)


def _holds_managed(annotation: Any, seen: frozenset[type] = frozenset()) -> bool:
    """True if `Managed` marks anything inside `annotation`, nested models included."""
    if isinstance(annotation, Managed):
        return True
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        if annotation in seen:
            return False
        inner = seen | {annotation}
        return any(
            any(isinstance(m, Managed) for m in f.metadata) or _holds_managed(f.annotation, inner)
            for f in annotation.model_fields.values()
        )
    return any(_holds_managed(arg, seen) for arg in get_args(annotation))


def _is_secret_type(annotation: Any) -> bool:
    target = get_origin(annotation) or annotation
    return isinstance(target, type) and issubclass(target, Secret)


def _is_secret(annotation: Any) -> bool:
    """True for `Secret[T]`, also as a member of a union (`Secret[str] | None`)."""
    return any(_is_secret_type(member) for member in _union_members(annotation))


def _holds_secret(annotation: Any, seen: frozenset[type] = frozenset()) -> bool:
    """True if a `Secret` appears anywhere inside `annotation`, nested models included."""
    if _is_secret_type(annotation):
        return True
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        if annotation in seen:
            return False
        inner = seen | {annotation}
        return any(_holds_secret(f.annotation, inner) for f in annotation.model_fields.values())
    return any(_holds_secret(arg, seen) for arg in get_args(annotation))


def _mark_secrets(schema: dict[str, JsonValue], model: type[BaseModel]) -> None:
    """Secret fields are write-only in the form: the client never gets them back."""
    properties = schema.get("properties")
    if not isinstance(properties, dict):
        return
    for name, field in model.model_fields.items():
        prop = properties.get(field.alias or name)
        if _is_secret(field.annotation) and isinstance(prop, dict):
            prop["writeOnly"] = True


class Settings(BaseModel):
    """Base class for a plugin's settings. Mark secret fields with `Secret[T]`.

    Secrets are top-level fields only: `stored()` and `public()` handle them by field. So
    are `Managed` fields, which must be secrets with a default.
    """

    # Stale fields are an error, not dropped silently: the owner edits the connection.
    model_config = ConfigDict(extra="forbid", json_schema_extra=_mark_secrets)

    @classmethod
    def __pydantic_init_subclass__(cls, **kwargs: Any) -> None:
        super().__pydantic_init_subclass__(**kwargs)
        for name, field in cls.model_fields.items():
            members = _union_members(field.annotation)
            if any(not _is_secret_type(m) and _holds_secret(m) for m in members):
                raise PluginContractError(
                    f"{cls.__name__}.{name}: a Secret must be a top-level settings field"
                )
            if any(_holds_managed(m) for m in members):
                raise PluginContractError(
                    f"{cls.__name__}.{name}: a Managed field must be top-level"
                )
            managed = _marked_managed(field.annotation, field.metadata)
            if managed and not _is_secret(field.annotation):
                raise PluginContractError(
                    f"{cls.__name__}.{name}: a Managed field must be a Secret"
                )
            if managed and field.is_required():
                # Nobody types it: the form could not be saved before the flow sets it.
                raise PluginContractError(
                    f"{cls.__name__}.{name}: a Managed field must have a default"
                )

    @classmethod
    def secret_fields(cls) -> frozenset[str]:
        return frozenset(
            name for name, field in cls.model_fields.items() if _is_secret(field.annotation)
        )

    def stored(self) -> dict[str, JsonValue]:
        """JSON for the DB, secrets in clear. `model_validate` reads it back."""
        values = self.model_dump(mode="json", by_alias=True)
        for name in self.secret_fields():
            value: object = getattr(self, name)
            if isinstance(value, Secret):
                key = type(self).model_fields[name].alias or name
                values[key] = _reveal(cast("Secret[object]", value))
        return values

    def public(self) -> PublicSettings:
        secrets = self.secret_fields()
        fields = type(self).model_fields
        return PublicSettings(
            values=self.model_dump(mode="json", by_alias=True, exclude=set(secrets)),
            secrets_set=frozenset(
                fields[name].alias or name for name in secrets if getattr(self, name) is not None
            ),
        )


def _reveal(secret: Secret[object]) -> JsonValue:
    value = secret.get_secret_value()
    return TypeAdapter(type(value)).dump_python(value, mode="json")
