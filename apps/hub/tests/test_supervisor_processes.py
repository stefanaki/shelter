"""Connections' processes in a running hub (§5.6): health from their states, the sweeps after
a start and after the load, and the units a disabled or removed connection leaves. A fake user
manager stands at the command seam."""

import logging
from pathlib import Path

import pytest
from fake_systemd import FakeSystemd
from pydantic import Field
from shelter.processes import SystemdRunner
from shelter.supervisor import Health
from shelter_core import Connection, Plugin, Secret, Settings
from supervision import supervising

HUB = "0123abcd"
EXPIRED = "build expired: install a new one"


class PlayerSettings(Settings):
    players: list[str] = Field(default_factory=lambda: ["pc"])
    key: Secret[str] | None = None
    # Ensured later, not by `start`.
    later: list[str] = Field(default_factory=list[str])


class Player(Connection[PlayerSettings]):
    async def start(self) -> None:
        self.processes.data_directory.mkdir(parents=True, exist_ok=True)
        env = {"PLAYER_KEY": self.settings.key.get_secret_value()} if self.settings.key else {}
        for name in self.settings.players:
            await self.processes.ensure(
                name, ["/opt/player", "--name", name], env=env, fatal_exit_codes={10: EXPIRED}
            )
        for name in self.settings.later:
            self.processes.keep(name)


PLAYER = Plugin("player", "Player", Player)


def unit(name: str, connection: str = "player") -> str:
    return f"shelter-{connection}-{name}.service"


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


@pytest.fixture
def runner(systemd: FakeSystemd) -> SystemdRunner:
    return SystemdRunner(systemd, hub=HUB)


async def test_a_running_connection_s_processes_are_healthy_in_its_directory(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {"key": "s3cret"})
        await hub.until_status("player", "running")

        assert await hub.supervisor.health("player") == Health(level="ok")
        assert systemd.units[unit("pc")].env == {"PLAYER_KEY": "s3cret"}
        processes = hub.running("player", Player).processes
        assert processes.directory == tmp_path / "run" / "processes" / "player"
        assert processes.data_directory == tmp_path / "data" / "processes" / "player"


async def test_a_connection_s_data_outlives_a_stop_and_a_disable_and_goes_with_it(
    tmp_path: Path, runner: SystemdRunner
) -> None:
    network = tmp_path / "data" / "processes" / "player" / "network.key"
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.until_status("player", "running")
        network.write_text("key")

    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.until_status("player", "running")
        await hub.supervisor.set_enabled("player", False)
        assert network.read_text() == "key"

        await hub.supervisor.remove("player")
        assert not network.parent.exists()


async def test_a_fatal_exit_makes_health_an_error(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.until_status("player", "running")

        systemd.exit(unit("pc"), 10)

        health = await hub.supervisor.health("player")
        assert health == Health(level="error", problem=f"pc: {EXPIRED}")


async def test_a_process_systemd_restarts_makes_health_degraded(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.until_status("player", "running")

        systemd.exit(unit("pc"), 9, killed=True)

        health = await hub.supervisor.health("player")
        assert health == Health(level="degraded", problem="pc: killed by signal 9; restarting")


async def test_a_unit_another_hub_runs_fails_the_start(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    systemd.add(unit("pc"), "Shelter process player/pc (hub ffff0000, spec 0)")

    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.until_status("player", "error")

        health = await hub.supervisor.health("player")
        assert health.problem == f"{unit('pc')} exists, but this hub did not start it"
        assert systemd.units[unit("pc")].description.endswith("(hub ffff0000, spec 0)")


async def test_a_settings_change_keeps_a_kept_unit_and_restarts_a_changed_one(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {"players": ["pc", "tv", "den"], "key": "old"})
        await hub.until_status("player", "running")
        pc, tv = systemd.units[unit("pc")], systemd.units[unit("tv")]

        await hub.supervisor.change("player", {"players": ["pc"], "later": ["tv"], "key": "new"})
        await hub.until_status("player", "running")

        assert systemd.units[unit("pc")] is not pc
        assert systemd.units[unit("pc")].env == {"PLAYER_KEY": "new"}
        assert systemd.units[unit("tv")] is tv
        assert systemd.running() == [unit("pc"), unit("tv")]


async def test_the_load_stops_units_of_connections_that_are_gone_or_off_and_no_others(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.supervisor.add("player", {}, connection="spare", enabled=False)
        await hub.until_status("player", "running")
    ours = "Shelter process {}/pc (hub " + HUB + ", spec 0)"
    systemd.add(unit("pc", "gone"), ours.format("gone"))
    systemd.add(unit("pc", "spare"), ours.format("spare"))
    systemd.add(unit("pc", "other"), "Shelter process other/pc (hub ffff0000, spec 0)")
    systemd.add("shelter.service", "Shelter hub")

    async with supervising(tmp_path, [PLAYER], runner=SystemdRunner(systemd, hub=HUB)) as again:
        await again.until_status("player", "running")

    assert systemd.running() == [unit("pc", "other"), unit("pc"), "shelter.service"]


async def test_disabling_or_removing_a_connection_stops_its_units(
    tmp_path: Path, systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
        await hub.supervisor.add("player", {})
        await hub.supervisor.add("player", {}, connection="den")
        await hub.until_status("player", "running")
        await hub.until_status("den", "running")
        assert len(systemd.running()) == 2

        await hub.supervisor.set_enabled("player", False)
        assert systemd.running() == [unit("pc", "den")]
        await hub.supervisor.remove("den")
        assert systemd.running() == []


async def test_a_broken_user_manager_fails_the_connection_and_the_hub_runs_on(
    tmp_path: Path,
    systemd: FakeSystemd,
    runner: SystemdRunner,
    caplog: pytest.LogCaptureFixture,
) -> None:
    systemd.broken = True

    with caplog.at_level(logging.WARNING):
        async with supervising(tmp_path, [PLAYER], runner=runner) as hub:
            await hub.supervisor.add("player", {})
            await hub.until_status("player", "error")

            health = await hub.supervisor.health("player")
            assert health.problem is not None and "Failed to connect to bus" in health.problem
            assert [c.id for c in await hub.supervisor.list()] == ["player"]

    assert "cannot check for leftover processes" in caplog.text


async def test_a_hub_without_a_runner_refuses_processes(tmp_path: Path) -> None:
    async with supervising(tmp_path, [PLAYER]) as hub:
        await hub.supervisor.add("player", {})
        await hub.until_status("player", "error")

        assert (await hub.supervisor.get("player")).problem == (
            "player: this hub runs no processes"
        )
