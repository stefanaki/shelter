"""A step: one operation call with its arguments, as automations keep it."""

from pydantic import BaseModel, ConfigDict, Field, JsonValue


class Step(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    op: str = Field(description="Operation id, e.g. tapo.set_light")
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
