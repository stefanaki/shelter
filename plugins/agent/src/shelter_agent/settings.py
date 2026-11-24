"""The assistant's settings: the model it talks to, and the limits of what it does."""

from typing import Annotated

from pydantic import Field
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Group, Unit

LIMITS = Group("Limits", collapsed=True)


class AgentSettings(Settings):
    base_url: str = Field(
        default="https://openrouter.ai/api/v1",
        title="Endpoint",
        description="The base URL of an OpenAI-compatible chat completions API",
    )
    model: str = Field(default="", description="The model's id at that endpoint")
    api_key: Secret[str] | None = Field(default=None, title="API key")
    cache: Annotated[bool, ADVANCED] = Field(
        default=True,
        title="Prompt cache marks",
        description="Off for an endpoint that refuses cache_control",
    )
    guests: bool = Field(
        default=False,
        title="Guests may ask",
        description="Each request costs money at the endpoint",
    )
    max_rounds: Annotated[int, LIMITS] = Field(
        default=8,
        ge=1,
        le=30,
        title="Rounds per request",
        description="Model calls for one request",
    )
    max_tokens: Annotated[int, LIMITS] = Field(default=1024, ge=64, title="Tokens per reply")
    # A runaway guard; money limits live at the provider.
    daily_runs: Annotated[int, LIMITS] = Field(default=300, ge=1, title="Requests per day")
    session_idle_minutes: Annotated[float, Unit("min"), LIMITS] = Field(
        default=30.0,
        gt=0,
        title="Conversation ends after",
        description="Without a request, the next one starts a new conversation",
    )
    keep_days: Annotated[int, Unit("days"), LIMITS] = Field(
        default=30, ge=1, title="Keep history for"
    )
