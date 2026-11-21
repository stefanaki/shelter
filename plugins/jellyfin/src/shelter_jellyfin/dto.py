"""Jellyfin's JSON, read into the fields the plugin uses."""

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_pascal


class Dto(BaseModel):
    """Jellyfin's JSON: PascalCase names, many fields we do not read."""

    model_config = ConfigDict(alias_generator=to_pascal, populate_by_name=True, frozen=True)


class UserData(Dto):
    playback_position_ticks: int = 0
    played: bool = False


class Item(Dto):
    """A `BaseItemDto`."""

    id: str
    name: str | None = None
    type: str = ""
    collection_type: str | None = None
    image_tags: dict[str, str] = {}
    series_id: str | None = None
    series_name: str | None = None
    series_primary_image_tag: str | None = None
    parent_index_number: int | None = None
    index_number: int | None = None
    production_year: int | None = None
    child_count: int | None = None
    run_time_ticks: int | None = None
    user_data: UserData = UserData()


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
