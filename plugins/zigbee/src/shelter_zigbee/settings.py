import asyncio
from pathlib import Path
from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Secret, Settings
from shelter_core.forms import (
    ADVANCED,
    Labels,
    Managed,
    Suggest,
    Suggestion,
    SuggestRequest,
    SuggestSource,
    Unit,
)

type Adapter = Literal["auto", "ember", "zstack", "deconz", "zigate", "zboss", "zoh"]

ADAPTERS = Labels(
    {
        "auto": "Detect it",
        "ember": "Silicon Labs EmberZNet (Sonoff ZBDongle-E, SkyConnect)",
        "zstack": "Texas Instruments Z-Stack (Sonoff ZBDongle-P)",
        "deconz": "deCONZ (ConBee, RaspBee)",
        "zigate": "ZiGate",
        "zboss": "Nordic ZBOSS",
        "zoh": "Zigbee on Host",
    }
)


class ZigbeeSettings(Settings):
    adapter_port: Annotated[str, Suggest("ports")] = Field(
        min_length=1,
        title="Coordinator",
        description="Its serial port (/dev/serial/by-id/…), or tcp://host:port for one on the "
        "network",
        examples=["/dev/serial/by-id/usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2-if00"],
    )
    adapter: Annotated[Adapter, ADAPTERS] = Field(default="auto", title="Coordinator type")
    channel: int = Field(
        default=11,
        ge=11,
        le=26,
        title="Zigbee channel",
        description="Set before the first start: the network keeps it, and a change later "
        "means pairing every device again",
    )
    zigbee2mqtt: str = Field(
        default="zigbee2mqtt",
        title="Zigbee2MQTT program",
        description="A path, a name found on the hub's PATH, or the folder Zigbee2MQTT is "
        "installed in",
    )
    mosquitto: str = Field(
        default="mosquitto",
        title="Mosquitto program",
        description="A path, or a name found on the hub's PATH",
    )
    history_days: Annotated[int, Unit("days")] = Field(
        default=30, ge=1, le=3650, title="History", description="How long readings are kept"
    )
    mqtt_port: Annotated[int, ADVANCED] = Field(
        default=1884,
        ge=1,
        le=65535,
        title="MQTT port",
        description="The connection's own broker, on localhost only",
    )
    mqtt_password: Annotated[Secret[str] | None, Managed()] = Field(
        default=None, title="MQTT password", description="Made at the first start"
    )


# Stable names, unlike /dev/ttyUSB0, which may change at the next boot.
BY_ID = Path("/dev/serial/by-id")


def serial_ports(directory: Path) -> list[Suggestion]:
    if not directory.is_dir():
        return []
    return [Suggestion(str(path), path.name) for path in sorted(directory.iterdir())]


async def ports(request: SuggestRequest) -> list[Suggestion]:
    return await asyncio.to_thread(serial_ports, BY_ID)


SUGGEST: dict[str, SuggestSource] = {"ports": ports}
