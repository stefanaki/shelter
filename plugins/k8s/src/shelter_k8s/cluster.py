"""Talking to the cluster: the Kubernetes API, and Prometheus and Alertmanager through the
API server's service proxy. One endpoint and one read-only ServiceAccount token cover all three.
"""

import asyncio
import contextlib
from collections.abc import Generator
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal

import httpx
from pydantic import BaseModel, ValidationError
from shelter_core import (
    InvalidArguments,
    OperationFailed,
    OperationTimeout,
    Timestamp,
    Value,
    describe_error,
)

TIMEOUT = 10.0


class Alert(Value):
    """A firing alert, from Prometheus Alertmanager."""

    id: str  # the Alertmanager fingerprint, stable while the alert fires
    name: str
    severity: str  # critical | warning | info | none | ...
    summary: str = ""
    namespace: str | None = None
    since: Timestamp


@dataclass(frozen=True, slots=True)
class Pod:
    namespace: str
    name: str
    phase: str  # Pending | Running | Succeeded | Failed | Unknown
    ready: bool  # all containers ready
    reason: str  # most telling reason: CrashLoopBackOff, ImagePullBackOff, OOMKilled, ...
    restarts: int
    since: float  # unix seconds the pod started (or was created)

    @property
    def healthy(self) -> bool:
        return self.phase == "Succeeded" or (self.phase == "Running" and self.ready)


@dataclass(frozen=True, slots=True)
class Node:
    name: str
    ready: bool


# A Prometheus instant vector: (labels, value) per series.
type Vector = list[tuple[dict[str, str], float]]
# A Prometheus range matrix: (labels, [(unix seconds, value)]) per series.
type Matrix = list[tuple[dict[str, str], list[tuple[float, float]]]]


def service_path(ref: str) -> str:
    """`monitoring/prometheus:9090` -> the API server proxy path for that service port."""
    namespace, _, service = ref.partition("/")
    return f"/api/v1/namespaces/{namespace}/services/{service}/proxy"


class Cluster:
    """The cluster over HTTPS with a bearer token."""

    def __init__(
        self,
        http: httpx.AsyncClient,
        server: str,
        token: str,
        *,
        prometheus: str,
        alertmanager: str,
    ) -> None:
        self._http = http
        self._server = server.rstrip("/")
        self._headers = {"Authorization": f"Bearer {token}"}
        self._prom = service_path(prometheus)
        self._am = service_path(alertmanager)

    async def query(self, promql: str) -> Vector:
        data = await self._prom_get("query", {"query": promql})
        with _reading("Prometheus"):
            if data["resultType"] == "scalar":
                return [({}, float(data["result"][1]))]
            if data["resultType"] != "vector":
                raise OperationFailed(f"Prometheus sent a {data['resultType']}, not a vector")
            return [(r["metric"], float(r["value"][1])) for r in data["result"]]

    async def query_range(self, promql: str, start: float, end: float, step: float) -> Matrix:
        params = {"query": promql, "start": start, "end": end, "step": step}
        data = await self._prom_get("query_range", params)
        with _reading("Prometheus"):
            return [
                (r["metric"], [(float(t), float(v)) for t, v in r["values"]])
                for r in data["result"]
            ]

    async def alerts(self) -> list[Alert]:
        params = {"active": "true", "silenced": "false", "inhibited": "false"}
        raw = await self._get(f"{self._am}/api/v2/alerts", params)
        with _reading("Alertmanager"):
            return [parse_alert(a) for a in raw]

    async def pods(self) -> list[Pod]:
        raw = await self._get("/api/v1/pods")
        with _reading("the Kubernetes API"):
            return [parse_pod(p) for p in raw["items"]]

    async def nodes(self) -> list[Node]:
        raw = await self._get("/api/v1/nodes")
        with _reading("the Kubernetes API"):
            return [parse_node(n) for n in raw["items"]]

    async def _get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        try:
            async with asyncio.timeout(TIMEOUT):
                r = await self._http.get(self._server + path, params=params, headers=self._headers)
        except TimeoutError:
            raise OperationTimeout(f"the cluster did not answer in {TIMEOUT:g} s") from None
        except httpx.HTTPError as err:
            raise OperationFailed(f"the cluster cannot be reached: {describe_error(err)}") from err
        if r.status_code in (401, 403):
            raise OperationFailed(f"access denied ({r.status_code}) for {path}")
        if r.status_code in (400, 422) and (reason := _prometheus_error(r)):
            # Prometheus refuses a bad query with its reason, e.g. a PromQL parse error.
            raise InvalidArguments(f"Prometheus: {reason}")
        if r.status_code >= 400:
            raise OperationFailed(f"HTTP {r.status_code} for {path}: {r.text[:200]}")
        with _reading(path):
            return r.json()

    async def _prom_get(self, endpoint: str, params: dict[str, Any]) -> Any:
        body = await self._get(f"{self._prom}/api/v1/{endpoint}", params)
        with _reading("Prometheus"):
            if body.get("status") != "success":
                raise OperationFailed(f"Prometheus: {body.get('error', 'query failed')}")
            return body["data"]


class _PrometheusError(BaseModel):
    status: Literal["error"]
    error: str = "query failed"


def _prometheus_error(r: httpx.Response) -> str | None:
    try:
        return _PrometheusError.model_validate_json(r.content).error
    except ValidationError:
        return None


@contextlib.contextmanager
def _reading(source: str) -> Generator[None]:
    """An answer of an unexpected shape fails with a plain message, not a KeyError."""
    try:
        yield
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as err:
        raise OperationFailed(f"unexpected answer from {source}: {err!r}") from err


def _ts(value: str | None) -> float:
    if not value:
        return 0.0
    return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def parse_alert(raw: dict[str, Any]) -> Alert:
    labels: dict[str, str] = raw.get("labels", {})
    notes: dict[str, str] = raw.get("annotations", {})
    return Alert(
        id=raw["fingerprint"],
        name=labels.get("alertname", "?"),
        severity=labels.get("severity", "none"),
        summary=notes.get("summary") or notes.get("description") or notes.get("message", ""),
        namespace=labels.get("namespace"),
        since=_ts(raw.get("startsAt")),
    )


def parse_pod(raw: dict[str, Any]) -> Pod:
    meta, status = raw["metadata"], raw.get("status", {})
    containers: list[dict[str, Any]] = status.get("containerStatuses", [])
    reason = status.get("reason", "")
    for c in containers:
        state = c.get("state", {})
        last = c.get("lastState", {}).get("terminated", {})
        waiting = state.get("waiting", {}).get("reason")
        terminated = state.get("terminated", {}).get("reason")
        if waiting or (terminated and terminated != "Completed"):
            reason = waiting or terminated
            break
        if not c.get("ready") and last.get("reason"):
            reason = last["reason"]
    if not reason and status.get("phase") == "Pending":
        for cond in status.get("conditions", []):
            if cond.get("status") == "False" and cond.get("reason"):
                reason = cond["reason"]  # e.g. Unschedulable
                break
    return Pod(
        namespace=meta["namespace"],
        name=meta["name"],
        phase=status.get("phase", "Unknown"),
        ready=bool(containers) and all(c.get("ready") for c in containers),
        reason=reason,
        restarts=sum(int(c.get("restartCount", 0)) for c in containers),
        since=_ts(status.get("startTime") or meta.get("creationTimestamp")),
    )


def parse_node(raw: dict[str, Any]) -> Node:
    conditions = raw.get("status", {}).get("conditions", [])
    ready = any(c["type"] == "Ready" and c["status"] == "True" for c in conditions)
    return Node(name=raw["metadata"]["name"], ready=ready)
