"""Reporting what a player watched to Jellyfin, so 'Continue watching' and played marks work.

The screen calls `media.Source.progress()` on each report from the player. Jellyfin wants a
start, progress while playing (at most every `REPORT_EVERY` seconds, and at once on pause or
seek) and a stop.
"""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

from pydantic import JsonValue
from shelter_core import ShelterError, describe_error
from shelter_core.media import PlayState

from shelter_jellyfin.items import ticks
from shelter_jellyfin.server import Report, Server

REPORT_EVERY = 10.0
SEEK_SECONDS = 5.0  # a jump larger than this is a seek, not drift
FORGET_SECONDS = 3600.0  # a session with no news for this long ended without a stop


@dataclass(slots=True)
class _Playback:
    item: str  # Jellyfin item id
    media_source: str
    session: str  # PlaySessionId
    method: str  # DirectPlay | Transcode
    paused: bool
    position: float
    at: float  # when `position` was sampled
    reported: float  # when it was last reported


class Progress:
    def __init__(
        self,
        server: Server,
        log: logging.Logger,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._server = server
        self._log = log
        self._clock = clock
        self._playing: dict[str, _Playback] = {}  # by PlaySessionId

    async def update(
        self, item: str, position: float, state: PlayState, session: str | None
    ) -> None:
        """`item` is a Jellyfin item id; `session` the `Stream.session` the player plays."""
        parts = (session or "").split("|")
        if len(parts) != 3 or not all(parts):
            self._log.debug("no progress report for session %r", session)
            return
        play_session, media_source, method = parts
        now = self._clock()
        before = self._playing.get(play_session)
        if state == "stopped":
            self._playing.pop(play_session, None)
            stopped = _Playback(item, media_source, play_session, method, False, position, now, now)
            await self._send("stopped", stopped)
            return
        paused = state == "paused"
        if before is None or before.item != item:
            self._forget_stale(now)
            started = _Playback(
                item, media_source, play_session, method, paused, position, now, now
            )
            self._playing[play_session] = started
            await self._send("start", started)
            return
        changed = paused != before.paused or _jumped(before, position, now)
        before.paused, before.position, before.at = paused, position, now
        if changed or now - before.reported >= REPORT_EVERY:
            before.reported = now
            await self._send("progress", before)

    def _forget_stale(self, now: float) -> None:
        for key, playback in list(self._playing.items()):
            if now - playback.at > FORGET_SECONDS:
                del self._playing[key]

    async def _send(self, event: Report, p: _Playback) -> None:
        body: dict[str, JsonValue] = {
            "ItemId": p.item,
            "MediaSourceId": p.media_source,
            "PlaySessionId": p.session,
            "PositionTicks": ticks(p.position),
            "IsPaused": p.paused,
            "PlayMethod": p.method,
            "CanSeek": True,
        }
        if event == "progress":
            body["EventName"] = "pause" if p.paused else "timeupdate"
        try:
            await self._server.report(event, body)
        except ShelterError as err:  # a lost report must never break playback
            self._log.warning("progress report (%s) failed: %s", event, describe_error(err))


def _jumped(before: _Playback, position: float, now: float) -> bool:
    expected = before.position + (0.0 if before.paused else now - before.at)
    return abs(position - expected) > SEEK_SECONDS
