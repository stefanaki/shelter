"""The `automation` entity type (§6.1): one per saved automation. One without triggers is a
scene (D14): it runs only when asked, guests included."""

from typing import Literal

from pydantic import Field

from shelter_core.entities import EntityType
from shelter_core.values import Timestamp

type Outcome = Literal["ok", "partial", "failed"]


class Automation(EntityType, contract=True):
    """An automation's state. The automations plugin keeps it."""

    enabled: bool = Field(default=True, description="Off: its triggers do not fire")
    triggers: int = Field(default=0, ge=0, description="How many triggers; 0 is a scene")
    steps: int = Field(default=0, ge=0, description="How many steps")
    summary: str = Field(default="", description="When and what, in English")
    running: bool = Field(default=False, description="A run is in progress")
    next_run: Timestamp | None = Field(
        default=None, description="When a time or sun trigger next fires"
    )
    last_run: Timestamp | None = Field(default=None, description="When it last ran")
    last_outcome: Outcome | None = Field(
        default=None, description="ok, partial (some steps failed) or failed (all did)"
    )
    last_error: str | None = Field(default=None, description="The first failed step's error")

    @property
    def scene(self) -> bool:
        return self.triggers == 0
