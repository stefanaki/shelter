"""Sunrise and sunset, computed in the hub (the "sunrise equation", NOAA's simplification:
within a minute or two at mid latitudes, which is plenty for lights)."""

import math
from dataclasses import dataclass
from datetime import UTC, date, datetime

J2000 = 2451545.0
UNIX_EPOCH_JD = 2440587.5


@dataclass(frozen=True, slots=True)
class Location:
    latitude: float
    longitude: float  # east positive


def _jd_to_datetime(jd: float) -> datetime:
    return datetime.fromtimestamp((jd - UNIX_EPOCH_JD) * 86400.0, tz=UTC)


def sun_times(day: date, where: Location) -> tuple[datetime | None, datetime | None]:
    """(sunrise, sunset) in UTC for the local calendar `day` at `where`. None when the sun
    doesn't rise or set that day (polar day or night)."""
    rad = math.radians
    # Days since J2000 at local noon of `day`, east longitude positive.
    jd_noon = date.toordinal(day) + 1721424.5 + 0.5
    n = round(jd_noon - J2000 + 0.0008)
    j_star = n - where.longitude / 360.0
    m = (357.5291 + 0.98560028 * j_star) % 360.0
    c = 1.9148 * math.sin(rad(m)) + 0.0200 * math.sin(rad(2 * m)) + 0.0003 * math.sin(rad(3 * m))
    lam = (m + c + 180.0 + 102.9372) % 360.0
    transit = J2000 + j_star + 0.0053 * math.sin(rad(m)) - 0.0069 * math.sin(rad(2 * lam))
    sin_d = math.sin(rad(lam)) * math.sin(rad(23.4397))
    cos_d = math.cos(math.asin(sin_d))
    phi = rad(where.latitude)
    cos_w = (math.sin(rad(-0.833)) - math.sin(phi) * sin_d) / (math.cos(phi) * cos_d)
    if not -1.0 <= cos_w <= 1.0:
        return None, None
    w = math.degrees(math.acos(cos_w)) / 360.0
    return _jd_to_datetime(transit - w), _jd_to_datetime(transit + w)
