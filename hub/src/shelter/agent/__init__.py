"""The agent (§5.8): the model it talks to and what it keeps."""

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
from shelter.agent.records import AgentRun, Conversation, Fact, Outcome, Shown, Step, StepStatus
from shelter.agent.store import MAX_FACTS, AgentStore

__all__ = [
    "LLM",
    "MAX_FACTS",
    "AgentRun",
    "AgentStore",
    "AssistantMessage",
    "Conversation",
    "Fact",
    "Message",
    "OnText",
    "OpenAICompatible",
    "Outcome",
    "Shown",
    "Step",
    "StepStatus",
    "SystemMessage",
    "ToolCall",
    "ToolDef",
    "ToolMessage",
    "Turn",
    "UserMessage",
]
