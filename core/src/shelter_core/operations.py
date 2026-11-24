"""Operations: `@action` and `@query` mark the methods that clients and the agent may call."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal

from shelter_core.errors import PluginContractError

type OperationFn = Callable[..., Awaitable[object]]

_META_ATTR = "__shelter_operation__"


@dataclass(frozen=True, slots=True)
class OperationMeta:
    """What `@action` and `@query` declare. See `action` for the fields."""

    kind: Literal["action", "query"]
    description: str
    guests: bool = False
    confirm: bool = False
    timeout: float = 10.0
    agent: bool = True
    ui: bool = True
    setup: bool = False

    def __post_init__(self) -> None:
        if self.timeout <= 0:
            raise PluginContractError(f"timeout must be positive, not {self.timeout}")
        if self.setup and self.guests:
            raise PluginContractError("a setup action is owner-only: it takes no guests")
        if self.setup and self.agent:
            raise PluginContractError("a setup action is not an agent tool")
        if self.setup and self.ui:
            raise PluginContractError("a setup action is not an automation step")
        if self.setup and self.confirm:
            raise PluginContractError("a setup action is a button: it asks no confirmation")


def action[F: OperationFn](
    description: str,
    *,
    guests: bool = False,
    confirm: bool = False,
    timeout: float = 10.0,
    agent: bool | None = None,
    ui: bool | None = None,
    setup: bool = False,
) -> Callable[[F], F]:
    """Declare an operation that changes something.

    `description` is written for the model. `guests`: guests may call it (on entities they
    see). `confirm`: refused without a person's approval. `agent`: an agent tool. `ui`: shown
    in the automation editor's list of steps. `setup`: a button on its connection in the
    Connections screen, owner-only; by default it is neither an agent tool nor a step. A
    setup action asks no confirmation, takes no required argument and returns `OpenUrl` or
    `None`.
    """
    is_tool = not setup if agent is None else agent
    is_step = not setup if ui is None else ui
    return _mark(
        OperationMeta("action", description, guests, confirm, timeout, is_tool, is_step, setup)
    )


def query[F: OperationFn](
    description: str,
    *,
    guests: bool = False,
    confirm: bool = False,
    timeout: float = 10.0,
    agent: bool = False,
    ui: bool = True,
) -> Callable[[F], F]:
    """Declare an operation that reads something.

    The fields are those of `action`; a query is not an agent tool unless `agent=True`.
    """
    return _mark(OperationMeta("query", description, guests, confirm, timeout, agent, ui))


def _mark[F: OperationFn](meta: OperationMeta) -> Callable[[F], F]:
    def mark(fn: F) -> F:
        setattr(fn, _META_ATTR, meta)
        return fn

    return mark


def operation_meta(fn: object) -> OperationMeta | None:
    """The metadata `@action` or `@query` put on `fn`, if any."""
    meta = getattr(fn, _META_ATTR, None)
    return meta if isinstance(meta, OperationMeta) else None
