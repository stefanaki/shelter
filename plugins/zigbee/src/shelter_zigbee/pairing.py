import dataclasses
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from shelter_core import InvalidArguments, Timestamp, Value

from shelter_zigbee.bridge import Event, logged_error, read_event

KEPT_JOINS = 50

type Interview = Literal["waiting", "started", "successful", "failed"]


class Join(Value):
    ieee_address: str
    name: str = Field(description="Zigbee2MQTT's name of the device at its last event")
    entity: str | None = Field(
        description="Its zigbee.device entity; null before Zigbee2MQTT describes it and once "
        "it left"
    )
    joined_at: Timestamp
    interview: Interview = Field(
        description="waiting for Zigbee2MQTT to start it, started, successful or failed"
    )
    interview_started_at: Timestamp | None = None
    interview_ended_at: Timestamp | None = None
    supported: bool | None = Field(
        default=None,
        description="Zigbee2MQTT knows the device; null until its interview succeeds",
    )
    failure: str | None = Field(
        default=None,
        description="Why its interview failed: the first error Zigbee2MQTT logged about it",
    )
    left_at: Timestamp | None = None


class Pairing(Value):
    open: bool = Field(description="New devices may join")
    ends_at: Timestamp | None = Field(description="When the network closes; null while closed")
    router: str | None = Field(
        description="The zigbee.device entity of the one router new devices join through; "
        "null for all"
    )
    joins: list[Join] = Field(
        description="The devices that joined since the connection started, newest first"
    )


@dataclass(frozen=True, slots=True)
class _Joined:
    ieee_address: str
    name: str
    joined_at: float
    interview: Interview = "waiting"
    interview_started_at: float | None = None
    interview_ended_at: float | None = None
    supported: bool | None = None
    failure: str | None = None
    left_at: float | None = None


