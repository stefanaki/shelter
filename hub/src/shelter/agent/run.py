"""A request to the agent, and the run that handles it while it is in progress."""

import asyncio
from collections.abc import Callable
from dataclasses import dataclass, field

from shelter_core import Role

from shelter.agent.events import AgentEvent
from shelter.agent.messages import Message
from shelter.agent.records import Fact, Shown, Step
from shelter.agent.tools import Toolset
from shelter.caller import Caller

# Called on the event loop for each event, so it must be cheap.
type Emit = Callable[[AgentEvent], None]


@dataclass(frozen=True, slots=True)
class Ask:
    """A request from a client."""

    client: str
    # The client's name, for logs.
    name: str
    role: Role
    text: str
    # The person said it; saved with the run.
    spoken: bool = False
    # The reply will be read out, so the model is asked for a short, speakable answer.
    aloud: bool = False
    # The client's id for the request, echoed in `started`.
    request: str | None = None


@dataclass(slots=True)
class Run:
    """A run in progress."""

    id: str
    ask: Ask
    emit: Emit
    toolset: Toolset
    started: float
    session: str = ""
    # Plugins whose tools `load_tools` added in this conversation.
    loaded: set[str] = field(default_factory=set[str])
    # None for a guest: facts are an owner's.
    facts: list[Fact] | None = None
    # What the run added to the conversation.
    messages: list[Message] = field(default_factory=list[Message])
    steps: list[Step] = field(default_factory=list[Step])
    shown: list[Shown] = field(default_factory=list[Shown])
    reply: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
    # Confirmations the person has not answered yet, by tool call id.
    waiting: dict[str, asyncio.Future[bool]] = field(
        default_factory=dict[str, asyncio.Future[bool]]
    )

    @property
    def caller(self) -> Caller:
        return Caller(self.ask.role, f"assistant for {self.ask.name}")
