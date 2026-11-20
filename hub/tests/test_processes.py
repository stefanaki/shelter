"""Connections' processes as systemd user units (§5.6): a fake user manager at the command
seam, the rest of the hub real."""

import asyncio
import sys
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from fake_systemd import FakeSystemd
from pydantic import Field
from shelter.caller import Caller
from shelter.config import Config, Paths
from shelter.hub import Hub
from shelter.processes import SystemdRunner, run_command
from shelter.wire import ConnectionAdminOut, Health
from shelter_core import Connection, Plugin, Secret, Settings, action

OWNER = Caller("owner", "phone")
HUB = "0123abcd"
EXPIRED = "build expired: install a new one"


class PlayerSettings(Settings):
    players: list[str] = Field(default_factory=lambda: ["pc"])
    key: Secret[str] | None = None
    # Ensured later, not by `start`.
    later: list[str] = Field(default_factory=list[str])


class Player(Connection[PlayerSettings]):
    async def start(self) -> None:
        env = {"PLAYER_KEY": self.settings.key.get_secret_value()} if self.settings.key else {}
        for name in self.settings.players:
            await self.processes.ensure(
                name, ["/opt/player", "--name", name], env=env, fatal_exit_codes={10: EXPIRED}
            )
        for name in self.settings.later:
            self.processes.keep(name)

    @action("Stop a player and say how it is")
    async def halt(self, name: str) -> str:
        await self.processes.stop(name)
        return (await self.processes.state(name)).status


PLAYER = Plugin("player", "Player", Player)


def unit(name: str, connection: str = "player") -> str:
    return f"shelter-{connection}-{name}.service"


@asynccontextmanager
async def hub(tmp_path: Path, systemd: FakeSystemd | None) -> AsyncGenerator[Hub]:
    paths = Paths(tmp_path / "config", tmp_path / "data", tmp_path / "run")
    runner = None if systemd is None else SystemdRunner(systemd, hub=HUB)
    running = Hub(config=Config(), paths=paths, plugins=[PLAYER], processes=runner)
    async with running.running():
        yield running


async def admin(running: Hub, connection: str = "player") -> ConnectionAdminOut:
    found = await running.operations.run("connections.get", {"id": connection}, OWNER)
    assert isinstance(found, ConnectionAdminOut)
    return found


async def until(check: Callable[[ConnectionAdminOut], bool], running: Hub) -> ConnectionAdminOut:
    async with asyncio.timeout(2):
        # Polls: health has no change event to wait on.
        while not check(found := await admin(running)):  # noqa: ASYNC110
            await asyncio.sleep(0.01)
    return found


def started(found: ConnectionAdminOut) -> bool:
    return found.status == "running"


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


async def test_a_process_runs_as_a_user_unit_with_secrets_only_in_its_environment(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"key": "s3cret"})
        found = await until(started, running)

    pc = systemd.units[unit("pc")]
    assert pc.argv == ["/opt/player", "--name", "pc"]
    assert pc.env == {"PLAYER_KEY": "s3cret"}
    assert pc.prevent == {10}
    assert not any("s3cret" in arg for command in systemd.commands for arg in command)
    assert found.health == Health(level="ok")


async def test_a_restarted_hub_adopts_a_unit_with_the_same_spec(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"key": "s3cret"})
        await until(started, running)
    first = systemd.units[unit("pc")]
    runs = len([c for c in systemd.commands if c[0] == "systemd-run"])

    async with hub(tmp_path, systemd) as running:
        await until(started, running)

    assert systemd.units[unit("pc")] is first
    assert len([c for c in systemd.commands if c[0] == "systemd-run"]) == runs


async def test_a_changed_spec_restarts_the_unit(tmp_path: Path, systemd: FakeSystemd) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"key": "old"})
        await until(started, running)
        first = systemd.units[unit("pc")]

        await running.connections.change("player", {"key": "new"})
        await until(lambda f: started(f) and systemd.units[unit("pc")] is not first, running)

    assert systemd.units[unit("pc")].env == {"PLAYER_KEY": "new"}


