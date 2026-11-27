"""Suggestions for the settings form: the plugs on the LAN, from one short broadcast. No
login, so it answers within the hub's time for a suggestion."""

import logging

from kasa import Discover
from kasa.discover import DiscoveredRaw
from pydantic import BaseModel, ValidationError
from shelter_core.forms import Suggestion, SuggestRequest, SuggestSource

from shelter_tapo.lan import close_all

BROADCAST_SECONDS = 1
LOG = logging.getLogger(__name__)


class _Answer(BaseModel):
    """A device's answer to the broadcast, before any login."""

    device_type: str
    device_model: str
    mac: str
    ip: str


async def plugs(request: SuggestRequest) -> list[Suggestion]:
    answers: list[_Answer] = []

    def seen(raw: DiscoveredRaw) -> None:
        try:
            answers.append(_Answer.model_validate(raw["discovery_response"]["result"]))
        except (KeyError, TypeError, ValidationError) as err:
            LOG.debug("an answer to the broadcast does not read: %s", err)

    devices = await Discover.discover(  # pyright: ignore[reportUnknownMemberType]
        discovery_timeout=BROADCAST_SECONDS, on_discovered_raw=seen
    )
    await close_all(devices.values(), LOG)
    return [
        Suggestion(a.mac.replace("-", ":"), a.device_model, a.ip)
        for a in sorted(answers, key=lambda a: a.ip)
        if a.device_type.endswith("PLUG")
    ]


SUGGEST: dict[str, SuggestSource] = {"plugs": plugs}
