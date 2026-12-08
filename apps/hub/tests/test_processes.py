"""Connections' processes as systemd user units (§5.6), with a fake user manager at the
command seam. Each `start` does what a connection's start and the supervisor do with them."""

import sys
from collections.abc import Sequence
from pathlib import Path

import pytest
from fake_systemd import FakeSystemd
from shelter.processes import (
    ConnectionProcesses,
    NoProcesses,
    ProcessRunner,
    SystemdRunner,
    problems,
    run_command,
    stop_except,
)
from shelter_core import ConnectionUnavailable, OperationFailed, PluginContractError

HUB = "0123abcd"
EXPIRED = "build expired: install a new one"


def unit(name: str, connection: str = "player") -> str:
    return f"shelter-{connection}-{name}.service"


def ours(connection: str) -> str:
    return f"Shelter process {connection}/pc (hub {HUB}, spec 0)"


async def start(
    runner: ProcessRunner,
    *,
    players: Sequence[str] = ("pc",),
    key: str | None = None,
    later: Sequence[str] = (),
) -> ConnectionProcesses:
    processes = ConnectionProcesses(
        runner,
        "player",
        directory=Path("/run/shelter/processes/player"),
        data_directory=Path("/var/shelter/processes/player"),
    )
    env = {"PLAYER_KEY": key} if key else {}
    for name in players:
        await processes.ensure(
            name, ["/opt/player", "--name", name], env=env, fatal_exit_codes={10: EXPIRED}
        )
    for name in later:
        processes.keep(name)
    await processes.sweep()
    return processes


def systemd_runs(systemd: FakeSystemd) -> int:
    return len([command for command in systemd.commands if command[0] == "systemd-run"])


@pytest.fixture
def systemd() -> FakeSystemd:
    return FakeSystemd()


@pytest.fixture
def runner(systemd: FakeSystemd) -> SystemdRunner:
    return SystemdRunner(systemd, hub=HUB)


