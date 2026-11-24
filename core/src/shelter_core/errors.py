"""The one error hierarchy. Each error class carries its wire `code` and its HTTP status."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import ClassVar

from pydantic import JsonValue, ValidationError


def describe_error(err: BaseException) -> str:
    # Some errors have no message: httpx's ConnectTimeout, for one.
    return str(err) or type(err).__name__


def summarize(err: ValidationError, whole: str) -> str:
    """`where: what` for each problem, joined by `; `. `whole` names a problem with the
    value as a whole."""
    parts: list[str] = []
    for error in err.errors():
        where = ".".join(str(part) for part in error["loc"]) or whole
        parts.append(f"{where}: {error['msg']}")
    return "; ".join(parts)


def http_status(err: BaseException) -> int:
    """The HTTP status for `err`: its class's, or 500 for an error outside the hierarchy."""
    return err.status if isinstance(err, ShelterError) else 500


class ShelterError(Exception):
    """`code` is stable and safe to show to clients; `status` is its HTTP status."""

    code: ClassVar[str] = "error"
    status: ClassVar[int] = 500


class NotFound(ShelterError):
    code = "not_found"
    status = 404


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
    status = 400

    def __init__(self, message: str, issues: Sequence[Issue] = ()) -> None:
        super().__init__(message)
        self.issues: tuple[Issue, ...] = tuple(issues)


class PermissionDenied(ShelterError):
    code = "permission_denied"
    status = 403


class ConfirmationRequired(ShelterError):
    """The operation needs a person's approval and the call has none."""

    code = "confirmation_required"
    status = 409


class ConnectionUnavailable(ShelterError):
    """The connection that owns the target is not running."""

    code = "unavailable"
    status = 503


class OperationTimeout(ShelterError):
    code = "timeout"
    status = 504


class OperationFailed(ShelterError):
    code = "failed"
    status = 502


class PluginContractError(ShelterError):
    """A plugin breaks a rule of the SDK."""

    code = "plugin_contract"


class ConfigError(ShelterError):
    """The hub's `config.toml` cannot be used, so the hub does not start."""

    code = "config"
