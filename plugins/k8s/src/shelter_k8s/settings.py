import ssl
from typing import Annotated

from pydantic import Field, field_validator
from shelter_core import Secret, Settings
from shelter_core.forms import ADVANCED, Group, Multiline, Unit

SERVICE = r"^[^/\s]+/[^/\s]+:\d+$"  # <namespace>/<service>:<port>
CLUSTER = Group("Cluster")
MONITORING = Group("Monitoring")


class K8sSettings(Settings):
    server: Annotated[str, CLUSTER] = Field(
        title="API server",
        description="The Kubernetes API's URL",
        examples=["https://10.42.0.232:6443"],
    )
    token: Annotated[Secret[str], CLUSTER] = Field(description="A read-only ServiceAccount token")
    ca_cert: Annotated[str | None, Multiline(code=True), CLUSTER] = Field(
        None,
        title="CA certificate",
        description="The cluster CA in PEM, from the token Secret's ca.crt",
        examples=["-----BEGIN CERTIFICATE-----"],
    )
    prometheus: Annotated[str, MONITORING] = Field(
        "monitoring/kube-prometheus-kube-prome-prometheus:9090",
        pattern=SERVICE,
        description="The Prometheus service, as namespace/service:port",
    )
    alertmanager: Annotated[str, MONITORING] = Field(
        "monitoring/kube-prometheus-kube-prome-alertmanager:9093",
        pattern=SERVICE,
        description="The Alertmanager service, as namespace/service:port",
    )
    ignore_alerts: Annotated[list[str], MONITORING] = Field(
        default_factory=lambda: ["Watchdog", "InfoInhibitor"],
        title="Ignored alerts",
        description="Alert names never shown: heartbeats that always fire",
    )
    poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        30, ge=10, le=600, title="Poll interval"
    )
    alerts_poll_seconds: Annotated[int, Unit("s"), ADVANCED] = Field(
        15, ge=5, le=300, title="Alerts poll interval"
    )

    @field_validator("ca_cert")
    @classmethod
    def _readable(cls, pem: str | None) -> str | None:
        if pem:
            try:
                ssl.create_default_context(cadata=pem)
            except (ssl.SSLError, ValueError) as err:
                raise ValueError(f"not a PEM certificate: {err}") from None
        return pem or None
