"""A Spotify connection's settings: the account, the Soloist players to run, and which other
Connect devices are players."""

from pathlib import Path
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator
from shelter_core import Secret, Settings
from shelter_core.forms import Group, Managed

LIBRARY = "library"
LOCAL_ID = r"^[a-z][a-z0-9_]*$"
ACCOUNT = Group("Account")
SOLOIST = Group("Soloist players")
OTHERS = Group("Other devices")


class SoloistPlayer(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    id: str = Field(
        pattern=LOCAL_ID,
        description="Local ID: pc gives the player spotify.pc",
        examples=["pc"],
    )
    name: str = Field(
        min_length=1, max_length=64, description="Its name in Spotify", examples=["PC"]
    )
    data_dir: Path | None = Field(
        default=None,
        title="Data folder",
        description="Where it keeps its login. Default: Soloist's own "
        "(~/.local/share/soloist) for the first player, ~/.local/share/soloist-<id> after",
    )
    pipewire_device: str | None = Field(
        default=None,
        title="PipeWire node",
        description="Where it plays. Default: the default output",
    )


class SpotifySettings(Settings):
    client_id: Annotated[str, ACCOUNT] = Field(
        min_length=1,
        max_length=100,
        description="Your Spotify developer app's client ID",
        examples=["4f1c2b…"],
    )
    refresh_token: Annotated[Secret[str] | None, Managed(), ACCOUNT] = Field(
        default=None, title="Spotify account", description="Set when you connect the account"
    )
    name: str = Field(default="Spotify", min_length=1, max_length=64, description="Shown in the UI")
    players: Annotated[list[SoloistPlayer], SOLOIST] = Field(
        default_factory=list[SoloistPlayer], description="Soloist players to run on this machine"
    )
    soloist_api_key: Annotated[Secret[str] | None, SOLOIST] = Field(
        default=None, description="From developer.spotify.com/dashboard/soloist"
    )
    soloist_binary: Annotated[Path, SOLOIST] = Field(
        default=Path("~/.local/bin/soloist"), title="Soloist program"
    )
    other_devices: Annotated[bool, OTHERS] = Field(
        default=True,
        title="Show as players",
        description="Other Spotify Connect devices, such as a phone",
    )
    ignore: Annotated[list[str], OTHERS] = Field(
        default_factory=list[str],
        title="Ignored devices",
        description="Spotify device names never shown as players",
        examples=[["Kitchen"]],
    )

    @model_validator(mode="after")
    def _distinct_players(self) -> Self:
        ids = [p.id for p in self.players]
        if len(set(ids)) != len(ids) or LIBRARY in ids:
            raise ValueError(f"player ids must be distinct and not {LIBRARY!r}")
        names = [p.name.casefold() for p in self.players]
        if len(set(names)) != len(names):
            raise ValueError("Soloist players need distinct names")
        return self
