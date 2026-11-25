"""A player's sound as a spectrum: frames of band levels for the `spectrum` topics (§4.5).

The sound is 48 kHz stereo float32, as `PwRecord` asks PipeWire for it. A frame is 64 bands,
log-spaced from 40 Hz to 16 kHz, each 0 to 255, made 30 times a second from the last 170 ms.
"""

from itertools import pairwise

import numpy as np
from numpy.typing import NDArray

RATE = 48_000
CHANNELS = 2
FPS = 30
BANDS = 64
WINDOW = 8192  # 5.9 Hz bins: all but the lowest few bands get bins of their own
LOW_HZ = 40.0
HIGH_HZ = 16_000.0
# Band power in dBFS mapped onto 0 to 255: music mastered near -14 dBFS RMS sits in the upper half.
FLOOR_DB = -84.0
CEILING_DB = -24.0
# Added per octave above 1 kHz (taken below it), so the highs read as loud as they sound.
TILT_DB = 3.0

_HOP = RATE // FPS
_HOP_BYTES = _HOP * CHANNELS * 4

type Floats = NDArray[np.float64]

_EDGES: Floats = LOW_HZ * (HIGH_HZ / LOW_HZ) ** (np.arange(BANDS + 1) / BANDS)


def _band_bins() -> list[tuple[int, int]]:
    """Each band's FFT bins, as a slice; a band narrower than a bin takes its nearest one."""
    bin_hz = RATE / WINDOW
    bins: list[tuple[int, int]] = []
    for low, high in pairwise(_EDGES):
        first, last = int(np.ceil(low / bin_hz)), int(np.floor(high / bin_hz))
        if last < first:
            first = last = round(float(np.sqrt(low * high)) / bin_hz)
        bins.append((first, last + 1))
    return bins


class Spectrum:
    """Turns a stream of raw sound into frames, one every 1/30 s of it."""

    def __init__(self) -> None:
        window = np.hanning(WINDOW)
        self._window: Floats = window
        self._scale = 2 / float(window.sum())  # a full-scale sine reads 0 dBFS
        self._recent: Floats = np.zeros(WINDOW)
        self._pending = bytearray()
        self._bins = _band_bins()
        centres: Floats = np.sqrt(_EDGES[:-1] * _EDGES[1:])
        self._tilt: Floats = TILT_DB * np.log2(centres / 1000)

    def feed(self, chunk: bytes) -> list[int] | None:
        """The newest frame that `chunk` completes, if any."""
        self._pending += chunk
        hops = len(self._pending) // _HOP_BYTES
        if hops == 0:
            return None
        taken = hops * _HOP_BYTES
        samples = np.frombuffer(bytes(self._pending[:taken]), dtype="<f4").astype(np.float64)
        del self._pending[:taken]
        mono: Floats = samples.reshape(-1, CHANNELS).mean(axis=1)
        self._recent = np.concatenate((self._recent, mono))[-WINDOW:]
        return self._frame()

    def _frame(self) -> list[int]:
        amplitude = np.abs(np.fft.rfft(self._recent * self._window)) * self._scale
        power: Floats = amplitude**2
        means = np.array([power[first:end].mean() for first, end in self._bins])
        db = 10 * np.log10(np.maximum(means, 1e-12)) + self._tilt
        levels = np.clip((db - FLOOR_DB) / (CEILING_DB - FLOOR_DB), 0.0, 1.0) * 255
        return [round(float(v)) for v in levels]
