"""The TV entity, `lgtv.tv`: power (Wake-on-LAN to turn on), apps, inputs, the remote and
toasts."""

import asyncio
import contextlib
from collections.abc import Callable, Generator
from typing import Annotated, Any, cast

from aiowebostv.exceptions import WebOsTvError
from pydantic import Field
from shelter_core import (
    InvalidArguments,
    OneOf,
    OperationFailed,
    Percent,
    Value,
    describe_error,
)
from shelter_media.tv import Command, Message, Tv, TvState

from shelter_lgtv.driver import NotConnected, WebOsDriver
from shelter_lgtv.remote import BUTTONS

WAKE_WAIT_SECONDS = 3.0


class LgTvFeatures(Value):
    wake: bool = Field(description="Wake-on-LAN turns it on (its MAC address is set up)")


class LgTvState(TvState):
    devmode_hours_left: float | None = Field(
        default=None, description="Hours until Developer Mode expires; None: not renewed yet"
    )
    features: LgTvFeatures


def tv_error(err: WebOsTvError) -> str:
    """What the TV said, e.g. "500 Application error", not the whole response."""
    response = err.args[0] if err.args else None
    if isinstance(response, dict):
        said = cast(dict[str, Any], response).get("error")
        if said:
            return str(said)
    return describe_error(err)


class Television(Tv[LgTvState], type_name="tv"):
    def __init__(
        self, local_id: str, name: str, driver: WebOsDriver, reconnect: Callable[[], None]
    ) -> None:
        super().__init__(local_id, name=name)
        self._driver = driver
        self._reconnect = reconnect
        # Set while the TV reports it is on: `power` waits for it after a wake.
        self._on = asyncio.Event()

    def show(self, state: LgTvState) -> None:
        self.state = state
        if state.on:
            self._on.set()
        else:
            self._on.clear()

    def _is_on(self) -> bool:
        return self._driver.connected and self._driver.snapshot().on

    @contextlib.contextmanager
    def _command(self, what: str) -> Generator[None]:
        """The TV's own errors as a plain message, e.g. "500 Application error"."""
        if not self._is_on():
            raise OperationFailed("the TV is off")
        try:
            yield
        except NotConnected:
            raise OperationFailed("the TV is off") from None
        except WebOsTvError as err:
            raise OperationFailed(f"the TV didn't {what}: {tv_error(err)}") from None

    async def power(self, on: bool) -> None:
        if not on:
            if self._is_on():
                with self._command("turn off"):
                    await self._driver.power_off()
            return
        while not self._is_on():
            if not (self._driver.connected or self._driver.wakes):
                raise OperationFailed("the TV is off and no MAC address is set up for Wake-on-LAN")
            self._on.clear()
            if self._driver.connected:  # Active Standby: the TV still answers
                with contextlib.suppress(Exception):
                    await self._driver.power_on()
            if self._driver.wakes:
                await self._driver.wake()
            self._reconnect()
            with contextlib.suppress(TimeoutError):
                async with asyncio.timeout(WAKE_WAIT_SECONDS):
                    await self._on.wait()

    async def open(
        self,
        app: Annotated[str, OneOf("apps")] | None = None,
        input: Annotated[str, OneOf("inputs")] | None = None,
    ) -> None:
        if app is not None and input is None:
            with self._command(f"open {app}"):
                await self._driver.launch(app)
        elif input is not None and app is None:
            with self._command(f"switch to {input}"):
                await self._driver.set_input(input)
        else:
            raise InvalidArguments("give exactly one of app or input")

    async def remote(self, command: Command | None = None, volume: Percent | None = None) -> None:
        if (command is None) == (volume is None):
            raise InvalidArguments("give exactly one of command or volume")
        with self._command(f"press {command}" if command else "set the volume"):
            match command:
                case None:
                    assert volume is not None
                    await self._driver.set_volume(volume)
                case "volume_up" | "volume_down":
                    await self._driver.volume_step(command == "volume_up")
                case "mute" | "unmute":
                    await self._driver.set_mute(command == "mute")
                case "channel_up" | "channel_down":
                    await self._driver.channel_step(command == "channel_up")
                case _:
                    await self._driver.button(BUTTONS[command])

    async def toast(self, message: Message) -> None:
        with self._command("show the message"):
            await self._driver.toast(message)
