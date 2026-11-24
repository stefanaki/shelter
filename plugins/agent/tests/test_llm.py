"""The OpenAI-compatible model client against an endpoint double (`httpx.MockTransport`)."""

import asyncio
import json
from collections.abc import AsyncIterator, Callable
from typing import Protocol

import httpx
import pytest
from pydantic import JsonValue
from shelter_agent.llm import OpenAICompatible
from shelter_agent.messages import (
    AssistantMessage,
    Message,
    SystemMessage,
    ToolCall,
    ToolDef,
    ToolMessage,
    Turn,
    UserMessage,
)
from shelter_core import ConnectionUnavailable, OperationFailed, OperationTimeout

type Handler = Callable[[httpx.Request], httpx.Response]

DIM = ToolDef(
    name="tapo_set_light",
    description="Set a light",
    parameters={"type": "object", "properties": {"brightness": {"type": "integer"}}},
)


def sse(*chunks: JsonValue, done: bool = True) -> str:
    lines = [f"data: {json.dumps(c)}\n\n" for c in chunks]
    if done:
        lines.append("data: [DONE]\n\n")
    return ": keep-alive\n\n" + "".join(lines)


def delta(**fields: JsonValue) -> JsonValue:
    return {"choices": [{"index": 0, "delta": fields}]}


class Make(Protocol):
    def __call__(
        self, handler: Handler, *, timeout: float = 5.0, cache: bool = True
    ) -> OpenAICompatible: ...


@pytest.fixture
async def client() -> AsyncIterator[Make]:
    made: list[httpx.AsyncClient] = []

    def make(handler: Handler, *, timeout: float = 5.0, cache: bool = True) -> OpenAICompatible:
        http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
        made.append(http)
        return OpenAICompatible(
            http,
            base_url="https://llm.test/v1/",
            api_key="sk-test",
            model="m-1",
            timeout=timeout,
            cache=cache,
        )

    yield make
    for http in made:
        await http.aclose()


async def complete(
    llm: OpenAICompatible,
    messages: list[Message] | None = None,
    tools: list[ToolDef] | None = None,
    cache_points: tuple[int, ...] = (),
) -> tuple[Turn, list[str]]:
    pieces: list[str] = []

    async def heard(text: str) -> None:
        pieces.append(text)

    turn = await llm.complete(
        messages or [UserMessage(content="hi")],
        tools or [],
        max_tokens=100,
        on_text=heard,
        cache_points=cache_points,
    )
    return turn, pieces


async def test_text_arrives_in_pieces_and_ends_in_one_turn(client: Make) -> None:
    body = sse(
        delta(role="assistant", content="Hello"),
        delta(content=" there"),
        {"choices": [], "usage": {"prompt_tokens": 12, "completion_tokens": 3}},
    )
    llm = client(lambda _: httpx.Response(200, text=body))

    turn, pieces = await complete(llm)

    assert pieces == ["Hello", " there"]
    assert turn == Turn(text="Hello there", input_tokens=12, output_tokens=3)


async def test_tool_calls_are_assembled_from_their_fragments(client: Make) -> None:
    body = sse(
        delta(
            tool_calls=[
                {"index": 0, "id": "c1", "function": {"name": "tapo_set_light", "arguments": ""}}
            ]
        ),
        delta(tool_calls=[{"index": 0, "function": {"arguments": '{"bright'}}]),
        delta(tool_calls=[{"index": 0, "function": {"arguments": 'ness":25}'}}]),
        delta(tool_calls=[{"index": 1, "function": {"name": "show"}}]),
    )
    llm = client(lambda _: httpx.Response(200, text=body))

    turn, pieces = await complete(llm)

    assert pieces == []
    assert turn.tool_calls == (
        ToolCall(id="c1", name="tapo_set_light", arguments='{"brightness":25}'),
        ToolCall(id="call_1", name="show", arguments="{}"),
    )
    assert turn.message() == AssistantMessage(content="", tool_calls=turn.tool_calls)


async def test_the_request_is_in_the_chat_completions_format(client: Make) -> None:
    seen: list[httpx.Request] = []

    def endpoint(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=sse(delta(content="ok")))

    call = ToolCall(id="c1", name="tapo_set_light", arguments="{}")
    messages: list[Message] = [
        SystemMessage(content="rules"),
        UserMessage(content="dim"),
        AssistantMessage(tool_calls=(call,)),
        ToolMessage(tool_call_id="c1", content='{"ok":true}'),
    ]

    await complete(client(endpoint), messages, [DIM])

    [request] = seen
    assert str(request.url) == "https://llm.test/v1/chat/completions"
    assert request.headers["authorization"] == "Bearer sk-test"
    assert json.loads(request.content) == {
        "model": "m-1",
        "messages": [
            {"role": "system", "content": "rules"},
            {"role": "user", "content": "dim"},
            {
                "role": "assistant",
                "content": "",
                "tool_calls": [
                    {
                        "id": "c1",
                        "type": "function",
                        "function": {"name": "tapo_set_light", "arguments": "{}"},
                    }
                ],
            },
            {"role": "tool", "tool_call_id": "c1", "content": '{"ok":true}'},
        ],
        "tools": [
            {
                "type": "function",
                "function": {
                    "name": "tapo_set_light",
                    "description": "Set a light",
                    "parameters": {
                        "type": "object",
                        "properties": {"brightness": {"type": "integer"}},
                    },
                },
            }
        ],
        "max_tokens": 100,
        "stream": True,
        "stream_options": {"include_usage": True},
    }


