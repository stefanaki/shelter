"""Which operations a step may use: the rule saving checks, and the list the editor offers."""

from pydantic import BaseModel, ConfigDict, Field, JsonValue
from shelter_core import Catalog, OperationSpec

from shelter.forms import CHOICE_KEY, FormJsonSchema, FormSpec, compile_form
from shelter.operations import KERNEL_NAMESPACES


class StepOperation(BaseModel):
    """An action a step may use, with the form for its arguments."""

    model_config = ConfigDict(frozen=True)

    id: str
    description: str
    args: dict[str, JsonValue] = Field(description="JSON Schema of its arguments")
    form: FormSpec = Field(description="The form of its arguments")


def refusal(spec: OperationSpec) -> str | None:
    """Why `spec` cannot be a step, or None. Saving checks it too, so it also names the
    kernel's operations, which `catalog.operations()` leaves out."""
    if spec.id.partition(".")[0] in KERNEL_NAMESPACES:
        return "the hub's own operations cannot be steps"
    if spec.meta.confirm:
        return "it asks a person first, so it cannot run alone"
    return None


def step_operations(catalog: Catalog) -> list[StepOperation]:
    """The actions shown in forms that a step may use, by id."""
    return [
        StepOperation(
            id=spec.id,
            description=spec.meta.description,
            args=catalog.schema(spec.id),
            form=_step_form(catalog, spec),
        )
        for spec in catalog.operations()
        if spec.meta.kind == "action" and spec.meta.ui and refusal(spec) is None
    ]


def _step_form(catalog: Catalog, spec: OperationSpec) -> FormSpec:
    """The form of `spec`'s arguments, with the catalog's entities and options as choices. The
    catalog offers `connection` only while two or more serve it: a choice already."""
    schema = catalog.schema(spec.id, generator=FormJsonSchema)
    properties = schema.get("properties")
    filled = {spec.entity_param, *spec.options}
    for name, field in properties.items() if isinstance(properties, dict) else ():
        if name in filled and isinstance(field, dict):
            field[CHOICE_KEY] = True
    return compile_form(schema, name=spec.id)
