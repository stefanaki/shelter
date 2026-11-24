import pytest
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
