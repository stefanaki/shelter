import asyncio
import base64
import io
import json
import time
import zipfile
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import get_args

from pydantic import BaseModel, JsonValue, TypeAdapter
from shelter_core import ConnectionUnavailable
from shelter_zigbee.bridge import BASE_TOPIC
from shelter_zigbee.mqtt import Broker, Message, Session
from shelter_zigbee.network import Cluster

FIXTURES = Path(__file__).parent / "fixtures"
NETWORK_MAP = Path(__file__).parent / "networkmap.json"
# Recorded by `fixtures/generate_info.cjs`.
BRIDGE_INFO = Path(__file__).parent / "bridge_info.json"
# What a backup holds, by file name.
BACKUP = {"database.db": b'{"id":1,"type":"Coordinator"}\n', "coordinator_backup.json": b"{}"}
# Answered when the update ends, an hour on: the double never does.
UPDATE = "device/ota_update/update"
RESTART = "restart"
BINDINGS = frozenset({"device/bind", "device/unbind"})
# Between the steps of a restart: going offline, reaching the broker, the bridge started.
RESTART_STEP = 0.05
# A device's settings that Zigbee2MQTT applies only once it restarts.
APPLIED_ON_RESTART = frozenset({"disabled", "throttle", "debounce"})
REQUEST = f"{BASE_TOPIC}/bridge/request/"
type Json = dict[str, JsonValue]

# The clusters Zigbee2MQTT tries when a binding names none.
CLUSTER_CANDIDATES: tuple[str, ...] = get_args(Cluster.__value__)
_ENDPOINTS = TypeAdapter(dict[str, Json])


class _Fixture(BaseModel):
    device: Json
    default_endpoint: int
    state: Json


class Refused(Exception):
    """Zigbee2MQTT answers the request with this error."""


_OBJECT = TypeAdapter(Json)


@dataclass(frozen=True, slots=True)
class Recorded:
    """A device of the fixtures: its entry in `bridge/devices`, the endpoint Zigbee2MQTT
    takes when a request names none, and a state it publishes."""

    name: str
    device: Json
    state: Json
    default_endpoint: int = 1

    @property
    def ieee_address(self) -> str:
        return str(self.device["ieee_address"])

    def endpoint(self, name: JsonValue) -> int:
        """The number of the endpoint `name` names, a number or a name as Zigbee2MQTT takes
        it; without one, Zigbee2MQTT's default."""
        if name is None:
            return self.default_endpoint
        if isinstance(name, int) or str(name).isdigit():
            return int(str(name))
        endpoints = _ENDPOINTS.validate_python(self.device["endpoints"])
        return int(next(number for number, e in endpoints.items() if e.get("name") == name))

    def clusters(self, endpoint: int) -> tuple[list[str], list[str]]:
        """The endpoint's input and output clusters."""
        found = self._endpoint(endpoint)
        clusters = found["clusters"]
        assert isinstance(clusters, dict)
        inputs, outputs = clusters["input"], clusters["output"]
        assert isinstance(inputs, list) and isinstance(outputs, list)
        return [str(c) for c in inputs], [str(c) for c in outputs]

    def bindings(self, endpoint: int) -> list[JsonValue]:
        bindings = self._endpoint(endpoint)["bindings"]
        assert isinstance(bindings, list)
        return bindings

    def _endpoint(self, endpoint: int) -> Json:
        endpoints = self.device["endpoints"]
        assert isinstance(endpoints, dict)
        found = endpoints[str(endpoint)]
        assert isinstance(found, dict)
        return found


def fixture(name: str) -> Recorded:
    found = _Fixture.model_validate_json((FIXTURES / f"{name}.json").read_bytes())
    return Recorded(name, found.device, found.state, found.default_endpoint)


def fixtures() -> list[Recorded]:
    return [fixture(path.stem) for path in sorted(FIXTURES.glob("*.json"))]


def recorded_info() -> Json:
    """Zigbee2MQTT's `bridge/info`, with the options it keeps for the fixtures' devices."""
    return _OBJECT.validate_json(BRIDGE_INFO.read_bytes())


