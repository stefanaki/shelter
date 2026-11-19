"""Pairing requests (§5.5).

1. A new client asks to pair. It gets a 6-digit code to show and a secret only it holds.
2. An owner approves the code with a role, or denies it.
3. The client collects the result with its secret. Only then is the client created.

Requests live in memory and expire; a hub restart cancels them.
"""

import dataclasses
import logging
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from shelter_core import NotFound, PermissionDenied

from shelter.caller import Role

log = logging.getLogger(__name__)

TTL = 10 * 60.0
MAX_PENDING = 20
_NAME_LENGTH = 100

type PairingStatus = Literal["pending", "approved", "denied"]


@dataclass(frozen=True, slots=True)
class PairingRequest:
    id: str
    code: str
    name: str
    secret: str = dataclasses.field(repr=False)
    created_at: float
    expires_at: float
    status: PairingStatus = "pending"
    role: Role | None = None


class Pairing:
    def __init__(
        self, clock: Callable[[], float], *, ttl: float = TTL, max_pending: int = MAX_PENDING
    ) -> None:
        self._clock = clock
        self._ttl = ttl
        self._max = max_pending
        self._requests: dict[str, PairingRequest] = {}
        self._listeners: list[Callable[[], None]] = []

    def on_change(self, listener: Callable[[], None]) -> None:
        """Call `listener()` when a request is created, approved or denied."""
        self._listeners.append(listener)

    def create(self, name: str) -> PairingRequest:
        self._expire()
        if len(self._requests) >= self._max:
            raise PermissionDenied("too many pairing requests; try again later")
        taken = {r.code for r in self._requests.values()}
        code = _code()
        while code in taken:
            code = _code()
        now = self._clock()
        request = PairingRequest(
            id=secrets.token_urlsafe(9),
            code=code,
            name=name.strip()[:_NAME_LENGTH] or "New device",
            secret=secrets.token_urlsafe(32),
            created_at=now,
            expires_at=now + self._ttl,
        )
        self._requests[request.id] = request
        log.info("%r asks to pair", request.name)
        self._changed()
        return request

    def pending(self) -> list[PairingRequest]:
        self._expire()
        return [r for r in self._requests.values() if r.status == "pending"]

    def approve(self, code: str, role: Role, name: str | None = None) -> PairingRequest:
        request = self._pending(code)
        changed = dataclasses.replace(
            request,
            status="approved",
            role=role,
            name=(name or "").strip()[:_NAME_LENGTH] or request.name,
        )
        self._requests[request.id] = changed
        log.info("pairing of %r approved as %s", changed.name, role)
        self._changed()
        return changed

    def deny(self, code: str) -> PairingRequest:
        request = self._pending(code)
        changed = self._requests[request.id] = dataclasses.replace(request, status="denied")
        log.info("pairing of %r denied", request.name)
        self._changed()
        return changed

    def check(self, request_id: str, secret: str) -> PairingRequest:
        """The result for the client that asked. A finished request is collected only once."""
        self._expire()
        request = self._requests.get(request_id)
        if request is None or not secrets.compare_digest(request.secret.encode(), secret.encode()):
            raise NotFound("unknown or expired pairing request")
        if request.status != "pending":
            del self._requests[request_id]
        return request

    def _pending(self, code: str) -> PairingRequest:
        self._expire()
        for request in self._requests.values():
            if request.code == code.strip() and request.status == "pending":
                return request
        raise NotFound(f"no pending pairing request with code {code}")

    def _changed(self) -> None:
        for listener in list(self._listeners):
            try:
                listener()
            except Exception:
                log.exception("pairing listener failed")

    def _expire(self) -> None:
        now = self._clock()
        self._requests = {k: r for k, r in self._requests.items() if r.expires_at > now}


def _code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"
