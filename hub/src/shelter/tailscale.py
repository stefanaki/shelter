"""`tailscale serve`: the hub on this machine's tailnet https URL, for owners' phones."""

from pydantic import BaseModel, Field, ValidationError
from shelter_core import OperationFailed

from shelter.processes import CommandResult, CommandRunner


class _Self(BaseModel):
    dns_name: str = Field(default="", alias="DNSName")


class _Status(BaseModel):
    """The part of `tailscale status --json` read here."""

    machine: _Self = Field(default_factory=_Self, alias="Self")


async def serve(run: CommandRunner, port: int) -> str:
    """Proxy this machine's tailnet https URL to the hub on `port`; returns the URL.
    `--bg` makes tailscaled keep the setting across reboots."""
    result = await run(["tailscale", "serve", "--bg", str(port)], {})
    if result.code != 0:
        problem = _why(result)
        if "denied" in problem.lower() and "operator" not in problem:
            problem += "\nLet your user change it: sudo tailscale set --operator=$USER"
        raise OperationFailed(problem)
    return await url(run)


async def url(run: CommandRunner) -> str:
    result = await run(["tailscale", "status", "--json"], {})
    if result.code != 0:
        raise OperationFailed(_why(result))
    try:
        status = _Status.model_validate_json(result.out)
    except ValidationError:
        raise OperationFailed("tailscale status gave no JSON") from None
    name = status.machine.dns_name.rstrip(".")
    if not name:
        raise OperationFailed("tailscale gives this machine no DNS name (is MagicDNS off?)")
    return f"https://{name}"


def _why(result: CommandResult) -> str:
    return (result.err or result.out).strip() or f"tailscale: exit code {result.code}"
