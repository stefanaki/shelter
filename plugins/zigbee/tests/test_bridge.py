import asyncio
import json
import re

import pytest
from pydantic import JsonValue, TypeAdapter
from shelter_core import OperationFailed, OperationTimeout
from shelter_zigbee.bridge import Bridge, logged_error, read_state

_OBJECT = TypeAdapter(dict[str, JsonValue])


class Recorder:
    def __init__(self) -> None:
        self.sent: list[tuple[str, dict[str, JsonValue]]] = []

    async def __call__(self, topic: str, payload: bytes) -> None:
        self.sent.append((topic, _OBJECT.validate_json(payload)))


def answer(transaction: JsonValue, **fields: JsonValue) -> bytes:
    return json.dumps({"transaction": transaction, "status": "ok", **fields}).encode()


async def test_answers_out_of_order_reach_their_own_requests() -> None:
    sent = Recorder()
    bridge = Bridge(sent)
    async with asyncio.TaskGroup() as tasks:
        first = tasks.create_task(bridge.request("device/rename", {"from": "a", "to": "b"}))
        second = tasks.create_task(bridge.request("permit_join", {"time": 60}))
        # Each request publishes, then waits for its answer.
        await asyncio.sleep(0)
        (topic_1, body_1), (topic_2, body_2) = sent.sent

        bridge.answer(answer(body_2["transaction"], data={"time": 60}))
        bridge.answer(answer("someone else's", data={}))
        bridge.answer(answer(body_1["transaction"], data={"to": "b"}))

    assert first.result() == {"to": "b"}
    assert second.result() == {"time": 60}
    assert topic_1 == "zigbee2mqtt/bridge/request/device/rename"
    assert topic_2 == "zigbee2mqtt/bridge/request/permit_join"
    assert body_1["from"] == "a" and body_1["transaction"] != body_2["transaction"]


async def test_an_error_is_operation_failed() -> None:
    sent = Recorder()
    bridge = Bridge(sent)
    error = {"status": "error", "error": "gone"}

    async def answer_with_an_error() -> None:
        await asyncio.sleep(0)
        bridge.answer(json.dumps({"transaction": sent.sent[0][1]["transaction"], **error}).encode())

    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(answer_with_an_error())
        with pytest.raises(OperationFailed, match="gone"):
            await bridge.request("device/remove", {"id": "x"})


async def test_no_answer_is_a_timeout() -> None:
    bridge = Bridge(Recorder())

    with pytest.raises(
        OperationTimeout, match=re.escape("did not answer permit_join within 0.01 s")
    ):
        await bridge.request("permit_join", {"time": 0}, timeout=0.01)


def test_states_and_errors_read_from_their_messages() -> None:
    assert read_state(b'{"state": "online"}') == "online"
    assert read_state(b"offline") == "offline"
    assert read_state(b"[1]") is None
    assert logged_error(b'{"level": "error", "message": "no adapter"}') == "no adapter"
    assert logged_error(b'{"level": "info", "message": "started"}') is None
