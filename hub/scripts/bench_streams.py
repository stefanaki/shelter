"""What carrying streams costs the hub's machine: run it there against the running hub.

Plays films through the hub's stream route and watches a camera over its `mse` socket,
while it samples the CPU time of the hub, `tailscaled`, go2rtc and ffmpeg from /proc. It
prints each scenario's share of one core above idle.

    uv run python hub/scripts/bench_streams.py --token <a paired client's token> \\
        --item jellyfin.library:item:<id> --camera webcam.camera \\
        --tls https://<host>.ts.net

A token comes from pairing a client with `want_token` (`POST /api/pair`, then
`shelter clients approve`, then `POST /api/pair/check`); revoke it afterwards.
"""

import argparse
import asyncio
import json
import os
import time
from collections.abc import Coroutine
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import websockets

TICK = os.sysconf("SC_CLK_TCK")
GROUPS: tuple[str, ...] = ("hub", "tailscaled", "go2rtc", "ffmpeg")
CODECS = "avc1.640029,avc1.42E01E,mp4a.40.2,opus"


def _group(command: str) -> str | None:
    program = command.split(" ", 1)[0]
    if "shelter serve" in command:
        return "hub"
    for name in ("tailscaled", "go2rtc", "ffmpeg"):
        if program.endswith(name):
            return name
    return None


def _sample() -> dict[int, tuple[str, int]]:
    """Each watched process: its group and its CPU ticks so far."""
    found: dict[int, tuple[str, int]] = {}
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            command = (proc / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
            stat = (proc / "stat").read_text()
        except OSError:
            continue
        group = _group(command)
        if group is not None:
            fields = stat[stat.rindex(")") + 2 :].split()
            found[int(proc.name)] = (group, int(fields[11]) + int(fields[12]))
    return found


@dataclass
class Sampler:
    first: dict[int, int] = field(default_factory=dict[int, int])
    last: dict[int, tuple[str, int]] = field(default_factory=dict[int, tuple[str, int]])
    started: float = 0.0
    ended: float = 0.0

    async def run(self, stop: asyncio.Event) -> None:
        self.started = time.monotonic()
        while True:
            for pid, (group, ticks) in _sample().items():
                self.first.setdefault(pid, ticks)
                self.last[pid] = (group, ticks)
            if stop.is_set():
                break
            try:
                async with asyncio.timeout(0.5):
                    await stop.wait()
            except TimeoutError:
                pass
        self.ended = time.monotonic()

    def percent(self) -> dict[str, float]:
        """Each group's CPU as a share of one core over the run."""
        used: dict[str, float] = dict.fromkeys(GROUPS, 0.0)
        for pid, (group, ticks) in self.last.items():
            used[group] += (ticks - self.first[pid]) / TICK
        wall = self.ended - self.started
        return {group: 100 * seconds / wall for group, seconds in used.items()}


async def play_film(http: httpx.AsyncClient, url: str, seconds: float, mbit: float | None) -> int:
    """Read `url` as a player would, at `mbit` (None: as fast as it comes). Bytes read."""
    got = 0
    start = time.monotonic()
    while True:
        async with http.stream("GET", url, headers={"Range": "bytes=0-"}) as response:
            response.raise_for_status()
            async for chunk in response.aiter_raw(65536):
                got += len(chunk)
                elapsed = time.monotonic() - start
                if elapsed >= seconds:
                    return got
                if mbit is not None and (ahead := got * 8 / (mbit * 1e6) - elapsed) > 0:
                    await asyncio.sleep(ahead)


async def watch_camera(base: str, token: str, entity: str, seconds: float) -> int:
    url = base.replace("http", "ws", 1) + f"/api/video/{entity}/mse"
    got = 0
    headers = {"Authorization": f"Bearer {token}"}
    async with websockets.connect(url, additional_headers=headers, max_size=None) as ws:
        await ws.send(json.dumps({"type": "mse", "value": CODECS}))
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            try:
                async with asyncio.timeout(left):
                    message = await ws.recv()
            except TimeoutError:
                break
            if isinstance(message, bytes):
                got += len(message)
    return got


@dataclass(frozen=True, slots=True)
class Row:
    name: str
    mbit: float
    cpu: dict[str, float]


async def scenario(name: str, work: list[Coroutine[object, object, int]]) -> Row:
    stop = asyncio.Event()
    sampler = Sampler()
    async with asyncio.TaskGroup() as tasks:
        tasks.create_task(sampler.run(stop))
        started = time.monotonic()
        async with asyncio.TaskGroup() as players:
            running = [players.create_task(w) for w in work]
        wall = time.monotonic() - started
        stop.set()
    moved = sum(t.result() for t in running)
    row = Row(name, moved * 8 / wall / 1e6, sampler.percent())
    cpu = "  ".join(f"{g} {row.cpu[g]:5.1f}%" for g in GROUPS)
    print(f"{name:<40} {row.mbit:7.1f} Mbit/s   {cpu}", flush=True)
    return row


async def idle(seconds: float) -> int:
    await asyncio.sleep(seconds)
    return 0


async def main() -> None:
    parser = argparse.ArgumentParser(description="What carrying streams costs the hub.")
    parser.add_argument("--hub", default="http://127.0.0.1:8080")
    parser.add_argument("--tls", help="the hub's tailnet https URL")
    parser.add_argument("--token", required=True)
    parser.add_argument("--item", required=True, help="<source>:item:<Jellyfin id>")
    parser.add_argument("--camera", help="a video entity, e.g. webcam.camera")
    parser.add_argument("--seconds", type=float, default=30)
    parser.add_argument("--mbit", type=float, default=40, help="a paced film's bitrate")
    args = parser.parse_args()
    hub: str = args.hub
    tls: str | None = args.tls
    token: str = args.token
    camera: str | None = args.camera
    s: float = args.seconds
    mbit: float = args.mbit

    source, jellyfin_id = str(args.item).split(":item:")
    path = f"/api/media/{source}/stream/Videos/{jellyfin_id}/stream?static=true"
    auth = {"Authorization": f"Bearer {token}"}
    rows: list[Row] = []
    async with httpx.AsyncClient(headers=auth, timeout=60) as http:
        rows.append(await scenario("idle", [idle(s / 2)]))
        rows.append(await scenario("film, flat out", [play_film(http, hub + path, s, None)]))
        rows.append(
            await scenario(
                f"2 films at {mbit:g} Mbit/s", [play_film(http, hub + path, s, mbit) for _ in "ab"]
            )
        )
        if tls:
            rows.append(
                await scenario(
                    f"2 films at {mbit:g} Mbit/s, tailnet",
                    [play_film(http, tls + path, s, mbit) for _ in "ab"],
                )
            )
        if camera:
            for n in (1, 3):
                viewers = [watch_camera(hub, token, camera, s) for _ in range(n)]
                rows.append(await scenario(f"camera, {n} viewer(s)", list(viewers)))
            films = [play_film(http, hub + path, s, mbit) for _ in "ab"]
            rows.append(
                await scenario(
                    "2 films and the camera", [*films, watch_camera(hub, token, camera, s)]
                )
            )

    print("\nAbove idle, as a share of one core:")
    base = rows[0].cpu
    for row in rows[1:]:
        above = sum(max(row.cpu[g] - base[g], 0) for g in GROUPS)
        print(f"{row.name:<40} {above:5.1f}%")


if __name__ == "__main__":
    asyncio.run(main())
