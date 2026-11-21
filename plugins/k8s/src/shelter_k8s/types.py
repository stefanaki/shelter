"""The k8s plugin's entity types: `k8s.sensor` (a headline number) and `k8s.alerts`."""

from collections.abc import Sequence
from typing import cast

from pydantic import Field, model_validator
from shelter_core import EntityType, Timestamp, Value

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
    since: Timestamp


class Alerts(EntityType):
    # Most severe first, then newest.
    alerts: list[Alert]
    # The alert that started firing last. A resolved alert does not change it, so a state
    # trigger on `latest` fires once per new alert (the alert toast automation, §6.1).
    latest: Alert | None = None
    firing: int = Field(default=0, description="How many alerts fire; set from `alerts`")
    critical: int = Field(default=0, description="How many of them are critical")

    @model_validator(mode="before")
    @classmethod
    def _counts(cls, data: object) -> object:
        # Flat counts, for the agent's snapshot and state triggers.
        if not isinstance(data, dict):
            return data
        fields = cast(dict[str, object], data)
        alerts = fields.get("alerts")
        if not isinstance(alerts, (list, tuple)):
            return fields
        severities: list[object] = []
        # Anything else is not an alert; field validation refuses it.
        for a in cast(Sequence[object], alerts):
            if isinstance(a, Alert):
                severities.append(a.severity)
            elif isinstance(a, dict):
                severities.append(cast(dict[str, object], a).get("severity"))
        return {**fields, "firing": len(severities), "critical": severities.count("critical")}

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
