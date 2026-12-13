import base64
import binascii
from collections.abc import Callable
from typing import Annotated, ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue, ValidationError
from shelter_core import OperationFailed, Timestamp, Value

# The clusters a binding can carry: those Zigbee2MQTT tries when it is given none.
type Cluster = Literal[
    "genScenes",
    "genOnOff",
    "genLevelCtrl",
    "lightingColorCtrl",
    "closuresWindowCovering",
    "hvacThermostat",
    "msIlluminanceMeasurement",
    "msTemperatureMeasurement",
    "msRelativeHumidity",
    "msSoilMoisture",
    "msCO2",
]
# Any cluster by Zigbee2MQTT's name or number, which an unbind takes: a device may be bound
# through one Zigbee2MQTT does not try (its battery's, a maker's own).
type ClusterName = Annotated[str, Field(pattern=r"^[A-Za-z0-9]+$")]
type Relationship = Literal["parent", "child", "sibling", "other"]

# The neighbour table's codes; Zigbee2MQTT leaves out 4 and above, which are past links.
RELATIONSHIPS: dict[int, Relationship] = {0: "parent", 1: "child", 2: "sibling", 3: "other"}


class Bound(Value):
    clusters: list[str] = Field(description="The clusters bound or unbound")
    failed: list[str] = Field(description="The clusters the device refused")


class MapNode(Value):
    ieee_address: str
    entity: str | None = Field(description="Its zigbee.device entity; None for the coordinator")
    name: str
    type: str = Field(description="Coordinator, Router or EndDevice")
    network_address: int
    model: str | None = None
    vendor: str | None = None
    last_seen: Timestamp | None = None
    failed: list[str] = Field(description="The scans the node did not answer: lqi, routingTable")


class MapLink(Value):
    """`source` is a neighbour that `target` lists, with the quality `target` hears it at."""

    source: str = Field(description="An IEEE address")
    target: str = Field(description="An IEEE address")
    link_quality: int = Field(description="0-255")
    depth: int = Field(description="Hops from the coordinator")
    relationship: Relationship = Field(description="What the source is to the target")


class NetworkMap(Value):
    nodes: list[MapNode]
    links: list[MapLink]
    scanned_at: Timestamp = Field(description="When Zigbee2MQTT answered the scan")


class _Raw(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")


class _RawDefinition(_Raw):
    model: str | None = None
    vendor: str | None = None


class _RawNode(_Raw):
    ieee_address: str = Field(alias="ieeeAddr")
    friendly_name: str = Field(alias="friendlyName")
    type: str
    network_address: int = Field(alias="networkAddress")
    failed: list[str] | None = None
    last_seen: float | None = Field(default=None, alias="lastSeen")
    definition: _RawDefinition | None = None


class _RawEnd(_Raw):
    ieee_address: str = Field(alias="ieeeAddr")


class _RawLink(_Raw):
    source: _RawEnd
    target: _RawEnd
    lqi: int
    depth: int
    relationship: int


class _RawMap(_Raw):
    nodes: list[_RawNode]
    links: list[_RawLink]


class _RawAnswer(_Raw):
    value: _RawMap


def read_network_map(
    data: JsonValue, entity_of: Callable[[str], str | None], scanned_at: float
) -> NetworkMap:
    """`data`: the answer to `networkmap` of type `raw`. `entity_of` gives a device's
    zigbee.device entity by its IEEE address, if the connection knows it."""
    try:
        raw = _RawAnswer.model_validate(data).value
    except ValidationError as err:
        raise OperationFailed(f"Zigbee2MQTT's network map does not read: {err}") from None
    nodes = [
        MapNode(
            ieee_address=node.ieee_address,
            entity=entity_of(node.ieee_address),
            name=node.friendly_name,
            type=node.type,
            network_address=node.network_address,
            model=node.definition.model if node.definition else None,
            vendor=node.definition.vendor if node.definition else None,
            # Milliseconds since the epoch; a time ahead of the scan's is the scan's.
            last_seen=min(node.last_seen / 1000, scanned_at)
            if node.last_seen is not None
            else None,
            failed=node.failed or [],
        )
        for node in raw.nodes
    ]
    links = [
        MapLink(
            source=link.source.ieee_address,
            target=link.target.ieee_address,
            link_quality=link.lqi,
            depth=link.depth,
            relationship=RELATIONSHIPS[link.relationship],
        )
        for link in raw.links
        if link.relationship in RELATIONSHIPS
    ]
    return NetworkMap(nodes=nodes, links=links, scanned_at=scanned_at)


class _RawBound(_Raw):
    clusters: list[str]
    failed: list[str]


def read_bound(data: JsonValue) -> Bound:
    """`data`: the answer to `device/bind` or `device/unbind`."""
    try:
        raw = _RawBound.model_validate(data)
    except ValidationError as err:
        raise OperationFailed(f"Zigbee2MQTT's answer to a binding does not read: {err}") from None
    return Bound(clusters=raw.clusters, failed=raw.failed)


class _Backup(BaseModel):
    zip: str


def read_backup(data: JsonValue) -> bytes:
    """`data`: the answer to `backup`, a zip of Zigbee2MQTT's data folder in base64."""
    try:
        return base64.b64decode(_Backup.model_validate(data).zip, validate=True)
    except (ValidationError, binascii.Error) as err:
        raise OperationFailed(f"Zigbee2MQTT's backup does not read: {err}") from None
