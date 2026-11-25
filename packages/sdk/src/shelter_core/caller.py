"""Who calls an operation or fetches a route."""

from dataclasses import dataclass
from typing import Literal

type Role = Literal["owner", "guest"]


@dataclass(frozen=True, slots=True)
class Caller:
    role: Role
    # For logs: a client's name, "assistant for Phone", a connection's id.
    name: str
    # The paired client it acts for; None for the hub and its connections.
    client: str | None = None
