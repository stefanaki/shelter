"""What clients see of the agent (§5.4, §5.8): the `agent` channel's messages and the
records of its operations."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from shelter_core import Role

from shelter.agent.agent import MAX_REQUEST_CHARS
from shelter.agent.events import AgentEvent
from shelter.agent.records import AgentRun, Conversation, RunOutcome, Shown, Step
from shelter.wire import ErrorOut

AGENT_CHANNEL = "agent"


class _Out(BaseModel):
    model_config = ConfigDict(
        extra="forbid", frozen=True, json_schema_serialization_defaults_required=True
    )


class AgentRunOut(_Out):
    """A saved run, without the messages the model read."""

    id: str
    session: str
    client: str
    role: Role
    model: str
    started_at: float
    duration: float
    outcome: RunOutcome
    error: str
    spoken: bool
    request: str
    reply: str
    steps: list[Step]
    shown: list[Shown]
    input_tokens: int
    output_tokens: int


def run_out(run: AgentRun) -> AgentRunOut:
    return AgentRunOut.model_validate(run.model_dump(exclude={"messages"}))


class ConversationOut(_Out):
    id: str
    client: str
    # None once the client is unpaired.
    client_name: str | None
    created_at: float
    last_at: float
    # Its first request.
    title: str
    runs: int


def conversation_out(conversation: Conversation, client_name: str | None) -> ConversationOut:
    return ConversationOut(**conversation.model_dump(), client_name=client_name)


class ConversationDetailOut(_Out):
    conversation: ConversationOut
    # The oldest first.
    runs: list[AgentRunOut]


class AgentStatus(_Out):
    """Whether this client may ask, and its conversation so far. Sent when the client opens
    the channel and after `new`."""

    event: Literal["status"] = "status"
    available: bool
    # Why not, when not available.
    reason: ErrorOut | None
    # Owners only.
    model: str | None
    # None until the client's next request starts one.
    session: str | None
    # The oldest first.
    runs: list[AgentRunOut]


type AgentNotice = AgentStatus | AgentEvent


# -- client → hub --


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class AskMsg(_Request):
    """Ask the agent. The run's events come back on the channel; a refused request gets
    one `done` with an empty `run`, outcome `error` and this `request`."""

    do: Literal["ask"]
    text: str = Field(max_length=MAX_REQUEST_CHARS)
    # The client's id for the request, echoed in `started`.
    request: str | None = Field(default=None, max_length=64)
    # The person said it.
    spoken: bool = False
    # The reply will be read out.
    aloud: bool = False


class DecideMsg(_Request):
    """Answer a `confirm` event of this client's run."""

    do: Literal["decide"]
    run: str
    call: str
    approve: bool


class CancelMsg(_Request):
    """Stop this client's run: the one named, or whichever runs."""

    do: Literal["cancel"]
    run: str | None = None


class NewMsg(_Request):
    """Start a new conversation: the next request does not see the earlier ones."""

    do: Literal["new"]


type AgentRequest = AskMsg | DecideMsg | CancelMsg | NewMsg

AgentRequests: TypeAdapter[AgentRequest] = TypeAdapter(
    Annotated[AgentRequest, Field(discriminator="do")]
)
