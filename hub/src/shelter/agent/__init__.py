"""The agent (§5.8): its loop and tools, the model it talks to, and what it keeps."""

from shelter.agent.admin import AgentOps
from shelter.agent.agent import Agent
from shelter.agent.channel import AgentChannel
from shelter.agent.events import AgentEvent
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
from shelter.agent.records import AgentRun, Conversation, Fact, RunOutcome, Shown, Step, StepStatus
from shelter.agent.run import Ask, Emit
from shelter.agent.store import MAX_FACTS, AgentStore
from shelter.agent.tools import Toolbox
from shelter.agent.wire import AGENT_CHANNEL

__all__ = [
    "AGENT_CHANNEL",
    "LLM",
    "MAX_FACTS",
    "Agent",
    "AgentChannel",
    "AgentEvent",
    "AgentOps",
    "AgentRun",
    "AgentStore",
    "Ask",
    "AssistantMessage",
    "Conversation",
    "Emit",
    "Fact",
    "Message",
    "OnText",
    "OpenAICompatible",
    "RunOutcome",
    "Shown",
    "Step",
    "StepStatus",
    "SystemMessage",
    "ToolCall",
    "ToolDef",
    "ToolMessage",
    "Toolbox",
    "Turn",
    "UserMessage",
]
