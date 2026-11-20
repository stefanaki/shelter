"""The k8s plugin's entity types: `k8s.sensor` (a headline number) and `k8s.alerts`."""

from shelter_core import EntityType, Value

MAX_DESCRIBED = 10  # alerts in the agent's home snapshot


class Sensor(EntityType, capabilities={"numeric", "text"}):
    value: int | float | str | None
    unit: str | None = None

    def describe(self) -> str:
        if self.value is None:
            return "no value"
        value = round(self.value, 2) if isinstance(self.value, float) else self.value
        return f"{value} {self.unit}" if self.unit else str(value)


class Alert(Value):
    """A firing alert, from Prometheus Alertmanager."""

    id: str  # stable while the alert fires (Alertmanager fingerprint)
    name: str
    severity: str  # critical | warning | info | none | ...
    summary: str = ""
    namespace: str | None = None
    since: float  # unix seconds


class Alerts(EntityType):
    # Most severe first, then newest.
    alerts: list[Alert]
    # The alert that started firing last. A resolved alert does not change it, so a state
    # trigger on `latest` fires once per new alert (the alert toast automation, §6.1).
    latest: Alert | None = None

    def describe(self) -> str:
        if not self.alerts:
            return "none firing"
        parts = [f"{len(self.alerts)} firing"]
        for alert in self.alerts[:MAX_DESCRIBED]:
            where = f", namespace {alert.namespace}" if alert.namespace else ""
            summary = f": {alert.summary[:160]}" if alert.summary else ""
            parts.append(f"{alert.name} ({alert.severity}{where}){summary}")
        if len(self.alerts) > MAX_DESCRIBED:
            parts.append(f"and {len(self.alerts) - MAX_DESCRIBED} more")
        return "; ".join(parts)
