"""Value types shared by entity types and operation parameters."""

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

Percent = Annotated[int, Field(ge=0, le=100)]
Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$", description="Hex color, #rrggbb")]
# A named alias, so the TypeScript types name it and the agent's snapshot shows it as a time.
type Timestamp = Annotated[float, Field(description="Epoch seconds")]


class Value(BaseModel):
    """Base class of a model nested in a state value or a result: frozen, no extra fields."""

    model_config = ConfigDict(frozen=True, extra="forbid")


def with_volume(parts: list[str], volume: int | None, muted: bool | None) -> list[str]:
    """`parts` with `volume 30 (muted)` added when the volume is known; for `describe()`."""
    if volume is None:
        return parts
    return [*parts, f"volume {volume}" + (" (muted)" if muted else "")]
