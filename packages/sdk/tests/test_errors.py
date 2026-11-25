import pytest
from pydantic import BaseModel, Field, ValidationError, field_validator
from shelter_core import (
    ConfigError,
    ConfirmationRequired,
    ConnectionUnavailable,
    InvalidArguments,
    Issue,
    NotFound,
    OperationFailed,
    OperationTimeout,
    PermissionDenied,
    PluginContractError,
    ShelterError,
    describe_error,
    http_status,
    summarize,
)


@pytest.mark.parametrize(
    ("error", "code", "status"),
    [
        (ShelterError, "error", 500),
        (NotFound, "not_found", 404),
        (InvalidArguments, "invalid_arguments", 400),
        (PermissionDenied, "permission_denied", 403),
        (ConfirmationRequired, "confirmation_required", 409),
        (ConnectionUnavailable, "unavailable", 503),
        (OperationTimeout, "timeout", 504),
        (OperationFailed, "failed", 502),
        (PluginContractError, "plugin_contract", 500),
        (ConfigError, "config", 500),
    ],
)
def test_every_error_has_a_stable_code_and_http_status(
    error: type[ShelterError], code: str, status: int
) -> None:
    assert error.code == code
    assert http_status(error("x")) == status


def test_any_other_error_is_an_internal_one() -> None:
    assert http_status(ValueError("x")) == 500


def test_describe_error_uses_the_message() -> None:
    assert describe_error(NotFound("no entity 'x'")) == "no entity 'x'"


def test_describe_error_falls_back_to_the_type() -> None:
    assert describe_error(TimeoutError()) == "TimeoutError"


def test_invalid_arguments_carry_their_issues() -> None:
    issue = Issue(loc=("outputs", 0), type="value_error", message="no x", ctx={"error": "no x"})
    err = InvalidArguments("settings: outputs.0: no x", issues=[issue])
    assert (str(err), err.issues) == ("settings: outputs.0: no x", (issue,))


def test_invalid_arguments_have_no_issues_by_default() -> None:
    assert InvalidArguments("no entity 'x'").issues == ()


class Inner(BaseModel):
    level: int = Field(ge=0)


class Form(BaseModel):
    name: str
    inner: Inner

    @field_validator("name")
    @classmethod
    def no_spaces(cls, value: str) -> str:
        if " " in value:
            raise ValueError("no spaces")
        return value


def refusal(data: object) -> ValidationError:
    with pytest.raises(ValidationError) as caught:
        Form.model_validate(data)
    return caught.value


def test_summarize_says_where_and_what_for_each_problem() -> None:
    err = refusal({"name": "a b", "inner": {"level": -1}})

    assert summarize(err, "it") == (
        "name: Value error, no spaces; inner.level: Input should be greater than or equal to 0"
    )


def test_summarize_names_a_problem_with_the_whole_value() -> None:
    assert summarize(refusal(3), "the form") == (
        "the form: Input should be a valid dictionary or instance of Form"
    )
