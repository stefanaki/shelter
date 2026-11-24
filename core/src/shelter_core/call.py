from typing import ClassVar

from pydantic import BaseModel, ConfigDict, Field, JsonValue


class Call(BaseModel):
    """An operation call that runs later: an automation's step, or what `capture` gives."""

    # The hub always sends `args`.
    model_config: ClassVar[ConfigDict] = ConfigDict(
        frozen=True, extra="forbid", json_schema_serialization_defaults_required=True
    )

    target: str = Field(description="An entity id or a connection id")
    op: str = Field(description="The operation id, such as tapo.light.set")
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