@pytest.mark.parametrize("cache", [True, False])
async def test_cache_points_are_marked_unless_the_setting_is_off(client: Make, cache: bool) -> None:
    seen: list[httpx.Request] = []

    def endpoint(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=sse(delta(content="ok")))

    messages: list[Message] = [
        SystemMessage(content="rules"),
        UserMessage(content="dim"),
        AssistantMessage(content="Dimmed."),
        UserMessage(content="brighter"),
        UserMessage(content="Home right now"),
    ]

    await complete(client(endpoint, cache=cache), messages, cache_points=(0, 3))

    sent = json.loads(seen[0].content)["messages"]
    mark = {"type": "ephemeral"}
    if cache:
        assert sent[0] == {
            "role": "system",
            "content": [{"type": "text", "text": "rules", "cache_control": mark}],
        }
        assert sent[3] == {
            "role": "user",
            "content": [{"type": "text", "text": "brighter", "cache_control": mark}],
        }
    else:
        assert sent[0] == {"role": "system", "content": "rules"}
        assert sent[3] == {"role": "user", "content": "brighter"}
    assert [m["content"] for m in (sent[1], sent[2], sent[4])] == [
        "dim",
        "Dimmed.",
        "Home right now",
    ]


async def test_no_tools_sends_no_tools_field(client: Make) -> None:
    seen: list[httpx.Request] = []

    def endpoint(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, text=sse(delta(content="ok")))

    await complete(client(endpoint))

    assert "tools" not in json.loads(seen[0].content)


@pytest.mark.parametrize(
    ("status", "body", "said"),
    [
        (401, {"error": {"message": "bad key"}}, "the model endpoint refused the API key"),
        (
            429,
            {"error": {"message": "out of credit"}},
            "the model endpoint is rate limiting or out of credit: out of credit",
        ),
        (500, {"message": "boom"}, "the model endpoint answered 500: boom"),
    ],
)
async def test_a_refusal_is_a_failed_call(
    client: Make, status: int, body: JsonValue, said: str
) -> None:
    llm = client(lambda _: httpx.Response(status, json=body))

    with pytest.raises(OperationFailed, match=f"^{said}$"):
        await complete(llm)


async def test_a_refusal_without_json_says_its_text(client: Make) -> None:
    llm = client(lambda _: httpx.Response(502, text="Bad Gateway"))

    with pytest.raises(OperationFailed, match=r"^the model endpoint answered 502: Bad Gateway$"):
        await complete(llm)


async def test_an_error_inside_the_stream_fails_the_call(client: Make) -> None:
    body = sse(delta(content="Hel"), {"error": {"message": "provider overloaded"}})
    llm = client(lambda _: httpx.Response(200, text=body))

    with pytest.raises(OperationFailed, match="provider overloaded"):
        await complete(llm)


async def test_a_chunk_that_does_not_parse_fails_the_call(client: Make) -> None:
    llm = client(lambda _: httpx.Response(200, text="data: {not json\n\n"))

    with pytest.raises(OperationFailed, match="bad answer"):
        await complete(llm)


async def test_an_endpoint_out_of_reach_is_unavailable(client: Make) -> None:
    def endpoint(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    with pytest.raises(ConnectionUnavailable, match="can't reach the model endpoint"):
        await complete(client(endpoint))


async def test_a_body_that_does_not_decode_fails_the_call(client: Make) -> None:
    gzip = {"content-encoding": "gzip"}
    llm = client(lambda _: httpx.Response(200, headers=gzip, stream=httpx.ByteStream(b"no")))

    with pytest.raises(OperationFailed, match="the model call failed"):
        await complete(llm)


async def test_a_slow_endpoint_times_out(client: Make) -> None:
    def endpoint(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("read timed out", request=request)

    with pytest.raises(OperationTimeout, match="took too long"):
        await complete(client(endpoint))


async def test_a_reply_that_takes_too_long_in_all_times_out(client: Make) -> None:
    llm = client(lambda _: httpx.Response(200, text=sse(delta(content="slow"))), timeout=0.01)
    pieces: list[str] = []

    async def stall(text: str) -> None:
        pieces.append(text)
        await asyncio.sleep(1)

    with pytest.raises(OperationTimeout, match="took too long"):
        await llm.complete([UserMessage(content="hi")], [], max_tokens=10, on_text=stall)
    assert pieces == ["slow"]


async def test_a_stream_that_ends_without_done_still_makes_a_turn(client: Make) -> None:
    llm = client(lambda _: httpx.Response(200, text=sse(delta(content="cut"), done=False)))

    turn, _ = await complete(llm)

    assert turn.text == "cut"
