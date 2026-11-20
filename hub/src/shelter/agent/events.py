"""What a client is told while the agent works on its request."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, JsonValue

from shelter.agent.records import Outcome, StepStatus

type EventKind = Literal["started", "text", "step", "confirm", "show", "done"]


class AgentEvent(BaseModel):
    """One moment of a run. Which fields are set depends on `event`:

    started   session, and `request`: the id the client gave its request
    text      text: the next piece of the reply
    step      call, operation, args, status; error when it failed
    confirm   call, operation, args, description: waiting for the person to decide
    show      entities: entity ids to draw in the reply as their cards
    done      outcome, reply (all of its text), error, input_tokens, output_tokens
    """

    model_config = ConfigDict(frozen=True)

    run: str
    event: EventKind
    request: str | None = None
    session: str | None = None
    text: str | None = None
    call: str | None = None
    operation: str | None = None
    args: dict[str, JsonValue] | None = None
    status: StepStatus | None = None
    description: str | None = None
    entities: list[str] | None = None
    outcome: Outcome | None = None
    reply: str | None = None
    error: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
