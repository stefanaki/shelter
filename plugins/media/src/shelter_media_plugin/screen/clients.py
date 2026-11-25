"""Which screen each client shows: the TV's at the client's address, or a screen of its own for
a web client and, with `allow_any_screen`, for any client."""

import logging
from collections.abc import Awaitable, Callable

from shelter_core import ChannelClient, Connection

from shelter_media_plugin.screen.messages import ScreenAssignment, ScreenHello
from shelter_media_plugin.screen.records import Screen
from shelter_media_plugin.screen.screens import Screens
from shelter_media_plugin.settings import MediaSettings


class Clients:
    """The service's job queue orders its calls. `later` queues a job after a delay;
    `web_grace` is how long a web client's screen outlives its client, so a reload keeps it."""

    def __init__(
        self,
        connection: Connection[MediaSettings],
        screens: Screens,
        *,
        channel: str,
        later: Callable[[float, Callable[[], Awaitable[None]]], None],
        web_grace: float,
    ) -> None:
        self._connection = connection
        self._log: logging.Logger = connection.log
        self._screens = screens
        self._channel = channel
        self._later = later
        self._web_grace = web_grace
        # Clients at no TV's address: a TV may still appear, or report its address later.
        self._strangers: dict[ChannelClient, ScreenHello] = {}

    def sync(self) -> None:
        """The screens follow the TVs; a client whose screen went becomes a stranger."""
        for screen in self._screens.sync():
            self._displace(screen)

    async def retry(self) -> None:
        for client, hello in list(self._strangers.items()):
            if hello.kind == "web":  # a TV took its screen's id: never a TV's itself
                self._attach(self._own(client, hello), client, hello)
                continue
            screen = await self._screens.tv_at(client.address)
            if screen is None and self._connection.settings.allow_any_screen:
                screen = self._own(client, hello)
            if screen is not None and screen.client is None:
                self._attach(screen, client, hello)

    async def hello(self, client: ChannelClient, hello: ScreenHello) -> None:
        if hello.kind == "web":
            self._attach(self._own(client, hello), client, hello)
            return
        screen = await self._screens.tv_at(client.address)
        if screen is None and self._connection.settings.allow_any_screen:
            screen = self._own(client, hello)
        if screen is None:
            self._strangers[client] = hello
            self._log.warning(
                "client %s at %s wants to be a screen, but no TV is at that address (TVs: %s)",
                client.name,
                client.address,
                self._screens.tv_addresses() or "none",
            )
            client.send(self._channel, ScreenAssignment(player=None).model_dump(mode="json"))
            return
        self._attach(screen, client, hello)

    async def closed(self, client: ChannelClient) -> None:
        self._strangers.pop(client, None)
        screen = self._screens.by_client(client)
        if screen is None:
            return
        self._screens.finish(screen)
        self._screens.off(screen)
        if screen.web:
            # Kept through a reload; a closed tab must not stay in the pickers.
            screen.left += 1
            left = screen.left
            self._later(self._web_grace, lambda: self._forget(screen, left))
        await self.retry()  # a client it displaced takes it back

    async def _forget(self, screen: Screen, left: int) -> None:
        back = screen.client is not None or screen.left != left
        if not back and self._screens.holds(screen):
            self._screens.drop(screen)

    def _own(self, client: ChannelClient, hello: ScreenHello) -> Screen:
        owner = client.id if hello.kind == "web" else None
        return self._screens.own(client.name, owner)

    def _attach(self, screen: Screen, client: ChannelClient, hello: ScreenHello) -> None:
        self._strangers.pop(client, None)
        entity_id = self._screens.entity_id(screen)
        if screen.client is not client:
            self._log.info("client %s (%s) is %s", client.name, client.id, entity_id)
            if screen.client is not None:
                self._displace(screen)
        self._screens.finish(screen)  # a fresh page plays nothing
        screen.client, screen.hello = client, hello
        self._screens.show(screen, "idle")
        screen.connected.set()
        client.send(self._channel, ScreenAssignment(player=entity_id).model_dump(mode="json"))

    def _displace(self, screen: Screen) -> None:
        """Its client shows no screen now, and waits for one as a stranger."""
        if screen.client is not None:
            screen.client.send(self._channel, ScreenAssignment(player=None).model_dump(mode="json"))
            self._strangers[screen.client] = screen.hello
            screen.client = None
