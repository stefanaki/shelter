from typing import Annotated, Literal

from pydantic import Field
from shelter_core import Value

from shelter_zigbee.exposes import Description, RawTarget


class EndpointTarget(Value):
    type: Literal["endpoint"] = "endpoint"
    ieee_address: str
    endpoint: int
    coordinator: bool = Field(description="The coordinator, which takes a device's reports")


class GroupTarget(Value):
    type: Literal["group"] = "group"
    group_id: int


type BindingTarget = Annotated[EndpointTarget | GroupTarget, Field(discriminator="type")]


class Binding(Value):
    cluster: str = Field(description="Zigbee2MQTT's name of the cluster, such as genOnOff")
    target: BindingTarget


class DeviceEndpoint(Value):
    endpoint: int
    name: str | None = Field(description="As Zigbee2MQTT names it, such as `left`")
    input_clusters: list[str] = Field(description="The clusters it serves")
    output_clusters: list[str] = Field(description="The clusters it sends commands of")
    bindings: list[Binding] = Field(description="Where it sends them, by cluster")


def device_endpoints(description: Description, coordinator: str | None) -> list[DeviceEndpoint]:
    """`coordinator`: the coordinator's IEEE address, once `bridge/devices` has named it."""
    found: list[DeviceEndpoint] = []
    for number, endpoint in description.endpoints.items():
        bindings: list[Binding] = []
        for binding in endpoint.bindings:
            target = _target(binding.target, coordinator)
            if target is not None:
                bindings.append(Binding(cluster=binding.cluster, target=target))
        found.append(
            DeviceEndpoint(
                endpoint=int(number),
                name=endpoint.name,
                input_clusters=list(endpoint.clusters.input),
                output_clusters=list(endpoint.clusters.output),
                bindings=bindings,
            )
        )
    return sorted(found, key=lambda e: e.endpoint)


def _target(target: RawTarget, coordinator: str | None) -> BindingTarget | None:
    if target.type == "group" and target.id is not None:
        return GroupTarget(group_id=target.id)
    if (
        target.type == "endpoint"
        and target.ieee_address is not None
        and target.endpoint is not None
    ):
        return EndpointTarget(
            ieee_address=target.ieee_address,
            endpoint=target.endpoint,
            coordinator=target.ieee_address == coordinator,
        )
    return None
