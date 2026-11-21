"""The `screen` channel's handler: each message becomes a job for the connection's queue."""

import logging
from collections.abc import Awaitable, Callable

from pydantic import ValidationError
from shelter_core import Body, ChannelClient

from shelter.screen.messages import CHANNEL, Hello, Report
from shelter.screen.screens import Screens

type Job = Callable[[], Awaitable[None]]


class Handler:
    """The `screen` channel of every client."""

    def __init__(self, screens: Screens, put: Callable[[Job], None], log: logging.Logger) -> None:
        self._screens = screens
        self._put = put
        self._log = log

    def opened(self, client: ChannelClient, hello: Body) -> None:
        try:
            parsed = Hello.model_validate(hello)
        except ValidationError as err:
            self._log.warning("bad screen hello from %s: %s", client.name, err)
            client.send(CHANNEL, {"player": None})
            return
        self._put(lambda: self._screens.hello(client, parsed))

    def message(self, client: ChannelClient, msg: Body) -> None:
        try:
            report = Report.model_validate(msg)
        except ValidationError as err:
            self._log.warning("bad screen report from %s: %s", client.name, err)
            return
        self._put(lambda: self._screens.report(client, report))

    def closed(self, client: ChannelClient) -> None:
        self._put(lambda: self._screens.closed(client))
