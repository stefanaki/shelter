"""Feeds read into entries, through `parse`."""

from pathlib import Path

import pytest
from shelter_core import OperationFailed
from shelter_news.links import normalise
from shelter_news.parse import parse
from shelter_news.summary import MAX_CHARS, summary

FEEDS = Path(__file__).parent / "feeds"
URL = "https://news.example/feed.xml"


def read(name: str) -> bytes:
    return (FEEDS / name).read_bytes()


def test_rss_entries_take_their_guid_date_and_image() -> None:
    feed = parse(read("rss.xml"), url=URL)

    assert feed.title == "Daily Wire Service"
    harbour, council, podcast = feed.entries
    assert harbour.id == "news-1001"
    assert harbour.title == "Harbour reopens after the storm"
    assert harbour.link == "https://news.example/harbour?utm_source=rss"
    assert harbour.published == 1795161600.0  # 2026-11-20 08:00 UTC
    # media:thumbnail, moved to https
    assert harbour.image == "https://img.example/harbour.jpg"
    # an image enclosure; a relative link resolves against the feed's URL
    assert (council.link, council.id) == ("https://news.example/council",) * 2
    assert council.image == "https://img.example/council.png"
    # an audio enclosure is no image; an undated entry has no date
    assert (podcast.image, podcast.published) == (None, None)


def test_summaries_are_plain_text_a_paragraph_a_line_and_whole() -> None:
    harbour, council, _ = parse(read("rss.xml"), url=URL).entries

    assert harbour.summary == "Ships sail again.\nPort says all clear."
    assert council.summary == " ".join(["word"] * 200)


def test_summaries_past_10000_characters_are_cut() -> None:
    cut = summary(" ".join(["word"] * 3000), "A title")

    assert len(cut) == MAX_CHARS
    assert cut.endswith("word…")


def test_javascript_links_are_dropped() -> None:
    titles = [e.title for e in parse(read("rss.xml"), url=URL).entries]

    assert "Click me" not in titles


def test_atom_entries_take_media_content_and_image_enclosures() -> None:
    feed = parse(read("atom.xml"), url="https://science.example/atom")

    assert feed.title == "Science Today"
    comet, lab = feed.entries
    assert comet.id == "urn:science:comet"
    assert comet.title == "Comet visible tonight"
    assert comet.summary == "Look east."
    assert comet.published == 1795165200.0  # published, not updated
    assert comet.image == "https://science.example/comet.jpg"
    # text titles keep what looks like markup
    assert lab.title == "AT&T <rocks> the lab"
    assert lab.published == 1795082400.0  # only updated
    assert lab.image == "https://science.example/lab.jpg"


def test_rdf_entries() -> None:
    feed = parse(read("rdf.xml"), url="https://old.example/rdf")

    assert feed.title == "Old School"
    (entry,) = feed.entries
    assert (entry.id, entry.link) == ("https://old.example/a",) * 2
    assert entry.title == "Still here"
    assert entry.summary == "Plain text."
    assert entry.published == 1794985200.0


def test_images_from_a_bare_media_content_or_the_entry_html() -> None:
    width, video, content, pixel, description = parse(read("images.xml"), url=URL).entries

    assert width.image == "https://img.example/master/2493.jpg?width=140&quality=85"
    assert video.image is None
    assert content.image == "https://img.example/u17.jpg"  # moved to https
    assert pixel.image is None  # a 1x1 tracker and an emoji are no pictures
    assert description.image == "https://img.example/desc.png"
    assert description.summary == "Text after it."


def test_the_widest_picture_up_to_1024_px_else_the_narrowest() -> None:
    sizes, wide, _, _, _, inside, *_ = parse(read("rows.xml"), url=URL).entries

    assert sizes.image == "https://img.example/700.jpg"
    assert wide.image == "https://img.example/2000.jpg"
    assert inside.image == "https://img.example/odd.jpg"  # a width int() refuses is unsized


def test_summaries_drop_links_and_what_repeats_the_title() -> None:
    _, _, hn, repeat, same, inside, wordpress, after, *_ = parse(read("rows.xml"), url=URL).entries

    assert hn.summary == ""  # links are a third of it
    assert repeat.summary == "Μια σπουδαία σελίδα στην ιστορία του ποδοσφαίρου έφτασε…"  # noqa: RUF001
    assert same.summary == ""
    assert inside.summary.startswith("Before A title met inside the story, the council")
    assert wordpress.summary == "The excerpt says what the post is about…"
    assert after.summary == "what happened after the vote last night."


def test_summaries_drop_the_way_to_the_rest() -> None:
    entries = {e.link: e for e in parse(read("rows.xml"), url=URL).entries}

    # The Guardian's "Continue reading..." link
    guardian = entries["https://rows.example/guardian"]
    assert guardian.summary == (
        "Warnings issued all week.\nBeaches and piers were closed last weekend."
    )
    # ERT's "... Περισσότερα" link, then its address
    assert entries["https://rows.example/ert"].summary == "The port was hit at dawn, and the…"
    # a summary that is only the way to the rest
    assert entries["https://rows.example/more"].summary == ""
    # the words in a sentence stay
    assert entries["https://rows.example/words"].summary == "Officials said they would read more."


def test_titles_drop_the_source_an_aggregator_appends() -> None:
    *_, google, votes = parse(read("rows.xml"), url=URL).entries

    # Google News ends each title with " - <source>"; its description is the title again
    assert (google.title, google.summary) == ("Two cold fronts before December", "")
    assert votes.title == "Votes - News 24/7"


def test_a_body_that_is_no_feed_fails() -> None:
    with pytest.raises(OperationFailed, match="not a feed"):
        parse(b"<html><body><p>Hello</body>", url=URL)


def test_a_body_that_names_a_file_is_not_read_from_disk(tmp_path: Path) -> None:
    secret = tmp_path / "feed.xml"
    secret.write_bytes(read("rdf.xml"))

    with pytest.raises(OperationFailed):
        parse(str(secret).encode(), url=URL)


def test_links_compare_without_fragment_tracking_or_host_case() -> None:
    assert normalise("https://News.Example/a?id=1&utm_source=x&fbclid=y&gclid=z#top") == (
        "https://news.example/a?id=1"
    )
