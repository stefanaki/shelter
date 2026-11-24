from typing import ClassVar, Unpack

from pydantic import BaseModel, ConfigDict

from shelter_core.type_ids import type_id


class Event(BaseModel):
    """Base class of something that happens to an entity, such as a button press. An entity
    class declares the events it emits.

    Class keywords, as an entity class has: `package` and `type_name`.
    """

    model_config: ClassVar[ConfigDict] = ConfigDict(frozen=True, extra="forbid")

    type_id: ClassVar[str]

    def __init_subclass__(
        cls,
        *,
        package: str | None = None,
        type_name: str | None = None,
        **kwargs: Unpack[ConfigDict],
    ) -> None:
        super().__init_subclass__(**kwargs)
        cls.type_id = type_id(cls, package=package, type_name=type_name)
