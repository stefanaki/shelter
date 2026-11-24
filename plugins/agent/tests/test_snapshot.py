"""The agent's home snapshot: each entity's top-level scalar fields (D20, §7.1)."""

import time
from collections.abc import Iterator
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from shelter_agent.snapshot import home_snapshot
from shelter_core import EntityInfo, EntityState, EntityStatus, State, Timestamp, Value
from shelter_media import MediaItem, MediaTrack, PlayerState
from shelter_media.tv import TvApp, TvState

ZONE = "Europe/Athens"


def at(text: str) -> float:
    return datetime.fromisoformat(text).replace(tzinfo=ZoneInfo(ZONE)).timestamp()


NOW = at("2026-11-21 14:05")


@pytest.fixture(autouse=True)
def athens(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("TZ", ZONE)
    time.tzset()
    yield
    monkeypatch.undo()
    time.tzset()


class LightState(State):
    on: bool
    brightness: int | None = None
    color: str | None = None


class LgTvState(TvState):
    """An LG TV's state (slice 29): a field of its own after the interface's."""

    devmode_hours_left: float | None = None


class Hour(Value):
    time: str
    precip_mm: float


class ForecastState(State):
    """The alert fields of a forecast, and its nested detail."""

    location: str
    temperature: float
    code: int
    rain_peak_mm: float
    rain_prob: float
    snow_cm: float
    gust_max: float
    thunder: bool
    alert: str
    hourly: list[Hour]


class AutomationState(State):
    """An automation's state (slice 19), with a time among its fields."""

    enabled: bool = True
    triggers: int
    steps: int
    running: bool = False
    summary: str
    next_run: Timestamp | None = None
    last_outcome: str | None = None


class HoursState(State):
    hourly: list[Hour]
    note: str = ""


HEAT = MediaItem(id="jf.library:m1", source="jf.library", kind="movie", title="Heat")
ENGLISH = MediaTrack(id="1", label="English", language="eng")


def lines(*values: tuple[str, State | None], status: EntityStatus = "live") -> list[str]:
    entities = [
        EntityInfo(id=f"x.{local_id}", connection="x", name=local_id, types=(), guests=False)
        for local_id, _ in values
    ]
    states = {
        f"x.{local_id}": EntityState(value, status, NOW - 60)
        for local_id, value in values
        if value is not None
    }
    text = home_snapshot(entities, states.get, now=NOW, locale="el", aloud=False)
    return text.splitlines()[4:]


def test_the_snapshot_says_when_and_comes_from_the_hub() -> None:
    nothing: dict[str, EntityState] = {}
    text = home_snapshot([], nothing.get, now=NOW, locale="el", aloud=True)

    head, rest = text.split("\n", 1)
    assert head == "Home right now (Saturday 2026-11-21 14:05, local time). UI language: el."
    assert "- (none)" in rest
    assert rest.endswith("with no lists, symbols or ids.")


def test_a_light_and_a_tv_show_their_top_level_fields() -> None:
    tv = LgTvState(
        on=True,
        app="netflix",
        app_name="Netflix",
        volume=12,
        muted=False,
        apps=(TvApp(id="netflix", name="Netflix"),),
        devmode_hours_left=812.3456,
    )
    assert lines(("lamp", LightState(on=True, brightness=40)), ("tv", tv)) == [
        '- x.lamp: {"on":true,"brightness":40}',
        '- x.tv: {"on":true,"app":"netflix","app_name":"Netflix","volume":12,"muted":false,'
        '"devmode_hours_left":812.35}',
    ]


def test_a_playing_player_shows_its_title_and_not_its_item_or_tracks() -> None:
    player = PlayerState(
        state="playing",
        item=HEAT,
        position=75.5,
        position_at=at("2026-11-21 14:03"),
        duration=7200,
        volume=30,
        subtitles=(ENGLISH,),
    )
    assert lines(("tv", player)) == [
        '- x.tv: {"state":"playing","title":"Heat","position":75.5,'
        '"position_at":"2026-11-21 14:03","duration":7200,"volume":30}'
    ]


def test_a_forecast_shows_its_alert_fields_and_not_its_hours() -> None:
    forecast = ForecastState(
        location="Athens",
        temperature=18.4,
        code=61,
        rain_peak_mm=6.0,
        rain_prob=70,
        snow_cm=0,
        gust_max=41.3,
        thunder=False,
        alert="Rain from 15:00, up to 6 mm/h (70%)",
        hourly=[Hour(time="2026-11-21T15:00", precip_mm=6.0)],
    )
    assert lines(("home", forecast)) == [
        '- x.home: {"location":"Athens","temperature":18.4,"code":61,"rain_peak_mm":6,'
        '"rain_prob":70,"snow_cm":0,"gust_max":41.3,"thunder":false,'
        '"alert":"Rain from 15:00, up to 6 mm/h (70%)"}'
    ]


def test_an_automation_shows_its_next_run_in_local_time() -> None:
    morning = AutomationState(
        triggers=1,
        steps=2,
        summary="weekdays at 07:30: tapo.light.set target=tapo.desk on=true brightness=100",
        next_run=at("2026-11-23 07:30"),
        last_outcome="ok",
    )
    assert lines(("morning", morning)) == [
        '- x.morning: {"enabled":true,"triggers":1,"steps":2,"running":false,'
        '"next_run":"2026-11-23 07:30","last_outcome":"ok"}'
    ]


def test_a_value_with_only_nested_data_or_empty_fields_is_empty() -> None:
    hours = HoursState(hourly=[Hour(time="2026-11-21T15:00", precip_mm=0.0)])
    assert lines(("hours", hours)) == ["- x.hours: {}"]


def test_status_marks_an_entity_offline_restored_or_unknown() -> None:
    assert lines(("lamp", LightState(on=False)), status="offline") == ["- x.lamp: offline"]
    assert lines(("lamp", LightState(on=False)), status="restored") == [
        '- x.lamp: {"on":false} (last known)'
    ]
    assert lines(("lamp", None)) == ["- x.lamp: unknown"]
