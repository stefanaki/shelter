"""The model behind the agent: one streaming call that takes messages and tools.

`OpenAICompatible` speaks the chat-completions format that OpenAI-compatible endpoints share
(OpenRouter, LiteLLM, a local server) over the hub's `httpx` client. Nothing here knows which
provider is on the other end. The one extension is the cache mark (`cache_control`), which
OpenRouter passes to Anthropic models; the `cache` setting turns it off for an endpoint that
refuses it.
"""

import asyncio
from collections.abc import Awaitable, Callable, Sequence
from typing import Protocol

import httpx
from pydantic import BaseModel, ConfigDict, JsonValue, ValidationError
from shelter_core import (
    ConnectionUnavailable,
    OperationFailed,
    OperationTimeout,
    describe_error,
)

from shelter_agent.messages import AssistantMessage, Message, ToolCall, ToolDef, Turn

type OnText = Callable[[str], Awaitable[None]]

REQUEST_TIMEOUT = 60.0  # seconds for one model reply, streamed in full
_WHY_CHARS = 300


class LLM(Protocol):
    """The seam to the model. Tests use a double here."""

    @property
    def model(self) -> str: ...

    async def complete(
        self,
        messages: Sequence[Message],
        tools: Sequence[ToolDef],
        *,
        max_tokens: int,
        on_text: OnText,
        cache_points: Sequence[int] = (),
    ) -> Turn:
        """Pass the reply's text to `on_text` as it arrives, then return the whole reply.
        `cache_points` are the indexes of messages that end a prefix later calls repeat; a
        client may mark them for the endpoint's prompt cache.
        The time `on_text` takes counts towards the reply's timeout.
        A model out of reach is `ConnectionUnavailable`, a slow one `OperationTimeout`,
        a refusal or a bad answer `OperationFailed`; each message is safe to show."""
        ...


class OpenAICompatible:
    def __init__(
        self,
        http: httpx.AsyncClient,
        *,
        base_url: str,
        api_key: str,
        model: str,
        timeout: float = REQUEST_TIMEOUT,
        cache: bool = True,
    ) -> None:
        self._http = http
        self._url = base_url.rstrip("/") + "/chat/completions"
        self._key = api_key
        self._model = model
        self._timeout = timeout
        self._cache = cache

    @property
    def model(self) -> str:
        return self._model

    async def complete(
        self,
        messages: Sequence[Message],
        tools: Sequence[ToolDef],
        *,
        max_tokens: int,
        on_text: OnText,
        cache_points: Sequence[int] = (),
    ) -> Turn:
        marked = set(cache_points) if self._cache else set[int]()
        body: dict[str, JsonValue] = {
            "model": self._model,
            "messages": [_wire(m, i in marked) for i, m in enumerate(messages)],
        }
        if tools:
            body["tools"] = [_tool(t) for t in tools]
        body |= {
            "max_tokens": max_tokens,
            "stream": True,
            "stream_options": {"include_usage": True},
        }
        try:
            async with asyncio.timeout(self._timeout):
                return await self._stream(body, on_text)
        except (TimeoutError, httpx.TimeoutException):
            raise OperationTimeout("the model took too long to answer") from None
        except httpx.TransportError as err:
            raise ConnectionUnavailable(
                f"can't reach the model endpoint: {describe_error(err)}"
            ) from None
        except (httpx.HTTPError, httpx.InvalidURL) as err:
            raise OperationFailed(f"the model call failed: {describe_error(err)}") from None

    async def _stream(self, body: dict[str, JsonValue], on_text: OnText) -> Turn:
        headers = {"Authorization": f"Bearer {self._key}"}
        async with self._http.stream("POST", self._url, json=body, headers=headers) as response:
            if response.status_code != 200:
                await response.aread()
                raise _refused(response)
            reply = _Reply()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue  # SSE comments (keep-alives) and blank lines
                data = line.removeprefix("data:").strip()
                if data == "[DONE]":
                    break
                if text := reply.add(_chunk(data)):
                    await on_text(text)
            return reply.turn()


# -- the endpoint's format ------------------------------------------------------------


