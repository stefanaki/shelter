"""The one error hierarchy. The kernel maps each `code` to the wire in one place."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import ClassVar

from pydantic import JsonValue


def describe_error(err: BaseException) -> str:
    # Some errors have no message: httpx's ConnectTimeout, for one.
    return str(err) or type(err).__name__


class ShelterError(Exception):
    """`code` is stable and safe to show to clients."""

    code: ClassVar[str] = "error"


class NotFound(ShelterError):
    code = "not_found"


@dataclass(frozen=True, slots=True)
class Issue:
    """One problem with one value, as pydantic reports it, so a form shows it on its field.
    `loc` is empty for the value as a whole; `type` and `ctx` are pydantic's
    (`string_too_short`, `{"min_length": 3}`)."""

    loc: tuple[str | int, ...]
    type: str
    message: str
    ctx: Mapping[str, JsonValue]


class InvalidArguments(ShelterError):
    code = "invalid_arguments"

    def __init__(self, message: str, issues: Sequence[Issue] = ()) -> None:
        super().__init__(message)
        self.issues: tuple[Issue, ...] = tuple(issues)


class PermissionDenied(ShelterError):
    code = "permission_denied"


class ConfirmationRequired(ShelterError):
    """The operation needs a person's approval and the call has none."""

    code = "confirmation_required"


class ConnectionUnavailable(ShelterError):
    """The connection that owns the target is not running."""

    code = "unavailable"


class OperationTimeout(ShelterError):
    code = "timeout"


class OperationFailed(ShelterError):
    code = "failed"


class PluginContractError(ShelterError):
    """A plugin breaks a rule of the SDK."""

    code = "plugin_contract"


class ConfigError(ShelterError):
    """The hub's `config.toml` cannot be used, so the hub does not start."""

    code = "config"
