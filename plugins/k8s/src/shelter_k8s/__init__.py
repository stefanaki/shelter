from shelter_core import Plugin

from shelter_k8s.connection import K8s
from shelter_k8s.entities import Alerts, Sensor

PLUGIN = Plugin(
    "k8s",
    "Kubernetes",
    K8s,
    types=[Sensor, Alerts],
    start_timeout=60,  # five cluster calls of up to TIMEOUT each
    guidance=(
        "k8s.sensor entities hold the cluster's headline numbers and k8s.alerts its firing "
        "alerts; the app's Cluster page has the charts. Use k8s.query_prometheus only for "
        "questions those do not answer; it is read-only."
    ),
)
