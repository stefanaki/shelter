from collections.abc import Callable, Mapping, Sequence
from statistics import mean
from typing import Annotated, Literal

from pydantic import Field, JsonValue
from shelter_core import (
    Call,
    Color,
    Entity,
    InvalidArguments,
    Percent,
    Range,
    State,
    Within,
    action,
)

from shelter_zigbee.devices import Devices
from shelter_zigbee.entities.light import MAX_KELVIN, MAX_TRANSITION, MIN_KELVIN, Light
from shelter_zigbee.entities.switch import Switch
from shelter_zigbee.exposes import Endpoint
from shelter_zigbee.groups import GroupDescription, group_local_id
from shelter_zigbee.link import Link
from shelter_zigbee.units import level_of, mireds_of

type MemberEntity = Light | Switch
type MembersOf = Callable[[GroupDescription], list[MemberEntity]]


class GroupState(State):
    group_id: int = Field(description="Its Zigbee group ID")
    kind: Literal["light", "switch"] | None = Field(
        description="light when every member is a light; None while it has no members"
    )
    on: bool | None = Field(default=None, description="Any member is on")
    brightness: Percent | None = Field(default=None, description="The mean of the lights on")
    color: Color | None = Field(
        default=None, description="When every light that shows one has the same"
    )
    color_temp: int | None = Field(
        default=None, description="Kelvin, when every light that shows one has the same"
    )
    color_temp_range: Range | None = Field(
        default=None, description="Kelvin, the range every light takes"
    )
    members: list[str] = Field(description="Entity ids of its lights and switches")


class Group(Entity[GroupState]):
    def __init__(self, description: GroupDescription, link: Link, members: MembersOf) -> None:
        super().__init__(
            group_local_id(description.id), name=description.friendly_name, guests=True
        )
        self.description = description
        self._link = link
        self._members = members

    def refresh(self) -> None:
        self.state = group_state(self.description.id, self._members(self.description))

    @action(
        "Change every light or switch of a group at once. Only the given fields change: "
        "on/off, and for a group of lights brightness (0-100), color (#rrggbb) and color "
        "temperature in kelvin. `transition`: seconds to fade.",
        guests=True,
    )
    async def set(
        self,
        on: bool | None = None,
        brightness: Percent | None = None,
        color: Color | None = None,
        color_temp: Annotated[
            int,
            Within("color_temp_range"),
            Field(ge=MIN_KELVIN, le=MAX_KELVIN, description="Color temperature in kelvin"),
        ]
        | None = None,
        transition: Annotated[float, Field(ge=0, le=MAX_TRANSITION, description="Seconds")]
        | None = None,
    ) -> None:
        lights_only = (brightness, color, color_temp, transition)
        if any(value is not None for value in lights_only) and self.state.kind != "light":
            raise InvalidArguments(f"{self.name} is not a group of lights: it only switches")
        payload: dict[str, JsonValue] = {}
        if on is not None:
            payload["state"] = "ON" if on else "OFF"
        if brightness is not None:
            payload["brightness"] = level_of(brightness)
        if color is not None:
            payload["color"] = {"hex": color}
        if color_temp is not None:
            if self.state.color_temp_range is None:
                raise InvalidArguments(f"{self.name} has no light that takes a colour temperature")
            payload["color_temp"] = mireds_of(color_temp)
        if not payload:
            raise InvalidArguments(f"Nothing to change on {self.name}")
        if transition is not None:
            payload["transition"] = transition
        await self._link.set(self.description.friendly_name, payload)

    @action("Turn a group on if it is off, or off if it is on.", guests=True)
    async def toggle(self) -> None:
        await self._link.set(self.description.friendly_name, {"state": "TOGGLE"})

    def capture(self) -> Call | None:
        state = self.state
        if state.on is None:
            return None
        args: dict[str, JsonValue] = {"on": state.on}
        if state.on and state.kind == "light":
            if state.brightness is not None:
                args["brightness"] = state.brightness
            if state.color is not None:
                args["color"] = state.color
            elif state.color_temp is not None:
                args["color_temp"] = state.color_temp
        return Call(target=self.id, op="zigbee.group.set", args=args)


def group_state(group_id: int, members: Sequence[MemberEntity]) -> GroupState:
    """An offline member counts as a member, but its last state does not."""
    lights = [m.state for m in members if isinstance(m, Light) and m.status == "live"]
    switches = [m.state for m in members if isinstance(m, Switch) and m.status == "live"]
    reported = [s.on for s in [*lights, *switches] if s.on is not None]
    kind: Literal["light", "switch"] | None = None
    if members:
        kind = "light" if all(isinstance(m, Light) for m in members) else "switch"
    levels = [s.brightness for s in lights if s.on and s.brightness is not None]
    return GroupState(
        group_id=group_id,
        kind=kind,
        on=any(reported) if reported else None,
        brightness=round(mean(levels)) if levels else None,
        color=_common([s.color for s in lights]),
        color_temp=_common([s.color_temp for s in lights]),
        color_temp_range=_overlap([s.color_temp_range for s in lights]),
        members=[m.id for m in members],
    )


def group_members(devices: Devices, group: GroupDescription) -> list[MemberEntity]:
    """The lights and switches of the group's members that the connection knows."""
    found: list[MemberEntity] = []
    for member in group.members:
        description = devices.description(member.ieee_address)
        if description is None:
            continue
        parts = [e for e in devices.entities(member.ieee_address) if isinstance(e, Light | Switch)]
        found.extend(_endpoint_members(parts, description.endpoints, member.endpoint))
    return found


def _endpoint_members(
    parts: Sequence[MemberEntity], endpoints: Mapping[str, Endpoint], endpoint: int | None
) -> list[MemberEntity]:
    """The lights and switches of one device that a group member is: the device's only one,
    or that of the member's endpoint."""
    if len(parts) <= 1:
        return list(parts)
    named = endpoints.get(str(endpoint))
    name = named.name if named is not None else None
    return [p for p in parts if name is not None and p.spec.endpoint == name]


def _common[T](values: list[T | None]) -> T | None:
    found = {value for value in values if value is not None}
    if len(found) != 1:
        return None
    return found.pop()


def _overlap(ranges: list[Range | None]) -> Range | None:
    known = [r for r in ranges if r is not None]
    if not known:
        return None
    low, high = max(r.min for r in known), min(r.max for r in known)
    return Range(min=low, max=high) if low <= high else None
