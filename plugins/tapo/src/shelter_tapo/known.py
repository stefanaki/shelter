"""The devices a connection has seen, kept in its store so a missing one keeps its entity."""

import logging
from typing import Literal

from pydantic import BaseModel, TypeAdapter, ValidationError
from shelter_core import Store

STORE_KEY = "devices"

type Kind = Literal["light", "plug"]


class KnownDevice(BaseModel):
    """A device this connection has seen, as the store keeps it."""

    mac: str
    name: str
    model: str
    kind: Kind


_KNOWN = TypeAdapter(dict[str, KnownDevice])


async def load_known(store: Store, log: logging.Logger) -> dict[str, KnownDevice]:
    """The devices seen before, by local id."""
    stored = await store.get(STORE_KEY)
    if stored is None:
        return {}
    try:
        return _KNOWN.validate_python(stored)
    except ValidationError as err:
        log.warning("forgetting the stored devices, they do not read: %s", err)
        return {}


async def save_known(store: Store, known: dict[str, KnownDevice]) -> None:
    await store.set(STORE_KEY, _KNOWN.dump_python(known, mode="json"))
