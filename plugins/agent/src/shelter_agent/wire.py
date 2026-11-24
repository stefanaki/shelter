"""What clients see of the agent (§7.1): the `chat` channel's messages and the records of its
history operations."""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel
from shelter_core import Role, ShelterError

from shelter_agent.agent import MAX_REQUEST_CHARS
from shelter_agent.events import AgentEvent
from shelter_agent.records import AgentRun, RunOutcome, Session, Shown, Step

CHAT = "chat"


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


def conversation_out(session: Session, client_name: str | None) -> ConversationOut:
    return ConversationOut(**session.model_dump(), client_name=client_name)


class ConversationDetailOut(_Out):
    conversation: ConversationOut
    # The oldest first.
    runs: list[AgentRunOut]


class Reason(_Out):
    """Why the agent is not available: an error's wire code and its message."""

    code: str
    message: str


def reason(err: ShelterError) -> Reason:
    return Reason(code=err.code, message=str(err))


class AgentStatus(_Out):
    """Whether this client may ask, and its conversation so far. Sent when the client opens
    the channel and after `new`."""

    event: Literal["status"] = "status"
    available: bool
    # Why not, when not available.
    reason: Reason | None
    # Owners only.
    model: str | None
    # None until the client's next request starts one.
    session: str | None
    # The oldest first.
    runs: list[AgentRunOut]


class AgentMessage(RootModel[Annotated[AgentStatus | AgentEvent, Field(discriminator="event")]]):
    """A message of the hub on the channel. A `confirm` event is a request: the client
    answers it with a `ConfirmAnswer`."""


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


class CancelMsg(_Request):
    """Stop this client's run: the one named, or whichever runs."""

    do: Literal["cancel"]
    run: str | None = None


class NewMsg(_Request):
    """Start a new conversation: the next request does not see the earlier ones."""

    do: Literal["new"]


class AgentRequest(RootModel[Annotated[AskMsg | CancelMsg | NewMsg, Field(discriminator="do")]]):
    """A message of the client on the channel."""


class ConfirmAnswer(_Request):
    """The client's reply to a `confirm` event: whether the person approves the call."""

    approve: bool