async def test_a_process_runs_as_a_user_unit_with_secrets_only_in_its_environment(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    processes = await start(runner, key="s3cret")

    pc = systemd.units[unit("pc")]
    assert pc.argv == ["/opt/player", "--name", "pc"]
    assert pc.env == {"PLAYER_KEY": "s3cret"}
    assert pc.prevent == {10}
    assert not any("s3cret" in arg for command in systemd.commands for arg in command)
    assert problems(await processes.states()) == (None, None)


async def test_a_connection_s_files_go_in_its_directories(runner: SystemdRunner) -> None:
    processes = await start(runner)

    assert processes.directory == Path("/run/shelter/processes/player")
    assert processes.data_directory == Path("/var/shelter/processes/player")


async def test_a_restarted_hub_adopts_a_unit_with_the_same_spec(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, key="s3cret")
    first = systemd.units[unit("pc")]
    runs = systemd_runs(systemd)

    await start(SystemdRunner(systemd, hub=HUB), key="s3cret")

    assert systemd.units[unit("pc")] is first
    assert systemd_runs(systemd) == runs


async def test_a_changed_spec_restarts_the_unit(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, key="old")
    first = systemd.units[unit("pc")]

    await start(runner, key="new")

    assert systemd.units[unit("pc")] is not first
    assert systemd.units[unit("pc")].env == {"PLAYER_KEY": "new"}


async def test_a_fatal_exit_is_a_failure_and_is_not_restarted(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    processes = await start(runner)

    systemd.exit(unit("pc"), 10)

    assert problems(await processes.states()) == (f"pc: {EXPIRED}", None)
    assert systemd.units[unit("pc")].active == "failed"


async def test_a_process_systemd_restarts_is_a_restarting_problem(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    processes = await start(runner)

    systemd.exit(unit("pc"), 9, killed=True)

    assert problems(await processes.states()) == (None, "pc: killed by signal 9; restarting")


async def test_a_start_stops_the_processes_it_no_longer_ensures(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, players=["pc", "tv"])
    assert systemd.running() == [unit("pc"), unit("tv")]

    await start(runner, players=["pc"])

    assert systemd.running() == [unit("pc")]


async def test_a_start_leaves_a_kept_process_running(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, players=["pc", "tv"])
    tv = systemd.units[unit("tv")]

    processes = await start(runner, players=["pc"], later=["tv"])

    assert systemd.units[unit("tv")] is tv
    assert [state.name for state in await processes.states()] == ["pc", "tv"]


async def test_the_hub_stops_units_of_connections_that_are_gone_or_off_and_no_others(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner)
    systemd.add(unit("pc", "gone"), ours("gone"))
    systemd.add(unit("pc", "spare"), ours("spare"))
    systemd.add(unit("pc", "other"), "Shelter process other/pc (hub ffff0000, spec 0)")
    systemd.add("shelter.service", "Shelter hub")
    running = {"player"}

    stopped = await stop_except(runner, lambda connection, _: connection in running)

    assert sorted(stopped) == [("gone", "pc"), ("spare", "pc")]
    assert systemd.running() == [unit("pc", "other"), unit("pc"), "shelter.service"]


async def test_switching_a_connection_off_stops_its_units_only(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, players=["pc", "tv"])
    systemd.add(unit("pc", "den"), ours("den"))

    await stop_except(runner, lambda connection, _: connection != "player")

    assert systemd.running() == [unit("pc", "den")]


async def test_a_unit_that_does_not_stop_fails_the_sweep_after_it_stops_the_others(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    await start(runner, players=["pc", "tv", "radio"])
    systemd.stuck.add(unit("tv"))

    with pytest.raises(OperationFailed) as refused:
        await start(runner, players=["pc"])

    assert str(refused.value) == f"systemctl --user stop {unit('tv')}: Job for {unit('tv')} failed"
    assert systemd.running() == [unit("pc"), unit("tv")]


async def test_a_unit_another_hub_runs_is_left_alone(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    systemd.add(unit("pc"), "Shelter process player/pc (hub ffff0000, spec 0)")

    with pytest.raises(OperationFailed) as refused:
        await start(runner)

    assert str(refused.value) == f"{unit('pc')} exists, but this hub did not start it"
    assert systemd.units[unit("pc")].description.endswith("(hub ffff0000, spec 0)")


async def test_without_systemd_a_process_cannot_start(
    systemd: FakeSystemd, runner: SystemdRunner
) -> None:
    systemd.broken = True

    with pytest.raises(OperationFailed, match="Failed to connect to bus"):
        await start(runner)


async def test_a_hub_without_a_runner_refuses_processes() -> None:
    with pytest.raises(OperationFailed) as refused:
        await start(NoProcesses())

    assert str(refused.value) == "player: this hub runs no processes"


async def test_a_stopped_connection_cannot_ensure_a_process(runner: SystemdRunner) -> None:
    processes = await start(runner)
    processes.close()

    with pytest.raises(ConnectionUnavailable):
        await processes.ensure("pc", ["/opt/player"])


@pytest.mark.parametrize("name", ["PC", "tv-1", "1pc", ""])
async def test_a_process_name_is_lowercase_letters_digits_and_underscores(
    runner: SystemdRunner, name: str
) -> None:
    processes = ConnectionProcesses(
        runner, "player", directory=Path("/run"), data_directory=Path("/var")
    )

    with pytest.raises(PluginContractError):
        processes.keep(name)
    with pytest.raises(PluginContractError):
        await processes.ensure(name, ["/opt/player"])


async def test_a_command_runs_with_extra_environment() -> None:
    script = "import os, sys; print(os.environ['WORD']); sys.exit(3)"

    result = await run_command([sys.executable, "-c", script], {"WORD": "hello"})

    assert (result.code, result.out.strip()) == (3, "hello")
