from collections.abc import Callable, Mapping

from pydantic import Field, JsonValue
from shelter_core import Call, Event, State, Timestamp, Value, action

from shelter_zigbee.entities.part import Part, integer, is_on, switched, text
from shelter_zigbee.exposes import Description
from shelter_zigbee.link import Link
from shelter_zigbee.mapping import EntitySpec

ACTION = "action"
SOURCE = "action_source_name"
USER = "action_user"
# Enough to see who came and went today, few enough for each state message.
RECENT = 10


class LockChanged(Event):
    action: str = Field(description="Zigbee2MQTT's name, such as lock, unlock or key_unlock")
    source: str | None = Field(description="keypad, rfid, manual or rf, when the lock says")
    user: int | None = Field(description="The user whose code or card it was, when it says")


class LockAction(Value):
    action: str
    source: str | None
    user: int | None
    at: Timestamp


class LockState(State):
    locked: bool | None = Field(default=None, description="None until the lock says")
    lock_state: str | None = Field(default=None, description="locked, unlocked or not_fully_locked")
    door_state: str | None = Field(
        default=None, description="open, closed or an error, when the lock sees the door"
    )
    recent: list[LockAction] = Field(
        description=f"Its last {RECENT} actions since the connection started, newest first"
    )


class Lock(Part[LockState], events=[LockChanged]):
    def __init__(
        self,
        spec: EntitySpec,
        description: Description,
        link: Link,
        clock: Callable[[], float],
    ) -> None:
        super().__init__(spec, description, link)
        self._clock = clock
        self._recent: list[LockAction] = []

    def read(self, values: Mapping[str, JsonValue]) -> LockState:
        return LockState(
            locked=is_on(self.spec.expose("state"), self.value(values, "state")),
            lock_state=text(self.value(values, "lock_state")),
            door_state=text(self.value(values, "door_state")),
            recent=list(self._recent),
        )

    @action("Lock a door.", guests=True)
    async def lock(self) -> None:
        key, expose = self.needed("state")
        await self.send({key: switched(expose, True)})

    @action("Unlock a door.", confirm=True)
    async def unlock(self) -> None:
        key, expose = self.needed("state")
        await self.send({key: switched(expose, False)})

    def received(self, message: Mapping[str, JsonValue], *, retained: bool) -> None:
        # A retained message replays the last change.
        if retained:
            return
        found = text(self.value(message, ACTION))
        if not found:
            return
        source = text(self.value(message, SOURCE))
        user = integer(self.value(message, USER))
        self.emit(LockChanged(action=found, source=source, user=user))
        done = LockAction(action=found, source=source, user=user, at=self._clock())
        self._recent = [done, *self._recent][:RECENT]
        if self.status == "live":
            self.update(recent=list(self._recent))

    def capture(self) -> Call | None:
        # Unlocking asks for confirmation, so no automation step does it.
        if self.state.locked is not True:
            return None
        return Call(target=self.id, op="zigbee.lock.lock", args={})
