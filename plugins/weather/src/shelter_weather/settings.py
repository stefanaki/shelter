from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Settings
from shelter_core.forms import ADVANCED, Labels, Unit


class WeatherSettings(Settings):
    name: str = Field("Home", description="Shown as the location name")
    latitude: Annotated[float, Unit("°")] = Field(ge=-90, le=90, examples=[37.98])
    longitude: Annotated[float, Unit("°")] = Field(ge=-180, le=180, examples=[23.73])
    timezone: str = Field(
        "auto",
        title="Time zone",
        description="An IANA name, or auto for the place's own",
        examples=["Europe/Athens"],
    )
    temperature_unit: Annotated[
        Literal["celsius", "fahrenheit"], Labels({"celsius": "°C", "fahrenheit": "°F"})
    ] = "celsius"
    poll_minutes: Annotated[int, Unit("min"), ADVANCED] = Field(
        10, ge=1, le=120, title="Poll interval"
    )
    alert_hours: Annotated[int, Unit("h")] = Field(
        6, ge=1, le=24, title="Alerts ahead", description="How far ahead the alert fields look"
    )