def _wire(message: Message, mark: bool) -> JsonValue:
    wired = _plain(message)
    if not mark or not isinstance(wired, dict) or not message.content:
        return wired
    # Content as one text part: the form that carries `cache_control`, which OpenRouter
    # passes to Anthropic models as a cache breakpoint.
    wired["content"] = [
        {"type": "text", "text": message.content, "cache_control": {"type": "ephemeral"}}
    ]
    return wired


def _plain(message: Message) -> JsonValue:
    match message:
        case AssistantMessage(content=content, tool_calls=calls) if calls:
            return {
                "role": "assistant",
                "content": content,
                "tool_calls": [
                    {
                        "id": c.id,
                        "type": "function",
                        "function": {"name": c.name, "arguments": c.arguments},
                    }
                    for c in calls
                ],
            }
        case _:
            return message.model_dump(mode="json", exclude={"tool_calls"})


def _tool(tool: ToolDef) -> JsonValue:
    return {"type": "function", "function": tool.model_dump(mode="json")}


class _Wire(BaseModel):
    model_config = ConfigDict(extra="ignore")


class _Function(_Wire):
    name: str | None = None
    arguments: str | None = None


class _CallPart(_Wire):
    index: int
    id: str | None = None
    function: _Function | None = None


class _Delta(_Wire):
    content: str | None = None
    tool_calls: list[_CallPart] | None = None


class _Choice(_Wire):
    delta: _Delta = _Delta()


class _Usage(_Wire):
    prompt_tokens: int | None = None
    completion_tokens: int | None = None


class _Error(_Wire):
    message: str = "no reason given"


class _Chunk(_Wire):
    choices: list[_Choice] = []
    usage: _Usage | None = None
    # Some providers report a failure inside a stream that started fine.
    error: _Error | None = None


def _chunk(data: str) -> _Chunk:
    try:
        chunk = _Chunk.model_validate_json(data)
    except ValidationError:
        raise OperationFailed("the model endpoint sent a bad answer") from None
    if chunk.error is not None:
        raise OperationFailed(f"the model failed: {chunk.error.message[:_WHY_CHARS]}")
    return chunk


class _Reply:
    """A reply built up from its chunks."""

    def __init__(self) -> None:
        self._text: list[str] = []
        # By index: the call's id, name and arguments so far.
        self._calls: dict[int, tuple[str, str, str]] = {}
        self._usage = _Usage()

    def add(self, chunk: _Chunk) -> str:
        if chunk.usage is not None:
            self._usage = chunk.usage
        if not chunk.choices:
            return ""
        delta = chunk.choices[0].delta
        for part in delta.tool_calls or ():
            id, name, arguments = self._calls.get(part.index, ("", "", ""))
            function = part.function or _Function()
            self._calls[part.index] = (
                part.id or id,
                function.name or name,
                arguments + (function.arguments or ""),
            )
        if delta.content:
            self._text.append(delta.content)
        return delta.content or ""

    def turn(self) -> Turn:
        return Turn(
            text="".join(self._text),
            tool_calls=tuple(
                ToolCall(id=id or f"call_{i}", name=name, arguments=arguments or "{}")
                for i, (id, name, arguments) in sorted(self._calls.items())
                if name
            ),
            input_tokens=self._usage.prompt_tokens or 0,
            output_tokens=self._usage.completion_tokens or 0,
        )


def _refused(response: httpx.Response) -> OperationFailed:
    status = response.status_code
    if status in (401, 403):
        return OperationFailed("the model endpoint refused the API key")
    why = _why(response)
    if status == 429:
        return OperationFailed(f"the model endpoint is rate limiting or out of credit: {why}")
    return OperationFailed(f"the model endpoint answered {status}: {why}")


class _Refusal(_Wire):
    error: _Error | None = None
    message: str | None = None


def _why(response: httpx.Response) -> str:
    """The endpoint's own reason, shortened."""
    try:
        refusal = _Refusal.model_validate_json(response.content)
    except ValidationError:
        return response.text.strip()[:_WHY_CHARS] or response.reason_phrase
    reason = refusal.error.message if refusal.error else refusal.message
    return (reason or response.reason_phrase)[:_WHY_CHARS]
