"""The fixtures of the tapo tests: the LAN, and a real hub on it."""

from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from assembled import hub_paths, make_hub
from kasa import Discover
from shelter.hub import Hub
from tapo_home import Home, recording


@pytest.fixture
def home(monkeypatch: pytest.MonkeyPatch) -> Home:
    home = Home()
    monkeypatch.setattr(Discover, "discover", home.discover)
    monkeypatch.setattr(Discover, "discover_single", home.discover_single)
    return home


@pytest.fixture
async def hub(tmp_path: Path, home: Home) -> AsyncIterator[Hub]:
    hub = make_hub(hub_paths(tmp_path), [recording(home)])
    async with hub.running():
        yield hub
