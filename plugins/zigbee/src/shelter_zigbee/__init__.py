from shelter_core import Plugin

from shelter_zigbee.connection import Zigbee
from shelter_zigbee.entities.climate import Climate
from shelter_zigbee.entities.cover import Cover
from shelter_zigbee.entities.device import Device
from shelter_zigbee.entities.fan import Fan
from shelter_zigbee.entities.group import Group
from shelter_zigbee.entities.light import Light
from shelter_zigbee.entities.lock import Lock
from shelter_zigbee.entities.remote import Remote
from shelter_zigbee.entities.sensor import Sensor
from shelter_zigbee.entities.siren import Siren
from shelter_zigbee.entities.switch import Switch
from shelter_zigbee.entities.valve import Valve
from shelter_zigbee.settings import SUGGEST

PLUGIN = Plugin(
    "zigbee",
    "Zigbee",
    Zigbee,
    types=[Device, Light, Switch, Cover, Lock, Climate, Fan, Valve, Siren, Sensor, Remote, Group],
    guidance=(
        "Zigbee devices each have a zigbee.device entity with the device's settings and the "
        "values its other entities do not show; zigbee.device.set_value sets one by its "
        "property, within the range or choices the device has (a lock's PIN codes too). "
        "Its typed entities are zigbee.light, zigbee.switch, zigbee.cover, zigbee.lock, "
        "zigbee.climate, zigbee.fan, zigbee.valve and zigbee.siren. A zigbee.sensor has the "
        "device's measurements and detections. The history query of zigbee.sensor, "
        "zigbee.switch and zigbee.climate gives a field's stored readings over a time range. "
        "A zigbee.remote's button presses are events. A zigbee.group changes its lights or "
        "switches at once. zigbee.open_network lets new devices join for a while. "
        "zigbee.restart restarts Zigbee2MQTT alone, to apply a change that waits for it."
    ),
    suggest=SUGGEST,
)
