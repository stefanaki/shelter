"""The Spotify Web API's JSON, as far as the plugin reads it."""

from pydantic import BaseModel, ConfigDict, RootModel, field_validator


class Dto(BaseModel):
    """Spotify's JSON has many fields the plugin does not read."""

    model_config = ConfigDict(frozen=True)


class Token(Dto):
    access_token: str
    expires_in: float = 3600
    refresh_token: str | None = None
    scope: str | None = None  # space-separated; the scopes the account granted


class User(Dto):
    id: str
    display_name: str | None = None


class Image(Dto):
    url: str
    width: int | None = None


class Named(Dto):
    name: str = ""
    uri: str = ""


class Album(Dto):
    uri: str
    name: str = ""
    # Spotify sends null for a list it has nothing in.
    images: list[Image] | None = None
    artists: list[Named] | None = None
    release_date: str | None = None  # "1965", "1965-06" or "1965-06-01"
    genres: list[str] | None = None


class Artist(Dto):
    uri: str
    name: str = ""
    images: list[Image] | None = None
    genres: list[str] | None = None


class Playlist(Dto):
    uri: str
    name: str = ""
    images: list[Image] | None = None
    owner: User | None = None
    collaborative: bool = False
    description: str | None = None  # may hold HTML links and entities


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
    total: int | None = None

    @field_validator("items", mode="before")
    @classmethod
    def _drop_nulls(cls, items: object) -> object:
        return [i for i in items if i is not None] if isinstance(items, list) else items  # pyright: ignore[reportUnknownVariableType]


class FullAlbum(Album):
    """An album as `/albums/{id}` sends it: with its first page of tracks."""

    tracks: Page[Track] | None = None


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
    shuffle_state: bool | None = None
    repeat_state: str | None = None  # off, context or track


class Queue(Dto):
    """What plays next on the account's active device."""

    queue: list[Track | None] = []


class Contains(RootModel[list[bool]]):
    """Whether each URI asked about is in the library, in the order asked."""

    model_config = ConfigDict(frozen=True)


class ErrorBody(Dto):
    status: int | None = None
    message: str | None = None
    reason: str | None = None


class ErrorAnswer(Dto):
    """An error from the Web API (`error` an object) or the accounts service (a string)."""

    error: ErrorBody | str | None = None
    error_description: str | None = None
