import asyncio
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from typing import Protocol

import aiomqtt
from shelter_core import ConnectionUnavailable

CONNECT_TIMEOUT = 10.0
PUBLISH_TIMEOUT = 10.0


@dataclass(frozen=True, slots=True)
class Message:
    topic: str
    payload: bytes
    # The broker's copy, sent as a session subscribes: the last message, of an unknown age.
    retained: bool = False


class Session(Protocol):
    """One open connection to the broker, subscribed to one topic filter."""

    async def publish(self, topic: str, payload: bytes, *, retain: bool = False) -> None: ...

    def messages(self) -> AsyncIterator[Message]:
        """Every message on the filter, also those this session publishes, until the
        session is lost: then `ConnectionUnavailable`."""
        ...


class Broker(Protocol):
    def session(
        self, *, client_id: str, username: str, password: str, topics: str
    ) -> AbstractAsyncContextManager[Session]:
        """Raises `ConnectionUnavailable` when the broker cannot be reached or refuses."""
        ...


class AiomqttBroker:
    def __init__(self, host: str, port: int) -> None:
        self._host = host
        self._port = port

    @asynccontextmanager
    async def session(
        self, *, client_id: str, username: str, password: str, topics: str
    ) -> AsyncGenerator[Session]:
        client = aiomqtt.Client(
            self._host,
            self._port,
            identifier=client_id,
            username=username,
            password=password,
            timeout=CONNECT_TIMEOUT,
        )
        try:
            async with client:
                await client.subscribe(topics)
                yield _AiomqttSession(client)
        except aiomqtt.MqttError as err:
            raise ConnectionUnavailable(f"MQTT broker at port {self._port}: {err}") from None


class _AiomqttSession:
    def __init__(self, client: aiomqtt.Client) -> None:
        self._client = client

    async def publish(self, topic: str, payload: bytes, *, retain: bool = False) -> None:
        try:
            async with asyncio.timeout(PUBLISH_TIMEOUT):
                await self._client.publish(topic, payload, retain=retain)
        except aiomqtt.MqttError as err:
            raise ConnectionUnavailable(f"MQTT broker: {err}") from None

    async def messages(self) -> AsyncIterator[Message]:
        async for message in self._client.messages:
            yield Message(message.topic.value, _bytes(message.payload), message.retain)


def _bytes(payload: str | bytes | bytearray | int | float | None) -> bytes:
    if isinstance(payload, bytes | bytearray):
        return bytes(payload)
    if payload is None:
        return b""
    return str(payload).encode()
