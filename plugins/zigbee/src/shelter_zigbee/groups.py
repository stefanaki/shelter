import logging
from collections.abc import Callable
from typing import ClassVar, Protocol

from pydantic import BaseModel, ConfigDict, Field, JsonValue, TypeAdapter, ValidationError


class Member(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    ieee_address: str
    endpoint: int | None = None


class GroupDescription(BaseModel):
    """One group of `bridge/groups`."""

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="ignore")

    id: int
    friendly_name: str
    members: list[Member] = Field(default_factory=list[Member])


class GroupEntity(Protocol):
    """What a group's entity does for `Groups`; the connection makes it."""

    description: GroupDescription

    @property
    def local_id(self) -> str: ...

    def refresh(self) -> None: ...


_ITEMS = TypeAdapter(list[JsonValue])


def group_local_id(group_id: int) -> str:
    return f"group-{group_id}"


def read_groups(payload: bytes, log: logging.Logger) -> list[GroupDescription]:
    """A group that does not read is logged and left out, so it does not hide the others."""
    try:
        items = _ITEMS.validate_json(payload)
    except ValidationError as err:
        log.warning("bridge/groups does not read: %s", err)
        return []
    found: list[GroupDescription] = []
    for item in items:
        try:
            found.append(GroupDescription.model_validate(item))
        except ValidationError as err:
            log.warning("a group in bridge/groups does not read: %s", err)
    return found


class Groups:
    def __init__(
        self,
        *,
        make: Callable[[GroupDescription], GroupEntity],
        remove: Callable[[str], None],
        log: logging.Logger,
    ) -> None:
        """`make` adds a group's entity and gives it; `remove` takes a local id."""
        self._make = make
        self._remove = remove
        self._log = log
        self._entities: dict[int, GroupEntity] = {}

    def get(self, local_id: str) -> GroupEntity | None:
        return next((e for e in self._entities.values() if e.local_id == local_id), None)

    def descriptions(self) -> list[GroupDescription]:
        return [entity.description for entity in self._entities.values()]

    def described(self, payload: bytes) -> None:
        """A `bridge/groups` message: every group there is."""
        found = {g.id: g for g in read_groups(payload, self._log)}
        for group_id in [i for i in self._entities if i not in found]:
            self._remove(self._entities.pop(group_id).local_id)
        for group_id, description in found.items():
            entity = self._entities.get(group_id)
            if entity is not None and entity.description.friendly_name != description.friendly_name:
                # An entity's name is fixed: a renamed group comes back as a new entity of
                # the same id.
                self._remove(self._entities.pop(group_id).local_id)
                entity = None
            if entity is None:
                entity = self._make(description)
                self._entities[group_id] = entity
            entity.description = description
            entity.refresh()

    def refresh(self) -> None:
        """A member may have changed."""
        for entity in self._entities.values():
            entity.refresh()
