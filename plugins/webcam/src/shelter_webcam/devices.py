"""Finding cameras on this machine: their stable names, their formats, their microphones.

A camera is named by the USB port it is plugged into (`/dev/v4l/by-path/…-video-index0`),
which survives reboots and other cameras coming and going, unlike `/dev/videoN`. Its
microphone is the ALSA card on the same USB device, so the right sound goes with the right
picture.
"""

import asyncio
import contextlib
import os
import re
from dataclasses import dataclass
from pathlib import Path

PROBE_TIMEOUT = 10.0


@dataclass(frozen=True, slots=True)
class Camera:
    path: str  # /dev/v4l/by-path/…-video-index0
    name: str  # what the camera calls itself, e.g. "C270 HD WEBCAM"
    port: str  # e.g. "USB 5.2"

    @property
    def label(self) -> str:
        return f"{self.name} ({self.port})"


@dataclass(frozen=True, slots=True)
class Microphone:
    device: str  # ALSA, e.g. hw:CARD=WEBCAM
    channels: int


@dataclass(frozen=True, slots=True)
class Machine:
    """Where the kernel lists cameras and sound cards, and the program that asks a camera
    what it sends. Tests point it at a tree and a program of their own."""

    by_path: Path = Path("/dev/v4l/by-path")
    sys_v4l: Path = Path("/sys/class/video4linux")
    proc_asound: Path = Path("/proc/asound")
    ffmpeg: str = "ffmpeg"

    def cameras(self) -> list[Camera]:
        """Cameras plugged in now, one per device (the first capture node of each)."""
        found: dict[str, Camera] = {}
        for link in self._links("*-video-index0"):
            node = os.path.realpath(link)
            if node in found:
                continue  # the same camera under another naming scheme (usb- / usbv2-)
            try:
                name = (self.sys_v4l / Path(node).name / "name").read_text().strip()
            except OSError:
                name = Path(node).name
            m = re.search(r"usb(?:v2)?-\d+:([\d.]+):", link.name)
            found[node] = Camera(str(link), name, f"USB {m[1]}" if m else link.name)
        return list(found.values())

    def stable_name(self, device: str) -> str:
        """`/dev/video0` -> its by-path name, when there is one; anything else as it is."""
        if not re.fullmatch(r"/dev/video\d+", device):
            return device
        node = os.path.realpath(device)
        for link in self._links("*-video-index*"):
            if os.path.realpath(link) == node:
                return str(link)
        return device

    def microphone(self, device: str) -> Microphone | None:
        """The ALSA card on the same USB device as the camera at `device`, if it has one."""
        node = Path(os.path.realpath(device)).name
        usb_interface = (self.sys_v4l / node / "device").resolve()
        for card_dir in sorted(usb_interface.parent.glob("*/sound/card*")):
            card = self.proc_asound / card_dir.name
            try:
                card_id = (card / "id").read_text().strip()
            except OSError:
                continue
            return Microphone(f"hw:CARD={card_id}", capture_channels(card))
        return None

    async def formats(self, device: str) -> set[str]:
        """What the camera can send (ffmpeg's names: mjpeg, h264, yuyv422, …); empty when
        it cannot tell."""
        try:
            proc = await asyncio.create_subprocess_exec(
                self.ffmpeg, "-hide_banner", "-f", "v4l2", "-list_formats", "all", "-i", device,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.PIPE,
            )  # fmt: skip
        except OSError:
            return set()
        try:
            async with asyncio.timeout(PROBE_TIMEOUT):
                _, err = await proc.communicate()
        except TimeoutError:
            return set()
        finally:
            if proc.returncode is None:  # timed out or cancelled
                with contextlib.suppress(ProcessLookupError):
                    proc.kill()
                await proc.wait()
        return parse_formats(err.decode(errors="replace"))

    def _links(self, pattern: str) -> list[Path]:
        # usb- names before usbv2- ones: the first one found names the camera.
        return sorted(self.by_path.glob(pattern), key=lambda p: ("usbv2" in p.name, p.name))


def capture_channels(card: Path) -> int:
    """How many channels the card records (`stream0`'s Capture section); 1 if unknown."""
    try:
        text = (card / "stream0").read_text()
    except OSError:
        return 1
    capture = text.split("Capture:", 1)
    m = re.search(r"Channels:\s*(\d+)", capture[1]) if len(capture) > 1 else None
    return int(m[1]) if m else 1


def parse_formats(listing: str) -> set[str]:
    """The formats in `ffmpeg -list_formats all`'s output."""
    out: set[str] = set()
    for line in listing.splitlines():
        m = re.search(r"(?:Compressed|Raw)\s*:\s*(\S+)\s*:", line)
        if m:
            out.add(m[1])
    return out


def best_input(available: set[str]) -> str:
    """H.264 from the camera is copied; MJPEG is the next best (small, decodes fast)."""
    for f in ("h264", "mjpeg"):
        if f in available:
            return f
    if not available:
        return "mjpeg"  # could not ask: what almost every USB camera sends
    return "yuyv422" if "yuyv422" in available else sorted(available)[0]
