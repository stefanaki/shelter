"""The agent (§5.8): the model it talks to."""

from shelter.agent.llm import LLM, OnText, OpenAICompatible
from shelter.agent.messages import (
    AssistantMessage,
    Message,
    SystemMessage,
    ToolCall,
    ToolDef,
    ToolMessage,
    Turn,
    UserMessage,
)

__all__ = [
    "LLM",
    "AssistantMessage",
    "Message",
    "OnText",
    "OpenAICompatible",
    "SystemMessage",
    "ToolCall",
    "ToolDef",
    "ToolMessage",
    "Turn",
    "UserMessage",
]
