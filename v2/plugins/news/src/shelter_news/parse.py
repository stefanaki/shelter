"""RSS 2.0, Atom and RDF feeds into typed entries. `feedparser` is untyped; it stays here."""

import calendar
import io
import re
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from html.parser import HTMLParser
from itertools import chain
from typing import cast
from urllib.parse import urlsplit

import feedparser  # pyright: ignore[reportMissingTypeStubs]
from shelter_core import OperationFailed, describe_error

from shelter_news.links import safe_image, safe_link
from shelter_news.summary import summary

# Bump when a change alters parsed entries (here or in summary.py): a start then parses
# every feed again.
PARSER_VERSION = 6
MAX_WIDTH = 1024  # px; a wider picture only costs the phone
BREAK = "\u2029"  # PARAGRAPH SEPARATOR: where a block starts or ends
IMAGE_PATH = re.compile(r"\.(jpe?g|png|gif|webp|avif)$", re.IGNORECASE)
EMOJI = frozenset({"wp-smiley", "emoji"})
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
    title = _title(fields)
    if link is None or not title:
        return None
    return Entry(
        id=_str(fields, "id") or link,
        title=title,
        link=link,
        published=_date(fields),
        summary=summary(_text(fields, "summary", paragraphs=True), title),
        image=_image(fields),
    )


def _title(fields: Fields) -> str:
    """The title, without the " - <source>" an aggregator (Google News) ends it with."""
    title = _text(fields, "title")
    source = fields.get("source")
    name = _text(cast(Fields, source), "title") if isinstance(source, Mapping) else ""
    return title.removesuffix(f" - {name}") if name else title


def _date(fields: Fields) -> float | None:
    for key in ("published_parsed", "updated_parsed", "created_parsed"):
        parsed = fields.get(key)
        if isinstance(parsed, time.struct_time):
            return float(calendar.timegm(parsed))
    return None


def _image(fields: Fields) -> str | None:
    """A `media:thumbnail` or an image `media:content`, the widest up to MAX_WIDTH first;
    else an image enclosure, or the first image in the entry's HTML."""
    html = [_str(c, "value") for c in _dicts(fields, "content")] + [_str(fields, "summary")]
    media = [*_dicts(fields, "media_thumbnail")]
    media += [c for c in _dicts(fields, "media_content") if _is_image(c)]
    candidates = chain(
        (_str(m, "url") for m in sorted(media, key=_by_width)),
        (
            _str(e, "href")
            for e in _dicts(fields, "enclosures")
            if (_str(e, "type") or "").startswith("image/")
        ),
        (_first_image(h) for h in html if h),  # parsed only when nothing above passes
    )
    return next((image for c in candidates if (image := safe_image(c))), None)


def _by_width(media: Fields) -> tuple[int, int]:
    """Sized up to MAX_WIDTH, widest first; then wider ones, narrowest first; then unsized."""
    width = _str(media, "width") or ""
    if not re.fullmatch(r"[0-9]{1,6}", width):  # not isdigit(): it passes "²", which int() refuses
        return (2, 0)
    return (0, -int(width)) if int(width) <= MAX_WIDTH else (1, int(width))


def _is_image(content: Fields) -> bool:
    medium, kind = content.get("medium"), _str(content, "type")
    if medium == "image" or (kind or "").startswith("image/"):
        return True
    # Some feeds (The Guardian's) give a picture's URL and width, with no medium or type.
    url = urlsplit(_str(content, "url") or "")
    return medium is None and kind is None and IMAGE_PATH.search(url.path) is not None


class _FirstImage(HTMLParser):
    """The first picture: not a tracking pixel (WordPress's 1x1 `b.gif`) or an emoji."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.src: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "img" or self.src is not None:
            return
        found = dict(attrs)
        tiny = any((found.get(side) or "").strip() in ("0", "1") for side in ("width", "height"))
        emoji = bool(EMOJI.intersection((found.get("class") or "").split()))
        if not tiny and not emoji:
            self.src = found.get("src")


def _first_image(html: str) -> str | None:
    reader = _FirstImage()
    reader.feed(html)
    reader.close()
    return reader.src


class _Text(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in BLOCKS:
            self.parts.append(BREAK)  # <p>a</p><p>b</p> reads "a b", or two paragraphs

    def handle_endtag(self, tag: str) -> None:
        if tag in BLOCKS:
            self.parts.append(BREAK)

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def _text(fields: Fields, key: str, *, paragraphs: bool = False) -> str:
    value = _str(fields, key) or ""
    detail = fields.get(f"{key}_detail")
    if isinstance(detail, Mapping) and cast(Fields, detail).get("type") == "text/plain":
        return " ".join(value.split())  # "AT&T <rocks>" is text, not markup
    if not paragraphs:
        return " ".join(_read(value).split())  # split() takes BREAK for whitespace
    blocks = (" ".join(block.split()) for block in _read(value).split(BREAK))
    return "\n".join(block for block in blocks if block)


def _read(html: str) -> str:
    reader = _Text()
    reader.feed(html)
    reader.close()
    return "".join(reader.parts)


def _str(fields: Fields, key: str) -> str | None:
    value = fields.get(key)
    return value if isinstance(value, str) else None


def _dicts(fields: Fields, key: str) -> list[Fields]:
    value = fields.get(key)
    if not isinstance(value, list):
        return []
    return [cast(Fields, v) for v in cast(Sequence[object], value) if isinstance(v, Mapping)]
