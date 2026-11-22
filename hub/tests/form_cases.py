"""Models whose forms hold every node kind, each with valid stored values. The form tests
compile them; the SDK's corpus of forms (slice 42a2) is built from them."""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from enum import IntEnum, StrEnum
from ipaddress import IPv4Address
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, JsonValue
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Group, Labels, Managed, Multiline, Suggest, Unit


@dataclass(frozen=True, slots=True)
class FormCase:
    model: type[BaseModel]
    values: tuple[dict[str, JsonValue], ...]


class Cable(BaseModel):
    """A wired link."""

    kind: Literal["cable"] = "cable"
    port: int = Field(ge=1, le=8)


class Radio(BaseModel):
    model_config = ConfigDict(title="Wireless")

    kind: Literal["radio"]
    ssid: str
    channel: int | None = None


class Street(BaseModel):
    street: str
    city: str


class Point(BaseModel):
    latitude: float
    longitude: float


class Unions(BaseModel):
    """Unions with a tag, without one, and of plain values."""

    link: Annotated[Cable | Radio, Field(discriminator="kind")]
    place: Street | Point
    port: int | str = 80
    backup: Annotated[Cable | Radio, Field(discriminator="kind")] | None = None
    spare: Radio | None = None


UNIONS = FormCase(
    Unions,
    (
        {"link": {"kind": "cable", "port": 2}, "place": {"street": "Odos 1", "city": "Athens"}},
        {
            "link": {"kind": "radio", "ssid": "home", "channel": 6},
            "place": {"latitude": 37.98, "longitude": 23.73},
            "port": "http",
            "backup": {"kind": "cable", "port": 1},
            "spare": {"kind": "radio", "ssid": "guest"},
        },
    ),
)


class Level(IntEnum):
    LOW = 1
    HIGH = 2


class Codec(StrEnum):
    H264 = "h264"
    VP9 = "vp9"


type Day = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


class Rule(BaseModel):
    """A limit on one resource."""

    resource: str = Field(min_length=1, max_length=20, pattern=r"^[a-z]+$")
    limit: int = Field(ge=1, le=1000)
    share: float = Field(0.5, gt=0, lt=1, multiple_of=0.05)


class Collections(BaseModel):
    """A map, a tuple, lists, number choices and a const."""

    limits: dict[str, int] = Field(default_factory=dict[str, int])
    origin: tuple[float, float] = (0.0, 0.0)
    days: list[Day] = Field(default_factory=lambda: list[Day](["sat", "sun"]))
    tags: set[str] = Field(default_factory=set[str], max_length=5)
    level: Level = Level.LOW
    priority: Literal[1, 2, 3] = 2
    codec: Codec | Literal["auto"] = "auto"
    version: Literal["v1"] = "v1"
    rules: list[Rule] | None = Field(None, min_length=1, max_length=10)
    first: Rule | None = Field(None, description="The rule checked first")


COLLECTIONS = FormCase(
    Collections,
    (
        {},
        {
            "limits": {"cpu": 2, "memory": 512},
            "origin": [37.98, 23.73],
            "days": [],
            "tags": ["home", "lab"],
            "level": 2,
            "priority": 3,
            "codec": "vp9",
            "version": "v1",
            "rules": [{"resource": "cpu", "limit": 4}, {"resource": "disk", "limit": 100}],
            "first": {"resource": "cpu", "limit": 2, "share": 0.25},
        },
    ),
)


class Folder(BaseModel):
    """A folder and the folders in it."""

    name: str
    folders: list["Folder"] = Field(default_factory=list["Folder"])


FOLDER = FormCase(
    Folder,
    (
        {"name": "root"},
        {"name": "root", "folders": [{"name": "a", "folders": [{"name": "b"}]}, {"name": "c"}]},
    ),
)


class Marked(Settings):
    """Every marker, secret and text format."""

    url: HttpUrl = Field(examples=["http://10.0.0.5:8096"])
    host: IPv4Address | None = None
    folder: Path = Path("~/media")
    since: date | None = None
    at: time | None = None
    stamp: datetime | None = None
    every: Annotated[timedelta, ADVANCED] = timedelta(minutes=5)
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(10, ge=1, le=600)
    note: Annotated[str, Multiline()] = ""
    script: Annotated[str, Multiline(code=True), Group("Script", collapsed=False)] = ""
    camera: Annotated[str, Suggest("cameras")] = ""
    unit: Annotated[Literal["c", "f"], Labels({"c": "°C", "f": "°F"})] = "c"
    level: Annotated[Level, Labels({Level.LOW: "Low", Level.HIGH: "High"})] = Level.LOW
    dark: bool | None = None
    password: Secret[str]
    token: Annotated[Secret[str] | None, Managed()] = None
    key: Annotated[Secret[str], Multiline()] | None = None
    ignore: list[str] = Field(default_factory=lambda: ["Watchdog"], title="Ignored alerts")


MARKED = FormCase(
    Marked,
    (
        {"url": "http://10.0.0.5:8096/", "password": "hunter2"},
        {
            "url": "https://media.home/",
            "host": "10.0.0.5",
            "folder": "/srv/media",
            "since": "2026-01-31",
            "at": "07:30:00",
            "stamp": "2026-01-31T07:30:00Z",
            "every": "PT1H",
            "poll_seconds": 30,
            "note": "line one\nline two",
            "script": "print(1)",
            "camera": "usb-1",
            "unit": "f",
            "level": 2,
            "dark": False,
            "password": "hunter2",
            "token": "refresh",
            "key": "-----BEGIN KEY-----",
            "ignore": [],
        },
    ),
)


class Tally(BaseModel):
    """Counts by name, beside its own fields: a shape the form does not know."""

    model_config = ConfigDict(extra="allow")
    __pydantic_extra__: dict[str, int] = Field(init=False)  # pyright: ignore[reportIncompatibleVariableOverride]

    name: str


class Odd(BaseModel):
    """Values the form edits as JSON."""

    tally: Tally | None = None
    anything: JsonValue = None


ODD = FormCase(
    Odd,
    (
        {},
        {"tally": {"name": "hits", "home": 3, "lab": 1}, "anything": {"a": [1, "b", None]}},
    ),
)

CASES = (UNIONS, COLLECTIONS, FOLDER, MARKED, ODD)
