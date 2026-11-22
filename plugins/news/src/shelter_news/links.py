"""Links and images from feeds: which pass, and the form that compares them."""

from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

TRACKING = frozenset({"fbclid", "gclid"})


def safe_link(url: str | None) -> str | None:
    """`url` if it is an absolute `http` or `https` link; `javascript:` and the rest fail."""
    if not url:
        return None
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname:
        return None
    return urlunsplit(parts)


def safe_image(url: str | None) -> str | None:
    """An image link that passes, on `https`: a hub served over HTTPS would show an `http`
    image as mixed content."""
    link = safe_link(url)
    if link is None:
        return None
    parts = urlsplit(link)
    return urlunsplit(parts._replace(scheme="https"))


def normalise(link: str) -> str:
    """The form two links compare in: no fragment, no tracking parameters, a lower-case host."""
    parts = urlsplit(link)
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in TRACKING
    ]
    return urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), parts.path, urlencode(query), "")
    )
