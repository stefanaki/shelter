"""A scripted model at the `LLM` seam, for tests of the agent."""

import json
from collections.abc import Sequence

from shelter.agent import Message, OnText, SystemMessage, ToolCall, ToolDef, Turn


class Scripted:
    """The model: answers with the given turns in order, and keeps what it was sent."""

    def __init__(self, *turns: Turn) -> None:
        self._turns = list(turns)
        self.sent: list[tuple[list[Message], list[str]]] = []
        self.cache_points: list[tuple[int, ...]] = []

    @property
    def model(self) -> str:
        return "scripted"

    def add(self, *turns: Turn) -> None:
        self._turns += turns

    async def complete(
        self,
        messages: Sequence[Message],
        tools: Sequence[ToolDef],
        *,
        max_tokens: int,
        on_text: OnText,
        cache_points: Sequence[int] = (),
    ) -> Turn:
        self.sent.append((list(messages), [t.name for t in tools]))
        self.cache_points.append(tuple(cache_points))
        turn = self._turns.pop(0)
        if turn.text:
            await on_text(turn.text)
        return turn

    def tools(self, call: int) -> list[str]:
        return self.sent[call][1]

    def system(self, call: int) -> str:
        return "\n".join(m.content for m in self.sent[call][0] if isinstance(m, SystemMessage))


def calls(*calls: tuple[str, dict[str, object]]) -> Turn:
    return Turn(
        tool_calls=tuple(
            ToolCall(id=f"c{n}-{name}", name=name, arguments=json.dumps(args))
            for n, (name, args) in enumerate(calls)
        )
    )


def say(text: str) -> Turn:
    return Turn(text=text)