def _coordinator() -> str:
    coordinator = recorded_info()["coordinator"]
    assert isinstance(coordinator, dict)
    return str(coordinator["ieee_address"])


# The coordinator's IEEE address, as the recorded `bridge/info` names it.
COORDINATOR = _coordinator()


def recorded_groups() -> list[Json]:
    """One group of the two lights, as `bridge/groups` lists it."""
    bulb, dimmer = fixture("colour_bulb"), fixture("dimmer")
    members: list[JsonValue] = [
        {"ieee_address": bulb.ieee_address, "endpoint": bulb.endpoint(None)},
        {"ieee_address": dimmer.ieee_address, "endpoint": dimmer.endpoint(None)},
    ]
    return [{"id": 1, "friendly_name": "Downstairs", "members": members}]


# -- the broker --


@dataclass(frozen=True, slots=True)
class Login:
    client_id: str
    username: str
    password: str


class MemorySession:
    def __init__(self, broker: "MemoryBroker", client_id: str, topics: str) -> None:
        self.client_id = client_id
        self._broker = broker
        self._prefix = topics.removesuffix("#")
        self._inbox: asyncio.Queue[Message | None] = asyncio.Queue()

    def matches(self, topic: str) -> bool:
        return topic.startswith(self._prefix)

    def deliver(self, message: Message | None) -> None:
        self._inbox.put_nowait(message)

    async def publish(self, topic: str, payload: bytes, *, retain: bool = False) -> None:
        self._broker.route(Message(topic, payload), retain=retain)

    async def messages(self) -> AsyncIterator[Message]:
        while (message := await self._inbox.get()) is not None:
            yield message
        raise ConnectionUnavailable("the broker dropped the session")


class MemoryBroker:
    """Implements `Broker`. Topic filters are a prefix and `#`. A new session gets the
    retained messages marked `retained`, and later ones unmarked, as MQTT 3.1.1 sends them."""

    def __init__(self) -> None:
        self.logins: list[Login] = []
        self.retained: dict[str, bytes] = {}
        # While set, a new session is refused with it.
        self.refusal: str | None = None
        self._sessions: list[MemorySession] = []

    @asynccontextmanager
    async def session(
        self, *, client_id: str, username: str, password: str, topics: str
    ) -> AsyncGenerator[Session]:
        if self.refusal is not None:
            raise ConnectionUnavailable(self.refusal)
        self.logins.append(Login(client_id, username, password))
        session = MemorySession(self, client_id, topics)
        self._sessions.append(session)
        for topic, payload in self.retained.items():
            if session.matches(topic):
                session.deliver(Message(topic, payload, retained=True))
        try:
            yield session
        finally:
            self._sessions.remove(session)

    def route(self, message: Message, *, retain: bool) -> None:
        if retain:
            self.retained[message.topic] = message.payload
        for session in self._sessions:
            if session.matches(message.topic):
                session.deliver(message)

    def drop(self, client_id: str) -> None:
        """The client's session is lost."""
        for session in self._sessions:
            if session.client_id == client_id:
                session.deliver(None)


# -- Zigbee2MQTT --


