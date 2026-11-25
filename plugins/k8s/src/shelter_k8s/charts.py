"""The Cluster page's data: series by namespace and the unhealthy pods table."""

from collections.abc import Iterable

from shelter_core import Series, TableColumn, TableData

from shelter_k8s.cluster import Matrix, Pod


def top_series(
    matrix: Matrix, label: str, top: int, scale: float
) -> tuple[list[float], list[Series]]:
    """The `top` series with the highest mean, plus the rest summed as "other", on the union
    of their timestamps; a missing point is a gap (None)."""
    times = sorted({t for _, points in matrix for t, _ in points})
    named = [
        (labels.get(label) or "(none)", dict(points), sum(v for _, v in points) / len(points))
        for labels, points in matrix
        if points
    ]
    named.sort(key=lambda s: s[2], reverse=True)
    out = [
        Series(name=name, values=[_scaled(values.get(t), scale) for t in times])
        for name, values, _ in named[:top]
    ]
    rest = named[top:]
    if rest:
        other = [_scaled(sum(v.get(t, 0.0) for _, v, _ in rest), scale) for t in times]
        out.append(Series(name="other", values=other))
    return times, out


def _scaled(value: float | None, scale: float) -> float | None:
    return None if value is None else round(value * scale, 4)


def unhealthy_table(pods: Iterable[Pod]) -> TableData:
    shown = sorted((p for p in pods if not p.healthy), key=lambda p: (p.namespace, p.name))
    return TableData(
        columns=[
            TableColumn(key="namespace", label={"en": "Namespace", "el": "Namespace"}),
            TableColumn(key="name", label={"en": "Pod", "el": "Pod"}),
            TableColumn(key="status", label={"en": "Status", "el": "Κατάσταση"}),
            TableColumn(
                key="restarts", label={"en": "Restarts", "el": "Επανεκκινήσεις"}, align="end"
            ),
        ],
        rows=[
            {
                "namespace": p.namespace,
                "name": p.name,
                "status": p.reason or p.phase,
                "restarts": p.restarts,
            }
            for p in shown
        ],
    )
