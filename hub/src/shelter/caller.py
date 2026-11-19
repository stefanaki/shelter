"""Who runs an operation."""

from dataclasses import dataclass
from typing import Literal

type Role = Literal["owner", "guest"]


@dataclass(frozen=True, slots=True)
class Caller:
    role: Role
    # For logs: a client's name, "agent", "hub".
    name: str
