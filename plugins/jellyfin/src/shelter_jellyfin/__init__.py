from shelter_core import Plugin

from shelter_jellyfin.connection import Jellyfin
from shelter_jellyfin.entities import JellyfinLibrary

PLUGIN = Plugin(
    "jellyfin",
    "Jellyfin",
    Jellyfin,
    types=[JellyfinLibrary],
    guidance=(
        "The film and series library. Find a title with media.library.search; browse only "
        "when asked what there is; to find what is new or not yet watched, browse a library "
        "with `sort` or `unwatched`. media.library.detail tells what a title is about and "
        "lists a series' episodes. Films resume where they were left unless resume is false. "
        "Its items play on screen players (the Shelter app on a TV), not on Spotify devices."
    ),
)
