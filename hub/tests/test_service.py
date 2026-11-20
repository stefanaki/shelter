"""`shelter service`: the hub's units against a user manager in memory."""

from collections.abc import Mapping, Sequence
from pathlib import Path

import pytest
from fake_systemd import FakeSystemd
from shelter.cli import main
from shelter.processes import CommandResult, hub_key, unit_name


@pytest.fixture
def units(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """The unit directory, under `tmp_path`: never the user's."""
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "xdg"))
    monkeypatch.setenv("SHELTER_CONFIG_DIR", str(tmp_path / "config"))
    monkeypatch.setenv("SHELTER_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("SHELTER_RUNTIME_DIR", str(tmp_path / "run"))
    return tmp_path / "xdg" / "systemd" / "user"


def test_install_writes_enables_and_starts_the_units(
    units: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    systemd = FakeSystemd()

    main(["service", "install"], run=systemd)

    hub = (units / "shelter.service").read_text()
    assert "/bin/shelter serve\n" in hub
    assert "Restart=on-failure" in hub
    assert "/bin/shelter backup --scheduled\n" in (units / "shelter-backup.service").read_text()
    assert "Persistent=true" in (units / "shelter-backup.timer").read_text()
    assert systemd.reloads == 1
    assert systemd.enabled == {"shelter.service", "shelter-backup.timer"}
    assert systemd.running() == ["shelter-backup.timer", "shelter.service"]
    assert "linger is off" in capsys.readouterr().out


def test_install_again_redeploys_and_no_start_leaves_it_stopped(
    units: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    systemd = FakeSystemd()
    systemd.linger = True
    main(["service", "install", "--no-start"], run=systemd)
    assert systemd.running() == []

    main(["service", "install"], run=systemd)

    assert systemd.running() == ["shelter-backup.timer", "shelter.service"]
    assert "linger" not in capsys.readouterr().out


def test_install_refuses_while_another_checkout_s_hub_owns_the_unit(
    units: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    units.mkdir(parents=True)
    v1 = "[Service]\nExecStart=/home/me/dev/shelter/hub/.venv/bin/shelter serve\n"
    (units / "shelter.service").write_text(v1)
    systemd = FakeSystemd()

    with pytest.raises(SystemExit):
        main(["service", "install"], run=systemd)

    assert "/home/me/dev/shelter/hub/.venv/bin/shelter serve" in capsys.readouterr().err
    assert (units / "shelter.service").read_text() == v1
    assert systemd.commands == []


def test_uninstall_stops_the_hub_and_its_processes_but_no_other_hub_s(
    units: Path, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    systemd = FakeSystemd()
    main(["service", "install"], run=systemd)
    ours = unit_name("spotify", "pc")
    key = hub_key(tmp_path / "data")
    systemd.add(ours, f"Shelter process spotify/pc (hub {key}, spec 0a1b)")
    # v1's go2rtc: its description names no hub.
    systemd.add("shelter-streams-go2rtc.service", "Shelter process streams/go2rtc (spec 4e9d)")

    main(["service", "uninstall"], run=systemd)

    assert list(units.iterdir()) == []
    assert systemd.enabled == set()
    assert systemd.running() == ["shelter-streams-go2rtc.service"]
    assert f"stopped {ours}" in capsys.readouterr().out


class Tailscale:
    def __init__(self, serve: CommandResult) -> None:
        self._serve = serve
        self.commands: list[list[str]] = []

    async def __call__(self, argv: Sequence[str], env: Mapping[str, str]) -> CommandResult:
        self.commands.append(list(argv))
        if list(argv[:2]) == ["tailscale", "serve"]:
            return self._serve
        return CommandResult(0, '{"Self": {"DNSName": "pc.tail1234.ts.net."}}', "")


def test_tailscale_serves_the_hub_s_port_and_names_the_url(
    units: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    tailscale = Tailscale(CommandResult(0, "", ""))

    main(["service", "tailscale"], run=tailscale)

    assert tailscale.commands[0] == ["tailscale", "serve", "--bg", "8080"]
    assert 'public_url = "https://pc.tail1234.ts.net"' in capsys.readouterr().out


def test_tailscale_says_how_to_let_the_user_change_it(
    units: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    tailscale = Tailscale(CommandResult(1, "", "Access denied: serve config denied"))

    with pytest.raises(SystemExit):
        main(["service", "tailscale"], run=tailscale)

    assert "tailscale set --operator=$USER" in capsys.readouterr().err
