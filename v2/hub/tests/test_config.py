from pathlib import Path

import pytest
from shelter.config import BackupSettings, Config, Paths, load_config
from shelter_core import ConfigError


def write(path: Path, text: str, mode: int = 0o600) -> Path:
    path.write_text(text)
    path.chmod(mode)
    return path


def test_a_missing_file_gives_the_defaults(tmp_path: Path) -> None:
    assert load_config(tmp_path / "config.toml") == Config()


def test_reads_sections_and_keeps_the_api_key_secret(tmp_path: Path) -> None:
    path = write(
        tmp_path / "config.toml",
        """
        [hub]
        port = 9000
        public_url = "https://hub.example"

        [llm]
        model = "some/model"
        api_key = "sk-123"

        [backup]
        path = "~/nas/shelter"
        keep = 7

        [automation]
        latitude = 37.9
        """,
    )

    config = load_config(path)

    assert config.hub.port == 9000
    assert config.hub.public_url == "https://hub.example"
    assert config.llm.api_key is not None
    assert config.llm.api_key.get_secret_value() == "sk-123"
    assert "sk-123" not in repr(config)
    assert config.backup == BackupSettings(path=Path("~/nas/shelter"), keep=7)
    assert config.plugins == {"automation": {"latitude": 37.9}}


@pytest.mark.parametrize("mode", [0o644, 0o640, 0o604])
def test_refuses_a_file_others_can_read(tmp_path: Path, mode: int) -> None:
    path = write(tmp_path / "config.toml", "", mode)

    with pytest.raises(ConfigError, match="chmod 600"):
        load_config(path)


@pytest.mark.parametrize(
    ("text", "match"),
    [
        ("[hub]\nport = 0", "hub.port"),
        ("[hub]\nprot = 8080", "hub.prot"),
        ("nope = 1", "nope: Input should be a valid dictionary"),
        ("[agent]\nmax_rounds = 99", "agent.max_rounds"),
        ("[hub\n", "TOML"),
    ],
)
def test_an_invalid_file_names_the_problem(tmp_path: Path, text: str, match: str) -> None:
    path = write(tmp_path / "config.toml", text)

    with pytest.raises(ConfigError, match=match):
        load_config(path)


def test_paths_follow_xdg_and_shelter_overrides(tmp_path: Path) -> None:
    home = tmp_path / "home"

    default = Paths.from_env({}, home)
    xdg = Paths.from_env({"XDG_CONFIG_HOME": "/c", "XDG_DATA_HOME": "/d"}, home)
    own = Paths.from_env(
        {"SHELTER_CONFIG_DIR": "/sc", "SHELTER_DATA_DIR": "/sd", "SHELTER_RUNTIME_DIR": "/sr"},
        home,
    )
    runtime = Paths.from_env({"XDG_RUNTIME_DIR": "/run/user/1000"}, home)

    assert default.config_file == home / ".config/shelter/config.toml"
    assert default.database == home / ".local/share/shelter/shelter.db"
    assert (xdg.config_file, xdg.database) == (
        Path("/c/shelter/config.toml"),
        Path("/d/shelter/shelter.db"),
    )
    assert (own.config_file, own.database) == (
        Path("/sc/config.toml"),
        Path("/sd/shelter.db"),
    )
    assert default.admin_socket == home / ".local/share/shelter/run/admin.sock"
    assert runtime.admin_socket == Path("/run/user/1000/shelter/admin.sock")
    assert own.admin_socket == Path("/sr/admin.sock")


def test_the_example_is_valid(tmp_path: Path) -> None:
    example = Path(__file__).parents[1] / "config.example.toml"
    path = write(tmp_path / "config.toml", example.read_text())

    assert load_config(path) == Config()


def test_an_unreadable_path_is_a_config_error(tmp_path: Path) -> None:
    path = tmp_path / "config.toml"
    path.mkdir(mode=0o700)

    with pytest.raises(ConfigError, match=str(path)):
        load_config(path)
