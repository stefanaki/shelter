"""How long a failed connection waits before its next attempt (§5.1)."""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Backoff:
    """Restart delays: base, 2·base, 4·base, … up to max."""

    base: float = 2.0
    max: float = 300.0

    def delay(self, attempt: int) -> float:
        # The exponent is capped: a float overflows at 2 ** 1024 (days of failures).
        return min(self.base * 2 ** min(max(attempt - 1, 0), 32), self.max)
