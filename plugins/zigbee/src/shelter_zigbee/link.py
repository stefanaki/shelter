import asyncio
import dataclasses
import json
import logging
from collections.abc import Callable, Mapping

from pydantic import JsonValue
from shelter_core import ConnectionUnavailable, describe_error

from shelter_zigbee.bridge import BASE_TOPIC, Bridge
from shelter_zigbee.mqtt import Broker, Message, Session

RESPONSE = "bridge/response/"
RETRY_FIRST = 1.0
RETRY_MAX = 30.0

# Takes the message with its topic under the base topic.
type Handler = Callable[[Message], None]


class Link:
    def __init__(
        self,
        broker: Broker,
        *,
        client_id: str,
        username: str,
        password: str,
        handler: Handler,
        log: logging.Logger,
    ) -> None:
        self._broker = broker
        self._client_id = client_id
        self._username = username
        self._password = password
        self._handler = handler
        self._log = log
        self._session: Session | None = None
        self.bridge = Bridge(self.publish)
        # Why there is no session; None while one is open.
        self.problem: str | None = "connecting to its MQTT broker"

    async def run(self) -> None:
        # The broker may still be starting: the first tries come quickly.
        delay = RETRY_FIRST
        while True:
            try:
                async with self._broker.session(
                    client_id=self._client_id,
                    username=self._username,
                    password=self._password,
                    topics=f"{BASE_TOPIC}/#",
                ) as session:
                    self._session = session
                    self.problem = None
                    delay = RETRY_FIRST
                    async for message in session.messages():
                        self._dispatch(message)
                    self.problem = "the MQTT broker ended the session"
            except ConnectionUnavailable as err:
                self.problem = describe_error(err)
                self._log.info("MQTT: %s; again in %g s", self.problem, delay)
            finally:
                self._session = None
            await asyncio.sleep(delay)
            delay = min(delay * 2, RETRY_MAX)

    async def publish(self, topic: str, payload: bytes) -> None:
        if self._session is None:
            raise ConnectionUnavailable(f"not connected to its MQTT broker: {self.problem}")
        await self._session.publish(topic, payload)

    async def set(self, friendly_name: str, values: Mapping[str, JsonValue]) -> None:
        await self.publish(f"{BASE_TOPIC}/{friendly_name}/set", json.dumps(values).encode())

    def _dispatch(self, message: Message) -> None:
        topic = message.topic.removeprefix(f"{BASE_TOPIC}/")
        if topic.startswith(RESPONSE):
            self.bridge.answer(message.payload)
        else:
            self._handler(dataclasses.replace(message, topic=topic))
