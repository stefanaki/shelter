"""RSS 2.0, Atom and RDF feeds into typed entries. `feedparser` is untyped; it stays here."""

import calendar
import io
import re
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import cast

import feedparser  # pyright: ignore[reportMissingTypeStubs]
from shelter_core import OperationFailed, describe_error

from shelter_news.links import safe_image, safe_link

SUMMARY_CHARS = 300
BLOCKS = frozenset(
    {"address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "figcaption"}
    | {"figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "img", "li"}
    | {"ol", "p", "pre", "section", "table", "td", "th", "tr", "ul"}
)

type Fields = Mapping[str, object]


@dataclass(frozen=True, slots=True)
class Entry:
    id: str
    title: str
    link: str
    published: float | None  # epoch seconds
    summary: str
    image: str | None


@dataclass(frozen=True, slots=True)
class Parsed:
    title: str | None
    entries: tuple[Entry, ...]


def parse(body: bytes, *, url: str, content_type: str | None = None) -> Parsed:
    """The feed in `body`, fetched from `url`, which resolves its relative links. Entries
    without a title or an `http(s)` link are left out."""
    headers = {"content-location": url}
    if content_type:
        headers["content-type"] = content_type
    # A stream, never bytes: feedparser opens bytes that name a file.
    try:
        result = cast(
            Fields,
            feedparser.parse(io.BytesIO(body), response_headers=headers),  # pyright: ignore[reportUnknownMemberType]
        )
    except Exception as err:  # untyped: whatever it raises, this feed fails, not the poll
        raise OperationFailed(f"cannot be read: {describe_error(err)}") from err
    raw = _dicts(result, "entries")
    if not raw and result.get("bozo"):
        raise OperationFailed(f"not a feed: {result.get('bozo_exception')}")
    feed = cast(Fields, result.get("feed") or {})
    entries = (_entry(e) for e in raw)
    return Parsed(
        title=_text(feed, "title") or None,
        entries=tuple(e for e in entries if e is not None),
    )


def _entry(fields: Fields) -> Entry | None:
    link = safe_link(_str(fields, "link"))
    title = _text(fields, "title")
    if link is None or not title:
        return None
    return Entry(
        id=_str(fields, "id") or link,
        title=title,
        link=link,
        published=_date(fields),
        summary=_cut(_text(fields, "summary")),
        image=_image(fields),
    )


def _date(fields: Fields) -> float | None:
    for key in ("published_parsed", "updated_parsed", "created_parsed"):
        parsed = fields.get(key)
        if isinstance(parsed, time.struct_time):
            return float(calendar.timegm(parsed))
    return None


def _image(fields: Fields) -> str | None:
    """The `media:thumbnail`, an image `media:content`, or an image enclosure."""
    candidates = [_str(t, "url") for t in _dicts(fields, "media_thumbnail")]
    candidates += [
        _str(c, "url")
        for c in _dicts(fields, "media_content")
        if c.get("medium") == "image" or (_str(c, "type") or "").startswith("image/")
    ]
    candidates += [
        _str(e, "href")
        for e in _dicts(fields, "enclosures")
        if (_str(e, "type") or "").startswith("image/")
    ]
    return next((image for c in candidates if (image := safe_image(c))), None)


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in BLOCKS:
            self.parts.append(" ")  # <p>a</p><p>b</p> reads "a b"

    def handle_endtag(self, tag: str) -> None:
        if tag in BLOCKS:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def _text(fields: Fields, key: str) -> str:
    value = _str(fields, key) or ""
    detail = fields.get(f"{key}_detail")
    if isinstance(detail, Mapping) and cast(Fields, detail).get("type") == "text/plain":
        return " ".join(value.split())  # "AT&T <rocks>" is text, not markup
    return plain(value)


def plain(html: str | None) -> str:
    """The text of an HTML fragment, its whitespace collapsed."""
    if not html:
        return ""
    reader = _Text()
    reader.feed(html)
    reader.close()
    return re.sub(r"\s+", " ", "".join(reader.parts)).strip()


def _cut(text: str) -> str:
    if len(text) <= SUMMARY_CHARS:
        return text
    return text[: SUMMARY_CHARS - 1].rstrip() + "…"


def _str(fields: Fields, key: str) -> str | None:
    value = fields.get(key)
    return value if isinstance(value, str) else None


def _dicts(fields: Fields, key: str) -> list[Fields]:
    value = fields.get(key)
    if not isinstance(value, list):
        return []
    return [cast(Fields, v) for v in cast(Sequence[object], value) if isinstance(v, Mapping)]
