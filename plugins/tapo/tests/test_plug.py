"""The plug, `tapo.plug`, in a real hub against a double of python-kasa: its readings, the
guard that keeps a plug on, its settings, its firmware and its energy history."""

from collections.abc import Mapping
from datetime import UTC, datetime

import pytest
from pydantic import JsonValue
from shelter.hub import Hub
from shelter_core import (
    Call,
    Caller,
    InvalidArguments,
    PermissionDenied,
    Range,
    Series,
    SeriesData,
)
from shelter_core.forms import Suggestion, SuggestRequest
from shelter_tapo import PLUGIN
from shelter_tapo.plug import Plug, PlugConfig, PlugInfo, PlugState
from tapo_home import ACCOUNT, GUEST, OWNER, Home, Socket, restarted, started, status

PLUG = "tapo.p110_000003"
SWITCHABLE: dict[str, JsonValue] = {**ACCOUNT, "switchable": ["00-00-00-00-00-03"]}
# 2026-11-28 12:00 UTC, the clock of the history tests.
NOON = datetime(2026, 11, 28, 12, tzinfo=UTC).timestamp()
DAY = 86400


@pytest.fixture
def plug(home: Home) -> Socket:
    home.lamps.append(home.plug)
    return home.plug


def state(hub: Hub) -> PlugState:
    entity = hub.registry.state(PLUG)
    assert entity is not None
    assert entity.status == "live"
    assert isinstance(entity.value, PlugState)
    return entity.value


async def call(
    hub: Hub,
    op: str,
    args: Mapping[str, JsonValue] | None = None,
    caller: Caller = OWNER,
    *,
    confirmed: bool = False,
) -> object:
    return await hub.supervisor.operations.call(PLUG, op, args or {}, caller, confirmed=confirmed)


async def set_plug(hub: Hub, **args: JsonValue) -> None:
    await call(hub, "tapo.plug.set", args)


class TestReadings:
    async def test_a_plug_found_is_an_entity_with_its_readings(
        self, hub: Hub, plug: Socket
    ) -> None:
        await started(hub)

        info = hub.registry.info(PLUG)
        assert info is not None
        assert (info.types, info.name, info.guests) == (("tapo.plug",), "Machines", True)
        assert state(hub) == PlugState(
            on=True,
            kept_on=True,
            on_since=datetime(2026, 11, 27, 21, 35, tzinfo=UTC).timestamp(),
            power=181.7,
            voltage=239.2,
            current=0.905,
            energy_today=0.5,
            energy_month=12.0,
            overloaded=False,
            auto_off_range=Range(min=1, max=1440),
            protection_range=Range(min=0, max=4025),
            config=PlugConfig(
                led=True,
                auto_off=False,
                auto_off_minutes=120,
                protection=0,
                auto_update=False,
                after_power_cut="on",
            ),
            info=PlugInfo(model="P110", firmware="1.4.0", signal_level=3, rssi=-32, cloud=True),
        )

    async def test_a_poll_follows_the_meter(self, hub: Hub, home: Home, plug: Socket) -> None:
        await started(hub)
        plug.power, plug.overloaded = 2500.0, True

        await home.connection().poll()

        assert (state(hub).power, state(hub).overloaded) == (2500.0, True)

    @pytest.mark.parametrize(
        ("default_states", "after"),
        [
            ({"type": "last_states", "state": {}}, "last"),
            ({"type": "custom", "state": {"on": False}}, "off"),
            ({"type": "something new"}, None),
        ],
    )
    async def test_what_a_plug_does_after_a_power_cut(
        self, hub: Hub, plug: Socket, default_states: dict[str, object], after: str | None
    ) -> None:
        plug.default_states = default_states
        await started(hub)

        assert state(hub).config.after_power_cut == after

    async def test_a_known_plug_missing_at_start_stays_a_plug_offline(
        self, hub: Hub, plug: Socket
    ) -> None:
        await started(hub)

        def unplugged() -> None:
            plug.reachable = False

        await restarted(hub, unplugged)

        info = hub.registry.info(PLUG)
        assert info is not None
        assert info.types == ("tapo.plug",)
        assert status(hub, PLUG) == "offline"

    def test_the_plug_s_operations_target_it(self) -> None:
        plug_ops = {op for op, spec in PLUGIN.operations.items() if spec.target is Plug}
        assert plug_ops == {
            "tapo.plug.set",
            "tapo.plug.toggle",
            "tapo.plug.check_firmware",
            "tapo.plug.update_firmware",
            "tapo.plug.reboot",
            "tapo.plug.power_history",
            "tapo.plug.energy_history",
        }
        restarts = ("tapo.plug.update_firmware", "tapo.plug.reboot")
        assert all(PLUGIN.operations[op].meta.confirm for op in restarts)


