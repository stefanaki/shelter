"""Connection: one running use of a plugin."""

from abc import ABC
from typing import Generic, TypeVar

from shelter_core.settings import Settings

# Covariant, so a `type[Connection[TapoSettings]]` is a `type[Connection[Settings]]`.
S = TypeVar("S", bound=Settings, covariant=True)


class Connection(ABC, Generic[S]):  # noqa: UP046 (PEP 695 syntax cannot declare variance)
    """Base class of a plugin's connection: `class Tapo(Connection[TapoSettings])`. Its
    `@action` and `@query` methods are the operations `<plugin id>.<method>`."""
