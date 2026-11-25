"""The cluster's entities: `k8s.sensor`, a headline number, and `k8s.alerts`, the firing
alerts."""

from collections.abc import Mapping

from pydantic import Field, TypeAdapter, ValidationError, model_validator
from shelter_core import Entity, State

from shelter_k8s.cluster import Alert

_FIELDS = TypeAdapter(dict[str, object])
_ALERTS = TypeAdapter(list[Alert])


class SensorState(State):
    value: int | float | str | None
    unit: str | None = None


class Sensor(Entity[SensorState]):
    def __init__(self, local_id: str, name: str) -> None:
        # Read-only numbers: guests and the TV see the cluster too.
        super().__init__(local_id, name=name, guests=True)


class AlertsState(State):
    # Most severe first, then newest.
    alerts: list[Alert]
    # The alert that started firing last. A resolved alert does not change it, so a state
    # trigger on `latest` fires once per new alert.
    latest: Alert | None = None
    firing: int = Field(default=0, description="How many alerts fire; set from `alerts`")
    critical: int = Field(default=0, description="How many of them are critical")

    @model_validator(mode="before")
    @classmethod
    def _counts(cls, data: object) -> object:
        # Flat counts for the agent's snapshot and state triggers, always from `alerts`.
        if not isinstance(data, Mapping):
            return data
        fields = _FIELDS.validate_python(data)
        try:
            alerts = _ALERTS.validate_python(fields.get("alerts"))
        except ValidationError:
            return fields  # field validation refuses them
        critical = sum(alert.severity == "critical" for alert in alerts)
        return {**fields, "firing": len(alerts), "critical": critical}


class Alerts(Entity[AlertsState]):
    def __init__(self, local_id: str, name: str) -> None:
        super().__init__(local_id, name=name, guests=True)
