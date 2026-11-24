from shelter_core import Plugin

from shelter_news.connection import News
from shelter_news.entities import Feed

PLUGIN = Plugin(
    "news",
    "News (RSS and Atom)",
    News,
    types=[Feed],
    start_timeout=60,  # every feed at once, each up to fetch.TIMEOUT, then parsing
    guidance=(
        "A news.feed entity is one group of news feeds; its snapshot shows count, "
        "latest_title and latest_at. For a group's headlines, call state on its entity: "
        "`items` lists each article's title, source, published, link and summary, newest "
        "first."
    ),
)
