from collections.abc import Mapping

import pytest
from shelter_core import Connection, OAuth, Plugin, PluginContractError, Settings


class Account(Connection[Settings], OAuth):
    """A typed implementation: pyright checks both methods against `OAuth`."""

    async def start(self) -> None: ...

    async def oauth_start(self, redirect_uri: str, state: str) -> str:
        return f"https://provider/authorize?state={state}&redirect_uri={redirect_uri}"

    async def oauth_finish(self, redirect_uri: str, params: Mapping[str, str]) -> None: ...


def test_an_implementation_loads_with_no_operations() -> None:
    assert dict(Plugin("account", "Account", Account).operations) == {}


def test_a_missing_method_is_refused() -> None:
    class Half(Connection[Settings], OAuth):
        async def start(self) -> None: ...

        async def oauth_start(self, redirect_uri: str, state: str) -> str:
            return ""

    with pytest.raises(PluginContractError, match="oauth_finish"):
        Plugin("half", "Half", Half)
