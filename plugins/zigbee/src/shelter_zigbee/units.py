import colorsys

MIREDS_PER_KELVIN = 1_000_000
LEVEL_MAX = 254
# Linear sRGB from CIE XYZ, as IEC 61966-2-1 gives it.
_XYZ_TO_RGB = (
    (3.2406, -1.5372, -0.4986),
    (-0.9689, 1.8758, 0.0415),
    (0.0557, -0.2040, 1.0570),
)


def percent_of(level: float, level_max: float = LEVEL_MAX) -> int:
    return max(0, min(100, round(level * 100 / level_max)))


def level_of(percent: int, level_max: float = LEVEL_MAX) -> int:
    return round(percent * level_max / 100)


def kelvin_of(mireds: float) -> int:
    return round(MIREDS_PER_KELVIN / mireds)


def mireds_of(kelvin: int) -> int:
    return round(MIREDS_PER_KELVIN / kelvin)


def hex_of_hs(hue: float, saturation: float) -> str:
    """`hue` in degrees, `saturation` in percent; at full brightness."""
    red, green, blue = colorsys.hsv_to_rgb(hue / 360, saturation / 100, 1.0)
    return _hex(red, green, blue)


def hex_of_xy(x: float, y: float) -> str:
    """A CIE 1931 chromaticity at full brightness."""
    if y <= 0:
        return _hex(0, 0, 0)
    big_x, big_y, big_z = x / y, 1.0, (1 - x - y) / y
    linear = [r * big_x + g * big_y + b * big_z for r, g, b in _XYZ_TO_RGB]
    clipped = [max(0.0, value) for value in linear]
    brightest = max(clipped) or 1.0
    red, green, blue = (_gamma(value / brightest) for value in clipped)
    return _hex(red, green, blue)


def _gamma(value: float) -> float:
    return 12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055


def _hex(red: float, green: float, blue: float) -> str:
    return "#" + "".join(f"{round(max(0.0, min(1.0, c)) * 255):02x}" for c in (red, green, blue))
