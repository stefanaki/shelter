"""`config.toml [automation]`: where the home is, and how long runs are kept."""

from typing import Self

from pydantic import Field, model_validator
from shelter_core import Settings

from shelter.automation.sun import Location


class AutomationSettings(Settings):
    # Where the home is, for sunrise and sunset.
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    keep_days: int = Field(default=30, ge=1)

    @model_validator(mode="after")
    def _both_or_neither(self) -> Self:
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("give both latitude and longitude, or neither")
        return self

    @property
    def located(self) -> bool:
        return self.location is not None

    @property
    def location(self) -> Location | None:
        if self.latitude is None or self.longitude is None:
            return None
        return Location(self.latitude, self.longitude)
