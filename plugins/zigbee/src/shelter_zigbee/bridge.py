import asyncio
import contextlib
import json
import secrets
from collections.abc import Awaitable, Callable, Mapping
from itertools import count
from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, JsonValue, TypeAdapter, ValidationError
from shelter_core import OperationFailed, OperationTimeout

BASE_TOPIC = "zigbee2mqtt"
REQUEST_TIMEOUT = 8.0

type Publish = Callable[[str, bytes], Awaitable[None]]


class Response(BaseModel):
    status: Literal["ok", "error"]
    data: JsonValue = None
    error: str | None = None
    transaction: str | None = None


class Bridge:
    def __init__(self, publish: Publish) -> None:
        self._publish = publish
        # A new prefix for each connection's run, so a late answer to an earlier run's
        # request matches nothing.
        self._prefix = secrets.token_hex(4)
        self._numbers = count(1)
        self._waiting: dict[str, asyncio.Future[Response]] = {}

    async def request(
        self,
        topic: str,
        payload: Mapping[str, JsonValue],
        *,
        timeout: float = REQUEST_TIMEOUT,  # noqa: ASYNC109
    ) -> JsonValue:
        """The response's `data`. A response with an error is `OperationFailed`."""
        transaction = f"{self._prefix}-{next(self._numbers)}"
        answered = asyncio.get_running_loop().create_future()
        self._waiting[transaction] = answered
        body = json.dumps({**payload, "transaction": transaction}).encode()
        try:
            async with asyncio.timeout(timeout):
                await self._publish(f"{BASE_TOPIC}/bridge/request/{topic}", body)
                response = await answered
        except TimeoutError:
            raise OperationTimeout(
                f"Zigbee2MQTT did not answer {topic} within {timeout:g} s"
            ) from None
        finally:
            del self._waiting[transaction]
        if response.status == "error":
            raise OperationFailed(response.error or f"Zigbee2MQTT refused {topic}")
        return response.data

    async def start(self, topic: str, payload: Mapping[str, JsonValue], *, within: float) -> None:
        """For a request that Zigbee2MQTT answers when its work ends, which may be an hour
        on: a refusal within `within` seconds is `OperationFailed`; no answer by then means
        the work runs."""
        with contextlib.suppress(OperationTimeout):
            await self.request(topic, payload, timeout=within)

    def answer(self, payload: bytes) -> None:
        """A message on `bridge/response/…`. One that answers no waiting request is dropped."""
        try:
            response = Response.model_validate_json(payload)
        except ValidationError:
            return
        waiting = self._waiting.get(response.transaction or "")
        if waiting is not None and not waiting.done():
            waiting.set_result(response)


_STATE = TypeAdapter(JsonValue)


def read_state(payload: bytes) -> str | None:
    """`{"state": "online"}`, or the bare `online` that Zigbee2MQTT once sent, on
    `bridge/state` and on a device's availability topic."""
    try:
        decoded = _STATE.validate_json(payload)
    except ValidationError:
        decoded = payload.decode(errors="replace")
    if isinstance(decoded, dict):
        decoded = decoded.get("state")
    return decoded if isinstance(decoded, str) else None


class _Logged(BaseModel):
    level: str
    message: str


def logged_error(payload: bytes) -> str | None:
    """The message of an error on `bridge/logging`."""
    try:
        logged = _Logged.model_validate_json(payload)
    except ValidationError:
        return None
    return logged.message if logged.level == "error" else None


class EventData(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    ieee_address: str
    friendly_name: str
    status: str | None = None
    supported: bool | None = None


class Event(BaseModel):
    """A `bridge/event` message (inventory 6.1)."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="ignore")

    type: Literal["device_joined", "device_announce", "device_interview", "device_leave"]
    data: EventData


def read_event(payload: bytes) -> Event | None:
    try:
        return Event.model_validate_json(payload)
    except ValidationError:
        return None
