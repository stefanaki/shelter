"""Which operations a step may use."""

from shelter_core import OperationSpec


def refusal(spec: OperationSpec) -> str | None:
    """Why `spec` cannot be a step, or None. The kernel's own operations are not in the
    catalog, so saving finds no such operation for one."""
    if spec.meta.confirm:
        return "it asks a person first, so it cannot run alone"
    if spec.meta.setup:
        return "it is a connection's setup action, which a person runs by hand"
    return None
