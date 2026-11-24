"""What a client is told while the agent works on its request."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, JsonValue

from shelter_agent.records import RunOutcome, StepStatus

type AgentEventKind = Literal["started", "text", "step", "confirm", "show", "done"]


class AgentEvent(BaseModel):
    """One moment of a run. Which fields are set depends on `event`:

    started   session, and `request`: the id the client gave its request
    text      text: the next piece of the reply
    step      call, target, op, args, status; error when it failed
    confirm   call, target, op, args, description: waiting for the person to decide
    show      entities: entity ids to draw in the reply as their cards
    done      outcome, answer (all of the reply), error, input_tokens, output_tokens
    """

    model_config = ConfigDict(frozen=True, json_schema_serialization_defaults_required=True)

    run: str
    event: AgentEventKind
    request: str | None = None
    session: str | None = None
    text: str | None = None
    call: str | None = None
    # None for the agent's own tools.
    target: str | None = None
    op: str | None = None
    args: dict[str, JsonValue] | None = None
    status: StepStatus | None = None
    description: str | None = None
    entities: list[str] | None = None
    outcome: RunOutcome | None = None
    # Not `reply`: a channel message keeps that key for its own use.
    answer: str | None = None
    error: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