class _Info(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    permit_join: bool = False
    permit_join_end: float | None = None


class Joins:
    def __init__(self, now: Callable[[], float]) -> None:
        self._now = now
        self._open = False
        self._ends_at: float | None = None
        self._router: str | None = None
        # By IEEE address, oldest first.
        self._joins: dict[str, _Joined] = {}

    def pairing(self, entity_of: Callable[[str], str | None]) -> Pairing:
        """`entity_of` gives a device's entity id by its IEEE address, while it has one."""
        return Pairing(
            open=self._open,
            ends_at=self._ends_at,
            router=self._router,
            joins=[
                _join(joined, entity_of(joined.ieee_address) if joined.left_at is None else None)
                for joined in reversed(self._joins.values())
            ],
        )

    def asked(self, router: str | None) -> None:
        """The connection opened or closed the network, through `router` or every one."""
        self._router = router

    def informed(self, payload: bytes) -> None:
        """A `bridge/info` message, with the window as Zigbee2MQTT keeps it."""
        try:
            info = _Info.model_validate_json(payload)
        except ValidationError:
            return
        self._open = info.permit_join
        ends_ms = info.permit_join_end if info.permit_join else None
        self._ends_at = ends_ms / 1000 if ends_ms is not None else None
        if not self._open:
            self._router = None

    def event(self, payload: bytes) -> None:
        event = read_event(payload)
        if event is None:
            return
        data = event.data
        joined = self._joins.get(data.ieee_address)
        match event.type:
            case "device_joined" if joined is None or _ended(joined):
                self._add(_Joined(data.ieee_address, data.friendly_name, self._now()))
            case "device_interview" if joined is not None or self._open:
                joined = joined or _Joined(data.ieee_address, data.friendly_name, self._now())
                self._add(self._interviewed(joined, event))
            case "device_leave" if joined is not None:
                self._joins[data.ieee_address] = dataclasses.replace(joined, left_at=self._now())
            case _:
                pass

    def logged(self, payload: bytes) -> None:
        """A `bridge/logging` message: the first error about a device while its interview
        runs is why it fails, if it does."""
        error = logged_error(payload)
        if error is None:
            return
        for joined in self._joins.values():
            if joined.interview == "started" and joined.failure is None and _names(error, joined):
                self._joins[joined.ieee_address] = dataclasses.replace(joined, failure=error)

    def _interviewed(self, joined: _Joined, event: Event) -> _Joined:
        now = self._now()
        named = dataclasses.replace(joined, name=event.data.friendly_name)
        match event.data.status:
            case "successful":
                return dataclasses.replace(
                    named,
                    interview="successful",
                    interview_ended_at=now,
                    supported=event.data.supported,
                    failure=None,
                )
            case "failed":
                return dataclasses.replace(named, interview="failed", interview_ended_at=now)
            case _:
                return dataclasses.replace(
                    named,
                    interview="started",
                    interview_started_at=now,
                    interview_ended_at=None,
                    supported=None,
                    failure=None,
                )

    def _add(self, joined: _Joined) -> None:
        self._joins.pop(joined.ieee_address, None)
        self._joins[joined.ieee_address] = joined
        while len(self._joins) > KEPT_JOINS:
            del self._joins[next(iter(self._joins))]


def _ended(joined: _Joined) -> bool:
    """A device that joins again starts a new join once its last one ended."""
    return joined.left_at is not None or joined.interview in ("successful", "failed")


def _names(error: str, joined: _Joined) -> bool:
    return joined.ieee_address in error or f"'{joined.name}'" in error


def _join(joined: _Joined, entity: str | None) -> Join:
    return Join(
        ieee_address=joined.ieee_address,
        name=joined.name,
        entity=entity,
        joined_at=joined.joined_at,
        interview=joined.interview,
        interview_started_at=joined.interview_started_at,
        interview_ended_at=joined.interview_ended_at,
        supported=joined.supported,
        failure=joined.failure,
        left_at=joined.left_at,
    )


# Matches zigbee-herdsman's parseInstallCode formats (QR, pipe, Aqara, Hue, and 91/95-char printed).
_INSTALL_CODE_FORMATS = (
    re.compile(r"Z:(?P<ieee>[0-9A-Fa-f]{16})\$I:(?P<key>[0-9A-Za-z]+)"),
    re.compile(r"^\|?(?P<ieee>[0-9A-Fa-f]{16})\|(?P<key>[0-9A-Za-z]+)\|?$"),
    re.compile(r"^G\$M:.+\$A:(?P<ieee>[0-9A-Fa-f]{16})\$I:(?P<key>[0-9A-Za-z]+)$"),
    re.compile(r"^HUE:Z:(?P<key>[0-9A-Za-z]+) M:(?P<ieee>[0-9A-Fa-f]{16})"),
)
_PRINTED_KEYS = {95: 36, 91: 32}
_KEY_DIGITS = frozenset({12, 16, 20, 24, 28, 32, 36})
_HEX = re.compile(r"[0-9A-Fa-f]+")


def check_install_code(code: str) -> str:
    trimmed = code.strip()
    key = _install_key(trimmed)
    if key is None:
        raise InvalidArguments(
            "The install code is not a format Zigbee2MQTT reads: a QR code's text "
            "(Z:<address>$I:<key>), <address>|<key>, Aqara's (G$M:…$A:<address>$I:<key>), "
            "Hue's (HUE:Z:<key> M:<address>), or the 91 or 95 characters printed on the "
            "device"
        )
    if len(key) not in _KEY_DIGITS or _HEX.fullmatch(key) is None:
        raise InvalidArguments(
            "The install code's key is not a key of 6, 8, 12 or 16 bytes in hex, with its "
            "CRC or without it"
        )
    return trimmed


def _install_key(code: str) -> str | None:
    for form in _INSTALL_CODE_FORMATS:
        if (found := form.search(code)) is not None:
            return found["key"]
    key_length = _PRINTED_KEYS.get(len(code))
    if key_length is None:
        return None
    key_start = len(code) - key_length
    if _HEX.fullmatch(code[key_start - 19 : key_start - 3]) is None:
        return None
    return code[key_start:]
