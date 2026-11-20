"""The Spotify Web API's JSON, as far as the plugin reads it."""

from pydantic import BaseModel, ConfigDict, field_validator


class Dto(BaseModel):
    """Spotify's JSON has many fields the plugin does not read."""

    model_config = ConfigDict(frozen=True)


class Token(Dto):
    access_token: str
    expires_in: float = 3600
    refresh_token: str | None = None


class User(Dto):
    id: str
    display_name: str | None = None


class Image(Dto):
    url: str
    width: int | None = None


class Named(Dto):
    name: str = ""


class Album(Dto):
    uri: str
    name: str = ""
    # Spotify sends null for a list it has nothing in.
    images: list[Image] | None = None
    artists: list[Named] | None = None


class Artist(Dto):
    uri: str
    name: str = ""
    images: list[Image] | None = None


class Playlist(Dto):
    uri: str
    name: str = ""
    images: list[Image] | None = None
    owner: User | None = None
    collaborative: bool = False


class Track(Dto):
    """A track, or an episode in a playlist (no album or artists)."""

    uri: str
    name: str = ""
    duration_ms: int | None = None
    artists: list[Named] | None = None
    album: Album | None = None


class Page[T](Dto):
    """A paging object. Spotify lists an item it cannot show (a removed playlist) as null."""

    items: list[T]
    next: str | None = None

    @field_validator("items", mode="before")
    @classmethod
    def _drop_nulls(cls, items: object) -> object:
        return [i for i in items if i is not None] if isinstance(items, list) else items  # pyright: ignore[reportUnknownVariableType]


class SavedAlbum(Dto):
    album: Album


class SavedTrack(Dto):
    track: Track


class PlaylistEntry(Dto):
    # `item` replaced `track` in 2025; older answers still carry `track`.
    item: Track | None = None
    track: Track | None = None

    @property
    def content(self) -> Track | None:
        return self.item or self.track


class SearchResult(Dto):
    artists: Page[Artist] | None = None
    albums: Page[Album] | None = None
    playlists: Page[Playlist] | None = None
    tracks: Page[Track] | None = None


class Device(Dto):
    """A Spotify Connect device; Spotify gives some of them no id."""

    id: str | None = None
    name: str = ""
    volume_percent: int | None = None


class Devices(Dto):
    devices: list[Device]


class Context(Dto):
    uri: str


class Playback(Dto):
    """What plays on the account, and on which device."""

    device: Device | None = None
    is_playing: bool = False
    progress_ms: int | None = None
    # null for an episode, an ad, or while Spotify is between tracks
    item: Track | None = None
    context: Context | None = None


class ErrorBody(Dto):
    status: int | None = None
    message: str | None = None
    reason: str | None = None


class ErrorAnswer(Dto):
    """An error from the Web API (`error` an object) or the accounts service (a string)."""

    error: ErrorBody | str | None = None
    error_description: str | None = None
