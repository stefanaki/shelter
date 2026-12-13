from pydantic import BaseModel, ConfigDict, Field
from shelter_core import TARGETS_KEY, Catalog, FormSpec, OperationSpec


class StepOperation(BaseModel):
    """An action a step may use: what it may target now, and the form of its arguments."""

    model_config = ConfigDict(frozen=True)

    id: str
    description: str
    targets: list[str] = Field(description="The entities or connections it may target now")
    names: dict[str, str] = Field(
        default_factory=dict,
        description="Each connection among the targets by id, named as its settings name it",
    )
    form: FormSpec = Field(description="The form of its arguments")


def refusal(spec: OperationSpec) -> str | None:
    """Why `spec` cannot be a step, or None. The hub's own operations are not in the
    catalog, so saving finds no such operation for one."""
    if spec.meta.kind != "action":
        return "only actions can be automation steps"
    if spec.meta.confirm:
        return "it asks a person first, so it cannot run alone"
    if spec.meta.setup:
        return "it is a connection's setup action, which a person runs by hand"
    if not spec.meta.ui:
        return "it is not offered in forms, so no step may call it"
    return None


def step_operations(catalog: Catalog) -> list[StepOperation]:
    """The actions shown in forms that a step may use, by id. An entity target is named by
    the UI, which has every entity; a connection is named here, as the hub names it."""
    connections = {
        connection: name
        for plugin in catalog.plugins()
        for connection, name in plugin.names.items()
    }
    operations: list[StepOperation] = []
    for spec in catalog.operations():
        if spec.meta.kind != "action" or refusal(spec) is not None:
            continue
        targets = _targets(catalog, spec.id)
        operations.append(
            StepOperation(
                id=spec.id,
                description=spec.meta.description,
                targets=targets,
                names={t: connections[t] for t in targets if t in connections},
                form=catalog.form(spec.id),
            )
        )
    return operations


def _targets(catalog: Catalog, op: str) -> list[str]:
    targets = catalog.schema(op).get(TARGETS_KEY)
    return [t for t in targets if isinstance(t, str)] if isinstance(targets, list) else []
