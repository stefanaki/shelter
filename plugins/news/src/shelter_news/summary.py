"""An entry's summary, for its row and its sheet: plain text that adds to the title, or
nothing."""

import re

SUMMARY_CHARS = 800  # the sheet shows it all; a row, two lines
MIN_CHARS = 20
LINK = re.compile(r"https?://\S+")
TAIL_CHARS = 40  # what may follow a repeated title: an edge and the feed's name
EDGE = " -\u2013\u2014:|"  # what joins a title to the text around it: dashes, a colon, a bar


def summary(text: str, title: str) -> str:
    """`text` (plain, its whitespace collapsed) without a title it starts with, or one it
    ends with before at most the feed's name (Ναυτεμπορική), cut to SUMMARY_CHARS. Empty
    when links make up a third of it (Hacker News' "Article URL: …"), or when what is left
    beside the title is short."""
    if not text or 3 * sum(len(link) for link in LINK.findall(text)) >= len(text):
        return ""
    folded = text.lower()
    # lower() may change the length (İ), and then an index would not map back to `text`.
    if not title or len(folded) != len(text):
        return _cut(text)
    found = [m.start() for m in re.finditer(rf"(?<!\w){re.escape(title.lower())}(?!\w)", folded)]
    if found and found[0] == 0:
        text = text[len(title) :].lstrip(EDGE + ".")
    elif found and len(text) - found[-1] - len(title) <= TAIL_CHARS:
        # WordPress ends with "The post <title> appeared first on <site>."
        text = re.sub(r"\s*\bThe post$", "", text[: found[-1]].rstrip(EDGE))
    else:
        return _cut(text)
    return _cut(text) if len(text) >= MIN_CHARS else ""


def _cut(text: str) -> str:
    if len(text) <= SUMMARY_CHARS:
        return text
    return text[: SUMMARY_CHARS - 1].rstrip() + "…"
