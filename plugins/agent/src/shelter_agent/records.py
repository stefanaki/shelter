"""What the agent keeps: each run, the conversations they form, remembered facts."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, JsonValue
from shelter_core import Role

from shelter_agent.messages import Message

type RunOutcome = Literal["ok", "limit", "cancelled", "error"]
type StepStatus = Literal["running", "ok", "failed", "denied"]


class _Record(BaseModel):
    # Defaults required in the schema: clients get every field.
    model_config = ConfigDict(frozen=True, json_schema_serialization_defaults_required=True)


class Step(_Record):
    """One tool call of a run."""

    call: str = Field(description="The model's id for the tool call")
    target: str | None = Field(
        default=None, description="The entity or connection; None for the agent's own tools"
    )
    op: str = Field(description="The operation id, or the name of the agent's own tool")
    args: dict[str, JsonValue] = Field(default_factory=dict[str, JsonValue])
    status: StepStatus
    error: str | None = None
    result: str | None = Field(default=None, description="As the model read it")
    duration: float = Field(default=0.0, description="Seconds")


class Shown(_Record):
    """Entities the agent put in its reply, drawn as their cards."""

    entities: list[str]


class AgentRun(_Record):
    """One request to the agent and everything it did."""

    id: str
    session: str
    client: str
    role: Role
    model: str
    started_at: float
    duration: float = Field(description="Seconds")
    outcome: RunOutcome
    error: str = ""
    spoken: bool = False
    request: str
    reply: str = ""
    messages: list[Message] = Field(
        default_factory=list[Message],
        description="What the run added to the conversation, for the next request",
    )
    steps: list[Step] = Field(default_factory=list[Step])
    shown: list[Shown] = Field(default_factory=list[Shown])
    input_tokens: int = 0
    output_tokens: int = 0


class Session(_Record):
    """A client's conversation with the agent; listed once it has a run."""

    id: str
    client: str
    created_at: float
    last_at: float
    title: str = Field(default="", description="Its first request")
    runs: int = 0


class Fact(_Record):
    """Something an owner asked the agent to keep in mind. Hub-wide."""

    id: str
    text: str
    created_at: float
    run: str | None = Field(default=None, description="The run that remembered it")
