"""An entry's summary, for its row and its sheet: plain text that adds to the title, a
paragraph a line, or nothing."""

import re

MAX_CHARS = 10_000  # far past any excerpt: a longer one is the article, and every client gets it
MIN_CHARS = 20
LINK = re.compile(r"https?://\S+")
TAIL_CHARS = 40  # what may follow a repeated title: an edge and the feed's name
EDGE = " -\u2013\u2014:|\n"  # what joins a title to the text around it: dashes, a colon, a bar
# The way to the rest that ends an excerpt: "Continue reading...", "Read more at <site>".
READ_MORE = re.compile(
    r"\s*(?:continue reading|keep reading|read more|read the (?:full|rest of the) (?:story|article)"
    r"|διαβάστε (?:περισσότερα|ακόμη|ακόμα|τη συνέχεια)|δείτε περισσότερα)"
    r"(?:\s+(?:at|on|στο|στην|σε)\s.*)?\s*(?:\.{3}|…|»|\u203a|→)?$",
    re.IGNORECASE,
)
# A one-word link after the excerpt's ellipsis: ERT's "... Περισσότερα".
MORE = re.compile(r"(\.{3}|…)\s*(?:more|περισσότερα|συνέχεια)$", re.IGNORECASE)
SITE = re.compile(r"(?:https?://|www\.)\S+")  # a paragraph that is only an address
ELLIPSIS = re.compile(r"\s*(?:\[(?:\.{3}|…)\]|\.{3}|…)$")  # "[…]", "[...]", " ..."


def summary(text: str, title: str) -> str:
    """`text` (plain, a paragraph a line) without the way to the rest it ends with, and
    without a title it starts with, or one it ends with before at most the feed's name
    (Ναυτεμπορική). Empty when links make up a third of it (Hacker News' "Article URL: …"),
    or when what is left beside the title is short."""
    if not text or 3 * sum(len(link) for link in LINK.findall(text)) >= len(text):
        return ""
    text = _without_read_more(text)
    shown = _without_title(text, title)
    if shown is None:
        shown = text
    elif len(shown) < MIN_CHARS:
        return ""
    shown = ELLIPSIS.sub("…", shown)
    if len(shown) <= MAX_CHARS:
        return shown
    return shown[: MAX_CHARS - 1].rstrip() + "…"


def _without_read_more(text: str) -> str:
    paragraphs = text.split("\n")
    while paragraphs and SITE.fullmatch(paragraphs[-1]):  # ERT ends with "www.ertnews.gr"
        paragraphs.pop()
    while paragraphs:
        last = MORE.sub(r"\1", READ_MORE.sub("", paragraphs[-1])).rstrip()
        if last:
            paragraphs[-1] = last
            break
        paragraphs.pop()
    return "\n".join(paragraphs)


def _without_title(text: str, title: str) -> str | None:
    """`text` without the title it starts with, or ends with before at most TAIL_CHARS; None
    when it does neither."""
    folded = text.lower()
    # lower() may change the length (İ), and then an index would not map back to `text`.
    if not title or len(folded) != len(text):
        return None
    found = [m.start() for m in re.finditer(rf"(?<!\w){re.escape(title.lower())}(?!\w)", folded)]
    if found and found[0] == 0:
        return text[len(title) :].lstrip(EDGE + ".")
    if found and len(text) - found[-1] - len(title) <= TAIL_CHARS:
        # WordPress ends with "The post <title> appeared first on <site>."
        return re.sub(r"\s*\bThe post$", "", text[: found[-1]].rstrip(EDGE))
    return None
