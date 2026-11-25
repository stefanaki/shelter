"""Which operations a step may use: the rule saving checks, and the list the editor offers."""

from pydantic import BaseModel, ConfigDict, Field
from shelter_core import TARGETS_KEY, Catalog, FormSpec, OperationSpec


class StepOperation(BaseModel):
    """An action a step may use: what it may target now, and the form of its arguments."""

    model_config = ConfigDict(frozen=True)

    id: str
    description: str
    targets: list[str] = Field(description="The entities or connections it may target now")
    form: FormSpec = Field(description="The form of its arguments")


def refusal(spec: OperationSpec) -> str | None:
    """Why `spec` cannot be a step, or None. The kernel's own operations are not in the
    catalog, so saving finds no such operation for one."""
    if spec.meta.confirm:
        return "it asks a person first, so it cannot run alone"
    if spec.meta.setup:
        return "it is a connection's setup action, which a person runs by hand"
    if not spec.meta.ui:
        return "it is not offered in forms, so no step may call it"
    return None


def step_operations(catalog: Catalog) -> list[StepOperation]:
    """The actions shown in forms that a step may use, by id."""
    return [
        StepOperation(
            id=spec.id,
            description=spec.meta.description,
            targets=_targets(catalog, spec.id),
            form=catalog.form(spec.id),
        )
        for spec in catalog.operations()
        if spec.meta.kind == "action" and refusal(spec) is None
    ]


def _targets(catalog: Catalog, op: str) -> list[str]:
    targets = catalog.schema(op).get(TARGETS_KEY)
    return [t for t in targets if isinstance(t, str)] if isinstance(targets, list) else []
