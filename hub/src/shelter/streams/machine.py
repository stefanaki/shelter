"""What the streams plugin asks of the machine: programs on the PATH, the H.264 encoder that
works here, and the addresses WebRTC offers. `Machine` is the command seam tests replace."""

import asyncio
import json
import os
import re
import shutil
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from pydantic import BaseModel, ValidationError

COMMAND_TIMEOUT = 15.0

# H.264 encoders, best first. The first one a one-frame test encode works with is used:
# NVENC on an NVIDIA card, the Raspberry Pi 4's V4L2 hardware encoder, else libx264 (a
# Pi 5 has no hardware H.264 encoder; libx264 ultrafast takes about half of one of its
# cores for a 1280x960 camera at 30 fps).
type Encoder = Literal["h264_nvenc", "h264_v4l2m2m", "libx264"]
NVENC: Encoder = "h264_nvenc"
V4L2M2M: Encoder = "h264_v4l2m2m"
X264: Encoder = "libx264"
HARDWARE: tuple[Encoder, ...] = (NVENC, V4L2M2M)

SKIPPED_INTERFACES = re.compile(r"^(lo|docker|br-|veth|virbr|podman|cni|flannel|vnet)")


class Machine(Protocol):
    def which(self, program: str) -> Path | None:
        """A program by path (`~` allowed), or by name on the hub's PATH."""
        ...

    async def run(self, argv: Sequence[str]) -> tuple[int, bytes]:
        """Run a command to its end, bounded: its exit code and stdout. A program that
        cannot start or does not end in time gives a non-zero code."""
        ...


class LocalMachine:
    def which(self, program: str) -> Path | None:
        found = shutil.which(os.path.expanduser(program))
        return Path(found) if found else None

    async def run(self, argv: Sequence[str]) -> tuple[int, bytes]:
        try:
            proc = await asyncio.create_subprocess_exec(
                *argv,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
        except OSError:
            return 127, b""
        try:
            async with asyncio.timeout(COMMAND_TIMEOUT):
                out, _ = await proc.communicate()
        except TimeoutError:
            return 124, b""
        finally:
            if proc.returncode is None:
                proc.kill()
                await asyncio.shield(proc.wait())
        return proc.returncode or 0, out


async def encoder_works(machine: Machine, encoder: Encoder) -> bool:
    """Whether a one-frame test encode works here (a device, a driver, a free session)."""
    code, _ = await machine.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", "color=s=256x256:d=0.1",
         "-frames:v", "1", "-pix_fmt", "yuv420p", "-c:v", encoder, "-f", "null", "-"]
    )  # fmt: skip
    return code == 0


async def choose_encoder(machine: Machine, wanted: Encoder | Literal["auto"] = "auto") -> Encoder:
    """`auto`: the first hardware encoder that works, else libx264. Otherwise `wanted`."""
    if wanted != "auto":
        return wanted
    for encoder in HARDWARE:
        if await encoder_works(machine, encoder):
            return encoder
    return X264


@dataclass(frozen=True, slots=True)
class Network:
    interfaces: tuple[str, ...]
    addresses: tuple[str, ...]  # their IPv4 addresses


class _Address(BaseModel):
    family: str = ""
    local: str = ""


class _Link(BaseModel):
    ifname: str = ""
    addr_info: list[_Address] = []


async def find_network(machine: Machine, only: Sequence[str] | None = None) -> Network:
    """The interfaces WebRTC offers addresses on: those with an IPv4 address, minus
    loopback, containers and bridges (`only` overrides). Tailscale's is one of them."""
    code, out = await machine.run(["ip", "-j", "-4", "addr", "show", "up"])
    try:
        links = [_Link.model_validate(link) for link in json.loads(out)] if code == 0 else []
    except (ValueError, TypeError, ValidationError):
        links = []
    names: list[str] = []
    addresses: list[str] = []
    for link in links:
        if (only is not None and link.ifname not in only) or (
            only is None and SKIPPED_INTERFACES.match(link.ifname)
        ):
            continue
        ips = [a.local for a in link.addr_info if a.family == "inet" and a.local]
        if ips:
            names.append(link.ifname)
            addresses += ips
    return Network(tuple(names), tuple(addresses))
