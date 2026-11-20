"""Write plain placeholder PNG icons into the folder given (stdlib only)."""

import struct
import sys
import zlib
from pathlib import Path


def png(size: int, rgb: tuple[int, int, int]) -> bytes:
    row = b"\x00" + bytes(rgb) * size

    def chunk(kind: bytes, data: bytes) -> bytes:
        crc = struct.pack(">I", zlib.crc32(kind + data))
        return struct.pack(">I", len(data)) + kind + data + crc

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    pixels = zlib.compress(row * size)
    signature = b"\x89PNG\r\n\x1a\n"
    return signature + chunk(b"IHDR", header) + chunk(b"IDAT", pixels) + chunk(b"IEND", b"")


out = Path(sys.argv[1])
(out / "icon.png").write_bytes(png(80, (255, 201, 77)))
(out / "largeIcon.png").write_bytes(png(130, (255, 201, 77)))
