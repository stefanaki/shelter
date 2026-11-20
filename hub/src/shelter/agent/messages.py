"""A conversation with the model: messages, tool definitions and calls, and one reply.

They are saved with each run and sent to the model, so they are pydantic models; the
client turns them into its endpoint's format.
"""

from dataclasses import dataclass
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class ToolCall(_Model):
    id: str
    name: str
    # JSON text as the model wrote it; it may not parse.
    arguments: str


class SystemMessage(_Model):
    role: Literal["system"] = "system"
    content: str


class UserMessage(_Model):
    role: Literal["user"] = "user"
    content: str


class AssistantMessage(_Model):
    role: Literal["assistant"] = "assistant"
    content: str = ""
    tool_calls: tuple[ToolCall, ...] = ()


class ToolMessage(_Model):
    role: Literal["tool"] = "tool"
    tool_call_id: str
    content: str


type Message = Annotated[
    SystemMessage | UserMessage | AssistantMessage | ToolMessage, Field(discriminator="role")
]


class ToolDef(_Model):
    name: str
    description: str
    # A JSON Schema of the arguments.
    parameters: dict[str, JsonValue]


@dataclass(frozen=True, slots=True)
class Turn:
    """The end of one model reply: all of its text and the tools it wants called."""

    text: str = ""
    tool_calls: tuple[ToolCall, ...] = ()
    input_tokens: int = 0
    output_tokens: int = 0

    def message(self) -> AssistantMessage:
        """This turn as the assistant's message in the next request."""
        return AssistantMessage(content=self.text, tool_calls=self.tool_calls)
