"""Who runs an operation."""

from dataclasses import dataclass

from shelter_core import Role as Role


@dataclass(frozen=True, slots=True)
class Caller:
    role: Role
    # For logs: a client's name, "agent", "hub".
    name: str
