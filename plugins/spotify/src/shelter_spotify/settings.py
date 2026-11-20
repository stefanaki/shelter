"""A Spotify connection's settings: the account, and the Soloist players to run."""

from pathlib import Path
from typing import Self

from pydantic import Field, model_validator
from shelter_core import Secret, Settings

from shelter_spotify.players import SoloistPlayer

LIBRARY = "library"


class SpotifySettings(Settings):
    client_id: str = Field(
        min_length=1, max_length=100, description="Your Spotify developer app's client id"
    )
    refresh_token: Secret[str] | None = Field(
        default=None, description="Set by connecting the account"
    )
    name: str = Field(default="Spotify", min_length=1, max_length=64, description="Shown in the UI")
    players: list[SoloistPlayer] = Field(
        default_factory=list[SoloistPlayer],
        description='Soloist players to run here, e.g. [{"id": "pc", "name": "PC"}]',
    )
    soloist_api_key: Secret[str] | None = Field(
        default=None, description="Soloist API key (developer.spotify.com/dashboard/soloist)"
    )
    soloist_binary: Path = Field(
        default=Path("~/.local/bin/soloist"), description="The Soloist program"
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
