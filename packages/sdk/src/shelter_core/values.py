"""Value types shared by states, events and operation parameters."""

from typing import Annotated, ClassVar, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

Percent = Annotated[int, Field(ge=0, le=100)]
Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$", description="Hex color, #rrggbb")]
# A named alias, so the TypeScript types name it and the agent's snapshot shows it as a time.
type Timestamp = Annotated[float, Field(description="Epoch seconds")]


class Value(BaseModel):
    """Base class of a model nested in a state, an event or a result."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="forbid")


class Range(Value):
    """Integer bounds that differ per device, such as a light's color temperatures."""

    min: int
    max: int

    @model_validator(mode="after")
    def _ordered(self) -> Self:
        if self.min > self.max:
            raise ValueError(f"min {self.min} is above max {self.max}")
        return self
