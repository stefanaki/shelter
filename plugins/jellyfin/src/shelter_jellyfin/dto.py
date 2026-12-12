from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_pascal


class Dto(BaseModel):
    """Jellyfin's JSON: PascalCase names, many fields we do not read."""

    model_config = ConfigDict(alias_generator=to_pascal, populate_by_name=True, frozen=True)


class UserData(Dto):
    playback_position_ticks: int = 0
    played: bool = False


class Person(Dto):
    """A `BaseItemPerson`: cast and crew."""

    id: str
    name: str | None = None
    role: str | None = None
    type: str | None = None
    primary_image_tag: str | None = None


class Item(Dto):
    """A `BaseItemDto`. Overview, genres and people come in a list only when asked for in
    `Fields`; the plugin reads them from one item."""

    id: str
    name: str | None = None
    type: str = ""
    path: str | None = None
    provider_ids: dict[str, str | None] = {}
    collection_type: str | None = None
    image_tags: dict[str, str] = {}
    series_id: str | None = None
    series_name: str | None = None
    series_primary_image_tag: str | None = None
    season_id: str | None = None
    season_name: str | None = None
    backdrop_image_tags: list[str] = []
    parent_backdrop_item_id: str | None = None
    parent_backdrop_image_tags: list[str] = []
    parent_index_number: int | None = None
    index_number: int | None = None
    production_year: int | None = None
    child_count: int | None = None
    run_time_ticks: int | None = None
    user_data: UserData = UserData()
    overview: str | None = None
    genres: list[str] = []
    community_rating: float | None = None
    official_rating: str | None = None
    people: list[Person] = []


class ItemPage(Dto):
    items: list[Item]
    total_record_count: int | None = None

    @property
    def total(self) -> int:
        return len(self.items) if self.total_record_count is None else self.total_record_count


class MediaStream(Dto):
    index: int
    type: str
    display_title: str | None = None
    language: str | None = None
    delivery_method: str | None = None
    delivery_url: str | None = None


class MediaSourceInfo(Dto):
    id: str
    container: str | None = None
    supports_direct_play: bool = False
    transcoding_url: str | None = None
    media_streams: list[MediaStream] = []
    default_audio_stream_index: int | None = None
    default_subtitle_stream_index: int | None = None


class PlaybackInfo(Dto):
    media_sources: list[MediaSourceInfo] = []
    play_session_id: str | None = None


class SystemInfo(Dto):
    server_name: str | None = None
    version: str | None = None
