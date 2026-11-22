"""`FormJsonSchema`: the JSON Schema a form is compiled from."""

from collections.abc import Callable, Mapping
from typing import TYPE_CHECKING, Any, cast

from pydantic.json_schema import GenerateJsonSchema, JsonRef, JsonSchemaValue
from pydantic_core import core_schema

if TYPE_CHECKING:
    from pydantic._internal._core_utils import CoreSchemaOrField

_CLASSES = frozenset({"model", "dataclass", "typed-dict", "enum"})


class FormJsonSchema(GenerateJsonSchema):
    """Pydantic's JSON Schema, with the real defaults and only the titles a plugin wrote.

    A `default_factory` that takes no data runs, so the form shows its default. A field or
    a class gets no title from its name: the form makes its own label (§4.1).
    """

    def generate_inner(self, schema: "CoreSchemaOrField") -> JsonSchemaValue:
        json_schema = super().generate_inner(schema)
        # Pydantic adds an enum's title after `enum_schema`, so the class's own definition
        # loses its name here, once it is written.
        fields = cast(Mapping[str, object], schema)
        cls = fields.get("cls") if fields.get("type") in _CLASSES else None
        if isinstance(cls, type) and not _titled(cls):
            ref = json_schema.get("$ref")
            body = self.get_schema_from_definitions(JsonRef(ref)) if ref else json_schema
            if body is not None and body.get("title") == cls.__name__:
                del body["title"]
        return json_schema

    def get_default_value(self, schema: core_schema.WithDefaultSchema) -> Any:
        factory = schema.get("default_factory")
        if factory is not None and not schema.get("default_factory_takes_data"):
            return cast(Callable[[], object], factory)()
        return super().get_default_value(schema)

    def field_title_should_be_set(self, schema: object) -> bool:
        return False


def _titled(cls: type) -> bool:
    """True if the class's config gives it a title."""
    config: object = getattr(cls, "model_config", None) or getattr(cls, "__pydantic_config__", None)
    return isinstance(config, dict) and "title" in config