class TestKeptOn:
    """Every plug is kept on unless the settings list it as one that may switch off."""

    @pytest.mark.parametrize(
        ("op", "args"),
        [
            ("tapo.plug.set", {"on": False}),
            ("tapo.plug.toggle", {}),
            ("tapo.plug.set", {"auto_off": True}),
            ("tapo.plug.set", {"protection": 500}),
            ("tapo.plug.set", {"auto_update": True}),
            ("tapo.plug.set", {"led": False, "on": False}),
            ("tapo.plug.reboot", {}),
            ("tapo.plug.update_firmware", {}),
        ],
    )
    async def test_a_change_that_can_cut_its_power_is_refused_and_sends_nothing(
        self, hub: Hub, plug: Socket, op: str, args: Mapping[str, JsonValue]
    ) -> None:
        plug.offered = "1.5.0"
        await started(hub)
        await call(hub, "tapo.plug.check_firmware")
        before = plug.changes()

        with pytest.raises(PermissionDenied, match="Machines is kept on"):
            await call(hub, op, args, confirmed=True)

        assert plug.changes() == before
        assert plug.on is True
        assert state(hub).kept_on is True

    async def test_new_auto_off_minutes_are_refused_while_auto_off_runs(
        self, hub: Hub, plug: Socket
    ) -> None:
        plug.auto_off = True
        await started(hub)

        with pytest.raises(PermissionDenied):
            await set_plug(hub, auto_off_minutes=5)

        # Turning it off with them is a safe change.
        await set_plug(hub, auto_off=False, auto_off_minutes=5)
        assert (plug.auto_off, plug.auto_off_minutes) == (False, 5)

    async def test_what_cannot_cut_its_power_still_changes(self, hub: Hub, plug: Socket) -> None:
        plug.on, plug.protection, plug.auto_update = False, 3000, True
        await started(hub)

        await set_plug(hub, on=True, led=False, protection=0, auto_update=False)
        await set_plug(hub, auto_off_minutes=30)

        assert plug.changes() == [
            ("set_led", {"enable": False}),
            ("set_protection", {"enabled": False, "threshold": None}),
            ("set_auto_update", {"enabled": False}),
            ("turn_on", {}),
            ("set_auto_off_delay", {"delay": 30}),
        ]
        config = state(hub).config
        assert (state(hub).on, config.led, config.protection, config.auto_update) == (
            True,
            False,
            0,
            False,
        )

    async def test_a_kept_on_plug_that_is_off_toggles_on(self, hub: Hub, plug: Socket) -> None:
        plug.on = False
        await started(hub)

        await call(hub, "tapo.plug.toggle")

        assert plug.on is True

    async def test_a_plug_listed_by_its_mac_in_any_form_may_switch_off(
        self, hub: Hub, plug: Socket
    ) -> None:
        await started(hub, {**ACCOUNT, "switchable": ["00:00:00:00:00:03"]})

        assert state(hub).kept_on is False


class TestSwitchable:
    async def test_it_switches_off_and_toggles(self, hub: Hub, plug: Socket) -> None:
        await started(hub, SWITCHABLE)

        await set_plug(hub, on=False)
        assert state(hub).on is False
        await call(hub, "tapo.plug.toggle")
        assert state(hub).on is True
        assert plug.changes() == [("turn_off", {}), ("turn_on", {})]

    async def test_auto_off_takes_its_minutes_before_it_runs(self, hub: Hub, plug: Socket) -> None:
        await started(hub, SWITCHABLE)

        await set_plug(hub, auto_off=True, auto_off_minutes=30)

        assert plug.changes() == [
            ("set_auto_off_delay", {"delay": 30}),
            ("set_auto_off", {"enable": True}),
        ]
        assert (state(hub).config.auto_off, state(hub).config.auto_off_minutes) == (True, 30)

    async def test_overload_protection_takes_a_threshold_within_the_plug_s_range(
        self, hub: Hub, plug: Socket
    ) -> None:
        await started(hub, SWITCHABLE)

        await set_plug(hub, protection=2000)
        assert state(hub).config.protection == 2000
        with pytest.raises(InvalidArguments):
            await set_plug(hub, protection=5000)

    async def test_a_restart_asks_for_confirmation(self, hub: Hub, plug: Socket) -> None:
        await started(hub, SWITCHABLE)

        await call(hub, "tapo.plug.reboot", confirmed=True)

        assert plug.changes() == [("reboot", {})]

    async def test_firmware_installs_after_a_check_finds_a_newer_one(
        self, hub: Hub, plug: Socket
    ) -> None:
        plug.offered = "1.5.0"
        await started(hub, SWITCHABLE)
        with pytest.raises(InvalidArguments, match="check for one first"):
            await call(hub, "tapo.plug.update_firmware", confirmed=True)

        await call(hub, "tapo.plug.check_firmware")
        assert (state(hub).info.latest_firmware, state(hub).info.update_available) == (
            "1.5.0",
            True,
        )
        await call(hub, "tapo.plug.update_firmware", confirmed=True)

        assert state(hub).info.firmware == "1.5.0"

    async def test_a_check_without_the_cloud_fails(self, hub: Hub, plug: Socket) -> None:
        plug.cloud = False
        await started(hub)

        with pytest.raises(Exception, match="could not reach TP-Link's update service"):
            await call(hub, "tapo.plug.check_firmware")