async def test_a_fatal_exit_shows_in_health_and_is_not_restarted(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        await until(started, running)

        systemd.exit(unit("pc"), 10)
        found = await admin(running)

    assert found.health == Health(level="error", problem=f"pc: {EXPIRED}")
    assert systemd.units[unit("pc")].active == "failed"


async def test_a_process_systemd_restarts_makes_health_degraded(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        await until(started, running)

        systemd.exit(unit("pc"), 9, killed=True)
        found = await admin(running)

    assert found.health == Health(level="degraded", problem="pc: killed by signal 9; restarting")


async def test_a_start_stops_the_processes_it_no_longer_ensures(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"players": ["pc", "tv"]})
        await until(started, running)
        assert systemd.running() == [unit("pc"), unit("tv")]

        await running.connections.change("player", {"players": ["pc"]})
        await until(lambda _: systemd.running() == [unit("pc")], running)


async def test_a_connection_stops_its_own_process(tmp_path: Path, systemd: FakeSystemd) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"players": ["pc", "tv"]})
        await until(started, running)

        status = await running.operations.run("player.halt", {"name": "tv"}, OWNER)

    assert status == "stopped"
    assert systemd.running() == [unit("pc")]


async def test_a_start_leaves_a_kept_process_running(tmp_path: Path, systemd: FakeSystemd) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {"players": ["pc", "tv"]})
        await until(started, running)
        tv = systemd.units[unit("tv")]

        await running.connections.change("player", {"players": ["pc"], "later": ["tv"]})
        await until(started, running)

    assert systemd.units[unit("tv")] is tv


async def test_the_hub_stops_units_of_connections_that_are_gone_or_off_and_no_others(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        await running.connections.add("player", {}, connection="spare", enabled=False)
        await until(started, running)
    ours = "Shelter process {}/pc (hub " + HUB + ", spec 0)"
    systemd.add(unit("pc", "gone"), ours.format("gone"))
    systemd.add(unit("pc", "spare"), ours.format("spare"))
    systemd.add(unit("pc", "other"), "Shelter process other/pc (hub ffff0000, spec 0)")
    systemd.add("shelter.service", "Shelter hub")

    async with hub(tmp_path, systemd) as running:
        await until(started, running)

    assert systemd.running() == [unit("pc", "other"), unit("pc"), "shelter.service"]


async def test_switching_a_connection_off_or_removing_it_stops_its_units(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        await running.connections.add("player", {}, connection="den")
        await until(started, running)
        assert len(systemd.running()) == 2

        await running.connections.set_enabled("player", False)
        assert systemd.running() == [unit("pc", "den")]
        await running.connections.remove("den")
        assert systemd.running() == []


async def test_a_unit_another_hub_runs_is_left_alone(tmp_path: Path, systemd: FakeSystemd) -> None:
    systemd.add(unit("pc"), "Shelter process player/pc (hub ffff0000, spec 0)")

    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        found = await until(lambda f: f.status == "error", running)

    assert found.health.problem == f"{unit('pc')} exists, but this hub did not start it"
    assert systemd.units[unit("pc")].description.endswith("(hub ffff0000, spec 0)")


async def test_without_systemd_a_connection_with_processes_fails_and_the_hub_runs(
    tmp_path: Path, systemd: FakeSystemd
) -> None:
    systemd.broken = True

    async with hub(tmp_path, systemd) as running:
        await running.connections.add("player", {})
        found = await until(lambda f: f.status == "error", running)

    assert found.health.problem is not None
    assert "Failed to connect to bus" in found.health.problem


async def test_a_hub_without_a_runner_refuses_processes(tmp_path: Path) -> None:
    async with hub(tmp_path, None) as running:
        await running.connections.add("player", {})
        found = await until(lambda f: f.status == "error", running)

    assert found.health.problem == "player: this hub runs no processes"


async def test_a_command_runs_with_extra_environment() -> None:
    script = "import os, sys; print(os.environ['WORD']); sys.exit(3)"

    result = await run_command([sys.executable, "-c", script], {"WORD": "hello"})

    assert (result.code, result.out.strip()) == (3, "hello")
