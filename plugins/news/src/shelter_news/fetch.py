"""One conditional GET of a feed, bounded in time and size."""

import asyncio
import time
from dataclasses import dataclass
from email.utils import parsedate_to_datetime
from importlib.metadata import version

import httpx
from shelter_core import OperationFailed, OperationTimeout, describe_error

TIMEOUT = 20.0
MAX_BYTES = 5 * 1024 * 1024
MAX_WAIT = 86400.0  # a Retry-After longer than a day is a day
USER_AGENT = f"Shelter/{version('shelter-news')} (feed reader)"


@dataclass(frozen=True, slots=True)
class Validators:
    etag: str | None = None
    last_modified: str | None = None


@dataclass(frozen=True, slots=True)
class Fresh:
    url: str  # after redirects: relative links resolve against it
    body: bytes
    content_type: str | None
    validators: Validators


@dataclass(frozen=True, slots=True)
class NotModified:
    validators: Validators


class RetryLater(OperationFailed):
    """The feed asked not to be fetched before `until` (epoch seconds)."""

    def __init__(self, status: int, until: float) -> None:
        super().__init__(f"answered {status}; {waiting(until)}")
        self.until = until


def waiting(until: float) -> str:
    return f"waits until {time.strftime('%H:%M', time.localtime(until))}"


async def fetch(http: httpx.AsyncClient, url: str, last: Validators) -> Fresh | NotModified:
    headers = {"User-Agent": USER_AGENT}
    if last.etag:
        headers["If-None-Match"] = last.etag
    if last.last_modified:
        headers["If-Modified-Since"] = last.last_modified
    try:
        async with (
            asyncio.timeout(TIMEOUT),
            http.stream("GET", url, headers=headers, follow_redirects=True) as response,
        ):
            if response.status_code == 304:
                return NotModified(_validators(response, last))
            if response.status_code in (429, 503) and (until := _retry_at(response)):
                raise RetryLater(response.status_code, until)
            if not response.is_success:
                raise OperationFailed(f"answered {response.status_code}")
            body = await _read(response)
            content_type = response.headers.get("Content-Type")
            return Fresh(str(response.url), body, content_type, _validators(response))
    except TimeoutError:
        raise OperationTimeout(f"no answer in {TIMEOUT:g} s") from None
    except httpx.HTTPError as err:
        raise OperationFailed(f"cannot be reached: {describe_error(err)}") from err


async def _read(response: httpx.Response) -> bytes:
    length = response.headers.get("Content-Length")
    if length and length.isdigit() and int(length) > MAX_BYTES:
        raise OperationFailed(_too_large())
    body = bytearray()
    async for chunk in response.aiter_bytes():
        body += chunk
        if len(body) > MAX_BYTES:
            raise OperationFailed(_too_large())
    return bytes(body)


def _too_large() -> str:
    return f"sent more than {MAX_BYTES // 2**20} MB"


def _validators(response: httpx.Response, last: Validators = Validators()) -> Validators:
    # A 304 may leave them out; the last ones still hold.
    return Validators(
        etag=response.headers.get("ETag") or last.etag,
        last_modified=response.headers.get("Last-Modified") or last.last_modified,
    )


def _retry_at(response: httpx.Response) -> float | None:
    value = response.headers.get("Retry-After", "").strip()
    now = time.time()
    if value.isdigit():
        wait = float(value)
    else:
        try:
            wait = parsedate_to_datetime(value).timestamp() - now
        except (TypeError, ValueError):
            return None
    return now + min(max(wait, 0.0), MAX_WAIT)