@dataclass
class FakeZ2m:
    """Zigbee2MQTT with the recorded devices. It answers each bridge request `ok`, unless
    `failing` names its topic (then the error) or `silent` does (then nothing). A firmware
    update it starts and never answers, as Zigbee2MQTT answers when the update ends. A
    device's options change in `info`'s configuration, as Zigbee2MQTT changes them; a change
    of one it applies only on a restart sets `restart_required`.
    A restart goes offline and, while `comes_back`, online again with nothing waiting.
    `permit_join` opens the network in `info` until `now()` passes its time, and each device
    of `joining` joins `join_after` seconds after it opens."""

    devices: list[Recorded] = field(default_factory=fixtures)
    groups: list[Json] = field(default_factory=recorded_groups)
    info: Json = field(default_factory=recorded_info)
    restart_required: bool = False
    comes_back: bool = True
    joining: list[Recorded] = field(default_factory=list[Recorded])
    join_after: float = 3.0
    now: Callable[[], float] = time.time
    failing: dict[str, str] = field(default_factory=dict[str, str])
    silent: set[str] = field(default_factory=set[str])
    requests: list[tuple[str, Json]] = field(default_factory=list[tuple[str, Json]])
    sets: list[tuple[str, Json]] = field(default_factory=list[tuple[str, Json]])
    _session: Session | None = field(default=None, init=False)
    _ready: asyncio.Event = field(default_factory=asyncio.Event, init=False)
    _tasks: asyncio.TaskGroup | None = field(default=None, init=False)
    _closing: asyncio.Task[None] | None = field(default=None, init=False)

    def request(self, topic: str) -> list[Json]:
        """The payloads of the requests on `topic`, without their transaction."""
        return [
            {k: v for k, v in payload.items() if k != "transaction"}
            for asked, payload in self.requests
            if asked == topic
        ]

    async def run(self, broker: Broker, username: str = "", password: str = "") -> None:
        async with broker.session(
            client_id="zigbee2mqtt", username=username, password=password, topics=f"{BASE_TOPIC}/#"
        ) as session:
            self._session = session
            await self.publish("bridge/state", {"state": "online"}, retain=True)
            await self.publish_info()
            await self.publish_devices()
            await self.publish_groups()
            for device in self.devices:
                await self._publish_device(device)
            self._ready.set()
            async with asyncio.TaskGroup() as self._tasks:
                async for message in session.messages():
                    await self._handle(message)

    async def ready(self) -> None:
        await self._ready.wait()

    async def publish(self, topic: str, payload: JsonValue, *, retain: bool = False) -> None:
        assert self._session is not None
        body = json.dumps(payload).encode()
        await self._session.publish(f"{BASE_TOPIC}/{topic}", body, retain=retain)

    async def publish_info(self) -> None:
        await self.publish(
            "bridge/info", {**self.info, "restart_required": self.restart_required}, retain=True
        )

    async def publish_devices(self) -> None:
        coordinator: Json = {
            "ieee_address": COORDINATOR,
            "type": "Coordinator",
            "friendly_name": "Coordinator",
            "supported": True,
            "definition": None,
            "interview_state": "SUCCESSFUL",
        }
        entries: list[JsonValue] = [coordinator, *(device.device for device in self.devices)]
        await self.publish("bridge/devices", entries, retain=True)

    async def publish_groups(self) -> None:
        entries: list[JsonValue] = [*self.groups]
        await self.publish("bridge/groups", entries, retain=True)

    async def join(self, device: Recorded, *, failure: str | None = None) -> None:
        """A new device joins and Zigbee2MQTT interviews it. With a `failure`, the interview
        fails, and Zigbee2MQTT logs it as zigbee-herdsman's error and then its own."""
        data: Json = {
            "ieee_address": device.ieee_address,
            "friendly_name": device.ieee_address,
        }
        await self.publish("bridge/event", {"type": "device_joined", "data": data})
        await self.interview(device, failure=failure, name=device.ieee_address)

    async def interview(
        self, device: Recorded, *, failure: str | None = None, name: str | None = None
    ) -> None:
        """`name`: the device's name in Zigbee2MQTT, its recorded one by default; a new
        device's is its IEEE address."""
        data: Json = {
            "ieee_address": device.ieee_address,
            "friendly_name": name or self._name(device),
        }
        await self.publish(
            "bridge/event", {"type": "device_interview", "data": {**data, "status": "started"}}
        )
        if failure is not None:
            await self.log(
                f"Interview failed for '{device.ieee_address} with error 'Error: {failure}'"
            )
            await self.log(
                f"Failed to interview '{data['friendly_name']}', device has not successfully "
                "been paired"
            )
            await self.publish(
                "bridge/event", {"type": "device_interview", "data": {**data, "status": "failed"}}
            )
            return
        if device not in self.devices:
            self.devices.append(device)
        successful: Json = {**data, "status": "successful", "supported": device.device["supported"]}
        await self.publish("bridge/event", {"type": "device_interview", "data": successful})
        await self.publish_devices()
        await self._publish_device(device)

    async def log(self, error: str) -> None:
        await self.publish("bridge/logging", {"level": "error", "message": error})

    async def leave(self, ieee_address: str) -> None:
        device = self._device(ieee_address)
        self.devices.remove(device)
        data: Json = {"ieee_address": ieee_address, "friendly_name": self._name(device)}
        await self.publish("bridge/event", {"type": "device_leave", "data": data})
        await self.publish_devices()

    async def go_offline(self, error: str) -> None:
        await self.log(error)
        await self.publish("bridge/state", {"state": "offline"}, retain=True)

    async def _publish_device(self, device: Recorded) -> None:
        name = self._name(device)
        await self.publish(name, device.state, retain=True)
        await self.publish(f"{name}/availability", {"state": "online"}, retain=True)

    async def _handle(self, message: Message) -> None:
        topic = message.topic.removeprefix(f"{BASE_TOPIC}/")
        if message.topic.startswith(REQUEST):
            await self._answer(
                message.topic.removeprefix(REQUEST), _OBJECT.validate_json(message.payload)
            )
        elif topic.endswith("/set"):
            self.sets.append((topic.removesuffix("/set"), _OBJECT.validate_json(message.payload)))

    async def _answer(self, topic: str, payload: Json) -> None:
        self.requests.append((topic, payload))
        if topic in self.silent:
            return
        if topic == UPDATE and topic not in self.failing:
            await self._update(str(payload["id"]), {"state": "updating", "progress": 0})
            return
        response: Json = {"transaction": payload.get("transaction"), "status": "ok", "data": {}}
        refused = self.failing.get(topic)
        if refused is None:
            try:
                response["data"] = await self._apply(topic, payload)
            except Refused as err:
                refused = str(err)
        if refused is not None:
            response |= {"status": "error", "error": refused}
        await self.publish(f"bridge/response/{topic}", response)
        if topic in BINDINGS and refused is None:
            await self.publish_devices()
        if topic == RESTART and refused is None:
            await self._restart()

    async def _restart(self) -> None:
        """As Zigbee2MQTT restarts after its answer: offline, online once it reaches the
        broker again, and a new `bridge/info` once its bridge has started, a moment later.
        The network closes, as it does on a stop."""
        if self._closing is not None:
            self._closing.cancel()
            self._closing = None
        await self.publish("bridge/state", {"state": "offline"}, retain=True)
        if not self.comes_back:
            return
        await asyncio.sleep(RESTART_STEP)
        await self.publish("bridge/state", {"state": "online"}, retain=True)
        await asyncio.sleep(RESTART_STEP)
        self.restart_required = False
        self.info = {**self.info, "permit_join": False}
        self.info.pop("permit_join_end", None)
        await self.publish_info()

    async def _apply(self, topic: str, payload: Json) -> JsonValue:
        match topic:
            case "device/rename":
                device = self._device(str(payload["from"]))
                device.device["friendly_name"] = payload["to"]
                await self.publish_devices()
                return {"from": payload["from"], "to": payload["to"]}
            case "device/remove":
                device = self._device(str(payload["id"]))
                self.devices.remove(device)
                await self.publish_devices()
                return {"id": payload["id"]}
            case "device/options":
                return await self._change_options(str(payload["id"]), payload["options"])
            case "device/ota_update/check":
                await self._update(str(payload["id"]), {"state": "available"})
                return {"id": payload["id"], "update_available": True, "release_notes": "Fixes"}
            case "device/ota_update/schedule":
                await self._update(str(payload["id"]), {"state": "scheduled"})
                return {"id": payload["id"]}
            case "device/ota_update/unschedule" | "device/ota_update/update/abort":
                await self._update(str(payload["id"]), {"state": "available"})
                return {"id": payload["id"]}
            case "device/bind" | "device/unbind":
                return self._bind(topic == "device/bind", payload)
            case "networkmap":
                return _OBJECT.validate_json(NETWORK_MAP.read_bytes())
            case "backup":
                return {"zip": base64.b64encode(_zip(BACKUP)).decode()}
            case "permit_join":
                return await self._permit_join(payload)
            case "group/add":
                group_id = self._new_group_id(payload)
                self.groups.append(
                    {"id": group_id, "friendly_name": payload["friendly_name"], "members": []}
                )
                await self.publish_groups()
                return {"id": group_id, "friendly_name": payload["friendly_name"]}
            case "group/rename":
                self._group(str(payload["from"]))["friendly_name"] = payload["to"]
                await self.publish_groups()
                return {"from": payload["from"], "to": payload["to"]}
            case "group/remove":
                self.groups.remove(self._group(str(payload["id"])))
                await self.publish_groups()
                return {"id": payload["id"]}
            case "group/members/add" | "group/members/remove":
                await self._change_members(topic.endswith("add"), payload)
                return {"group": payload["group"], "device": payload["device"]}
            case _:
                return {}

    async def _change_options(self, ieee_address: str, options: JsonValue) -> Json:
        """As Zigbee2MQTT 2.14.3's `device/options`: the options merge deep into the
        device's, a null removes one, and the answer has the recorded `device_options.json`'s
        shape."""
        config = self.info["config"]
        assert isinstance(config, dict) and isinstance(options, dict)
        devices = config["devices"]
        assert isinstance(devices, dict)
        before = devices.get(ieee_address)
        assert isinstance(before, dict)
        devices[ieee_address] = _merged(before, options)
        if APPLIED_ON_RESTART & options.keys():
            self.restart_required = True
        await self.publish_info()
        return {
            "from": _options_of(before),
            "to": _options_of(devices[ieee_address]),
            "id": ieee_address,
            "restart_required": self.restart_required,
        }

    async def _permit_join(self, payload: Json) -> Json:
        seconds = int(str(payload["time"]))
        if self._closing is not None:
            self._closing.cancel()
            self._closing = None
        await self._window(seconds)
        if seconds > 0:
            assert self._tasks is not None
            self._closing = self._tasks.create_task(self._close_after(seconds))
            for device in self.joining:
                self._tasks.create_task(self._join_after(device))
        answer: Json = {"time": seconds}
        if "device" in payload:
            answer["device"] = payload["device"]
        return answer

    async def _window(self, seconds: int) -> None:
        """`bridge/info`'s window, as Zigbee2MQTT publishes it when it changes."""
        self.info = {**self.info, "permit_join": seconds > 0}
        if seconds > 0:
            self.info["permit_join_end"] = round((self.now() + seconds) * 1000)
        else:
            self.info.pop("permit_join_end", None)
        await self.publish_info()

    async def _close_after(self, seconds: int) -> None:
        await asyncio.sleep(seconds)
        await self._window(0)

    async def _join_after(self, device: Recorded) -> None:
        await asyncio.sleep(self.join_after)
        if self.info.get("permit_join") and device in self.joining:
            self.joining.remove(device)
            await self.join(device)

    async def _change_members(self, adding: bool, payload: Json) -> None:
        group = self._group(str(payload["group"]))
        members = group["members"]
        assert isinstance(members, list)
        device = self._device(str(payload["device"]))
        member: Json = {
            "ieee_address": device.ieee_address,
            "endpoint": device.endpoint(payload.get("endpoint")),
        }
        if adding:
            members.append(member)
        else:
            members.remove(member)
        await self.publish_groups()

    def _bind(self, binding: bool, payload: Json) -> Json:
        """As Zigbee2MQTT: a target it does not find is refused (a group by its name or ID, a
        device by its address). Of the clusters asked, or else of those it tries, each one the
        source's endpoint has and, towards a device, one side serves and the other sends;
        the source's endpoint gains or loses a binding of each, and `bridge/devices` says so
        after the answer. With none, there is nothing to bind."""
        source = self._device(str(payload["from"]))
        source_endpoint = source.endpoint(payload.get("from_endpoint"))
        source_in, source_out = source.clusters(source_endpoint)
        to = str(payload["to"])
        groups = [g for g in self.groups if to in (g["friendly_name"], str(g["id"]))]
        if not groups and not any(d.ieee_address == to for d in self.devices):
            raise Refused(f"Target device or group '{to}' does not exist")
        asked = payload.get("clusters") or list(CLUSTER_CANDIDATES)
        assert isinstance(asked, list)
        clusters = [str(c) for c in asked if c in source_in or c in source_out]
        target: Json
        if groups:
            target = {"type": "group", "id": groups[0]["id"]}
        else:
            device = self._device(to)
            number = device.endpoint(payload.get("to_endpoint"))
            target = {"type": "endpoint", "ieee_address": device.ieee_address, "endpoint": number}
            target_in, target_out = device.clusters(number)
            clusters = [
                c
                for c in clusters
                if (c in target_in and c in source_out) or (c in source_in and c in target_out)
            ]
        if not clusters:
            raise Refused(f"Nothing to {'bind' if binding else 'unbind'}")
        bindings = source.bindings(source_endpoint)
        for cluster in clusters:
            bound: Json = {"cluster": cluster, "target": target}
            if binding and bound not in bindings:
                bindings.append(bound)
            elif not binding and bound in bindings:
                bindings.remove(bound)
        answered: list[JsonValue] = [*clusters]
        answer: Json = {
            "from": payload["from"],
            "from_endpoint": payload.get("from_endpoint", "default"),
            "to": payload["to"],
            "clusters": answered,
            "failed": [],
        }
        if "to_endpoint" in payload:
            answer["to_endpoint"] = payload["to_endpoint"]
        return answer

    async def _update(self, ieee_address: str, update: Json) -> None:
        """The device's state gets the firmware update's, as Zigbee2MQTT publishes it."""
        device = self._device(ieee_address)
        device.state["update"] = {"installed_version": 1, "latest_version": 2, **update}
        await self.publish(self._name(device), device.state, retain=True)

    def _new_group_id(self, payload: Json) -> int:
        """As Zigbee2MQTT: a name or an ID in use is refused; without an ID, the lowest
        that no group has."""
        name = payload["friendly_name"]
        if any(g["friendly_name"] == name for g in self.groups) or any(
            d.device["friendly_name"] == name for d in self.devices
        ):
            raise Refused(f"friendly_name '{name}' is already in use")
        taken = {int(str(g["id"])) for g in self.groups}
        if "id" in payload:
            group_id = int(str(payload["id"]))
            if group_id in taken:
                raise Refused(f"Group ID '{group_id}' is already in use")
            return group_id
        group_id = 1
        while group_id in taken:
            group_id += 1
        return group_id

    def _group(self, friendly_name: str) -> Json:
        return next(g for g in self.groups if g["friendly_name"] == friendly_name)

    def _device(self, ieee_address: str) -> Recorded:
        return next(d for d in self.devices if d.ieee_address == ieee_address)

    def _name(self, device: Recorded) -> str:
        return str(device.device["friendly_name"])


def _merged(before: Json, change: Json) -> Json:
    merged = dict(before)
    for key, value in change.items():
        old = merged.get(key)
        if value is None:
            merged.pop(key, None)
        elif isinstance(value, dict) and isinstance(old, dict):
            merged[key] = _merged(old, value)
        elif isinstance(value, dict):
            merged[key] = _merged({}, value)
        else:
            merged[key] = value
    return merged


def _options_of(device: JsonValue) -> Json:
    assert isinstance(device, dict)
    return {k: v for k, v in device.items() if k != "friendly_name"}


def _zip(files: Mapping[str, bytes]) -> bytes:
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as written:
        for name, content in files.items():
            written.writestr(name, content)
    return archive.getvalue()


def payloads(sets: list[tuple[str, Json]], name: str) -> list[Mapping[str, JsonValue]]:
    return [payload for topic, payload in sets if topic == name]