class TestGuests:
    async def test_a_guest_sees_a_plug_and_its_history_and_changes_nothing(
        self, hub: Hub, plug: Socket
    ) -> None:
        await started(hub, SWITCHABLE)

        for op in ("tapo.plug.set", "tapo.plug.toggle", "tapo.plug.check_firmware"):
            with pytest.raises(PermissionDenied):
                await call(hub, op, caller=GUEST)
        assert isinstance(await call(hub, "tapo.plug.power_history", caller=GUEST), SeriesData)
        assert plug.changes() == []


class TestCapture:
    async def test_a_plug_comes_back_to_on_or_off(self, hub: Hub, home: Home, plug: Socket) -> None:
        await started(hub)

        captured = home.connection().entities["p110_000003"].capture()

        assert captured == Call(target=PLUG, op="tapo.plug.set", args={"on": True})


class TestHistory:
    async def record_at(self, home: Home, at: float, power: float, today: float) -> None:
        home.plug.power, home.plug.energy_today = power, today
        home.now = at
        connection = home.connection()
        await connection.poll()
        await connection.record_energy()

    async def test_power_is_the_mean_of_each_point(
        self, hub: Hub, home: Home, plug: Socket
    ) -> None:
        home.now = NOON
        await started(hub)
        # Two samples in the 5-minute point at 11:00, one at 11:30, none in between.
        await self.record_at(home, NOON - 3600, 100.0, 1.0)
        await self.record_at(home, NOON - 3600 + 60, 200.0, 1.0)
        await self.record_at(home, NOON - 1800, 50.0, 1.0)
        home.now = NOON

        data = await call(hub, "tapo.plug.power_history", {"range": "6h"})

        assert isinstance(data, SeriesData)
        assert (data.unit, len(data.times), data.times[0]) == ("W", 73, NOON - 6 * 3600)
        (series,) = data.series
        assert series.name == "Machines"
        assert series.values[60] == 150.0
        assert series.values[61] is None
        assert series.values[66] == 50.0

    async def test_energy_is_the_last_reading_of_each_day_and_the_sum_of_each_month(
        self, hub: Hub, home: Home, plug: Socket
    ) -> None:
        home.now = NOON
        await started(hub)
        await self.record_at(home, NOON - 2 * DAY, 2.0, 1.5)
        await self.record_at(home, NOON - 2 * DAY + 3600, 2.0, 2.5)  # the same day, later
        await self.record_at(home, NOON - DAY, 2.0, 4.0)
        await self.record_at(home, NOON - 30 * DAY, 2.0, 9.0)  # 2026-10-29
        await self.record_at(home, NOON, 2.0, 0.5)

        days = await call(hub, "tapo.plug.energy_history", {"range": "30d"})
        months = await call(hub, "tapo.plug.energy_history", {"range": "12m"})

        assert isinstance(days, SeriesData)
        assert isinstance(months, SeriesData)
        midnight = datetime(2026, 11, 28, tzinfo=UTC).timestamp()
        assert (days.unit, len(days.times), days.times[-1]) == ("kWh", 30, midnight)
        assert days.series[0].values[-3:] == [2.5, 4.0, 0.5]
        assert days.series[0].values[0] is None  # 2026-10-30
        assert months.times[-2:] == [
            datetime(2026, 10, 1, tzinfo=UTC).timestamp(),
            datetime(2026, 11, 1, tzinfo=UTC).timestamp(),
        ]
        assert months.series == [Series(name="Machines", values=[None] * 10 + [9.0, 7.0])]

    async def test_power_older_than_30_days_goes_and_the_days_stay(
        self, hub: Hub, home: Home, plug: Socket
    ) -> None:
        home.now = NOON
        await started(hub)
        await self.record_at(home, NOON - 31 * DAY, 300.0, 3.0)
        home.now = NOON

        await home.connection().prune_energy()

        power = await call(hub, "tapo.plug.power_history", {"range": "30d"})
        months = await call(hub, "tapo.plug.energy_history", {"range": "12m"})
        assert isinstance(power, SeriesData)
        assert isinstance(months, SeriesData)
        assert all(v is None for v in power.series[0].values)
        assert months.series[0].values[-2] == 3.0

    async def test_a_plug_that_does_not_answer_records_nothing(
        self, hub: Hub, home: Home, plug: Socket
    ) -> None:
        home.now = NOON
        await started(hub)
        plug.answers = False
        with pytest.raises(Exception, match="unreachable"):
            await home.connection().poll()

        await home.connection().record_energy()

        data = await call(hub, "tapo.plug.power_history", {"range": "1h"})
        assert isinstance(data, SeriesData)
        assert all(v is None for v in data.series[0].values)


async def test_the_settings_suggest_the_plugs_on_the_lan(home: Home, plug: Socket) -> None:
    suggest = PLUGIN.suggest["plugs"]

    found = await suggest(SuggestRequest(path=("switchable", 0), draft={}))

    assert found == [Suggestion("00:00:00:00:00:03", "P110(EU)", "192.0.2.12")]
