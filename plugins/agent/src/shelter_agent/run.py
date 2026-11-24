"""A request to the agent, the client that asked it, and the run that handles it while it
is in progress."""

from dataclasses import dataclass, field
from typing import Protocol

from shelter_core import Caller, Role

from shelter_agent.events import AgentEvent
from shelter_agent.messages import Message
from shelter_agent.records import Fact, Shown, Step
from shelter_agent.tools import Toolset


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

    @property
    def caller(self) -> Caller:
        """Who the run's operations are called as: the asking client."""
        return Caller(self.role, f"assistant for {self.name}", self.client)


class Relay(Protocol):
    """The asking client, as a run reaches it: the agent's channel implements it."""

    def emit(self, event: AgentEvent) -> None:
        """Called on the event loop for each event, so it must be cheap."""
        ...

    async def confirm(self, event: AgentEvent) -> bool:
        """Show the person the call of a `confirm` event and return their answer: True
        when they approve it. The run bounds the wait."""
        ...


@dataclass(slots=True)
class Run:
    """A run in progress."""

    id: str
    ask: Ask
    relay: Relay
    toolset: Toolset
    started: float
    session: str = ""
    # None for a guest: facts are an owner's.
    facts: list[Fact] | None = None
    # What the run added to the conversation.
    messages: list[Message] = field(default_factory=list[Message])
    steps: list[Step] = field(default_factory=list[Step])
    shown: list[Shown] = field(default_factory=list[Shown])
    reply: str = ""
    input_tokens: int = 0
    output_tokens: int = 0
