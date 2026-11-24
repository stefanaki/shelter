"""The agent connection's settings: v2's `[llm]` and `[agent]` tables (V10), and their form."""

import pytest
from pydantic import JsonValue, ValidationError
from shelter.forms import form_of
from shelter_agent.settings import AgentSettings
from shelter_core.form_spec import NumberNode, ObjectNode, SecretNode


def test_the_defaults_are_v2_s() -> None:
    settings = AgentSettings()

    assert settings.base_url == "https://openrouter.ai/api/v1"
    assert settings.model == ""
    assert settings.api_key is None
    assert settings.cache is True
    assert settings.guests is False
    assert (settings.max_rounds, settings.max_tokens, settings.daily_runs) == (8, 1024, 300)
    assert (settings.session_idle_minutes, settings.keep_days) == (30.0, 30)


def test_the_api_key_stays_secret() -> None:
    settings = AgentSettings.model_validate({"model": "some/model", "api_key": "sk-123"})

    assert settings.api_key is not None
    assert settings.api_key.get_secret_value() == "sk-123"
    assert "sk-123" not in repr(settings)
    assert "api_key" not in settings.public().values
    assert settings.public().secrets_set == {"api_key"}
    assert settings.stored()["api_key"] == "sk-123"


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("max_rounds", 99),
        ("max_rounds", 0),
        ("max_tokens", 10),
        ("daily_runs", 0),
        ("session_idle_minutes", 0),
        ("keep_days", 0),
        ("prompt", "be nice"),
    ],
)
def test_a_value_out_of_bounds_or_unknown_is_refused(field: str, value: JsonValue) -> None:
    with pytest.raises(ValidationError, match=field):
        AgentSettings.model_validate({field: value})


def json_nodes(value: JsonValue, path: str = "form") -> list[str]:
    """Where a form falls back to JSON, as dotted paths."""
    if isinstance(value, dict):
        own = [path] if value.get("kind") == "json" else []
        return own + [found for k, v in value.items() for found in json_nodes(v, f"{path}.{k}")]
    if isinstance(value, list):
        return [found for i, v in enumerate(value) for found in json_nodes(v, f"{path}.{i}")]
    return []


def test_the_settings_compile_to_a_form_without_json() -> None:
    form = form_of(AgentSettings)
    assert json_nodes(form.model_dump(mode="json")) == []

    assert isinstance(form.root, ObjectNode)
    slots = {slot.name: slot for slot in form.root.fields}
    assert isinstance(slots["api_key"].node, SecretNode)
    rounds = slots["max_rounds"].node
    assert isinstance(rounds, NumberNode)
    assert (rounds.minimum, rounds.maximum) == (1, 30)
    assert slots["max_rounds"].group is not None
    assert slots["max_rounds"].group.title == "Limits"
