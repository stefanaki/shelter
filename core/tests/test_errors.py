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
)


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (ShelterError, "error"),
        (NotFound, "not_found"),
        (InvalidArguments, "invalid_arguments"),
        (PermissionDenied, "permission_denied"),
        (ConfirmationRequired, "confirmation_required"),
        (ConnectionUnavailable, "unavailable"),
        (OperationTimeout, "timeout"),
        (OperationFailed, "failed"),
        (PluginContractError, "plugin_contract"),
        (ConfigError, "config"),
    ],
)
def test_every_error_has_a_stable_code(error: type[ShelterError], code: str) -> None:
    assert error.code == code
    assert issubclass(error, ShelterError)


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
