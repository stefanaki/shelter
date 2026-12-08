import { useEffect, useRef, useState } from "react";
import { rowsOf, type BindingRow } from "./bindings";
import { reasonOf } from "./calls";
import type { Bound, DeviceEndpoint } from "./types.gen";

const STATE_WAIT_MS = 3000;

type BindingChange = "bind" | "unbind";

export interface BindingFailure {
  row: BindingRow;
  clusters: string[];
  reason: string | null;
}

export interface BindingChanges {
  changing: ReadonlyMap<string, BindingRow>;
  failed: BindingFailure | null;
  start(row: BindingRow, call: Promise<Bound>): void;
}

function shown(
  change: BindingChange,
  asked: readonly string[],
  stated: readonly string[],
): boolean {
  return change === "bind"
    ? asked.every((cluster) => stated.includes(cluster))
    : !asked.some((cluster) => stated.includes(cluster));
}

export function useBindingChanges(
  change: BindingChange,
  endpoints: readonly DeviceEndpoint[],
): BindingChanges {
  const [changing, setChanging] = useState<ReadonlyMap<string, BindingRow>>(
    () => new Map(),
  );
  const [failed, setFailed] = useState<BindingFailure | null>(null);
  // The waits for the state, which end with the device's bindings.
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const waiting = timers.current;
    return () => {
      for (const timer of waiting) clearTimeout(timer);
    };
  }, []);

  const settle = (key: string) =>
    setChanging((now) => {
      if (!now.has(key)) return now;
      const next = new Map(now);
      next.delete(key);
      return next;
    });

  // A change ends once the device's state shows it.
  useEffect(() => {
    const stated = new Map(
      endpoints.flatMap(rowsOf).map((row) => [row.key, row.clusters]),
    );
    setChanging((now) => {
      const done = [...now.values()].filter((row) =>
        shown(change, row.clusters, stated.get(row.key) ?? []),
      );
      if (done.length === 0) return now;
      const next = new Map(now);
      for (const row of done) next.delete(row.key);
      return next;
    });
  }, [change, endpoints]);

  const start = (row: BindingRow, call: Promise<Bound>) => {
    setFailed(null);
    setChanging((now) => new Map(now).set(row.key, row));
    call.then(
      (bound) => {
        if (bound.failed.length > 0)
          setFailed({ row, clusters: bound.failed, reason: null });
        if (bound.clusters.length === 0) {
          settle(row.key);
          return;
        }
        // The row waits for the clusters the device took.
        setChanging((now) =>
          now.has(row.key)
            ? new Map(now).set(row.key, { ...row, clusters: bound.clusters })
            : now,
        );
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          settle(row.key);
        }, STATE_WAIT_MS);
        timers.current.add(timer);
      },
      (err: unknown) => {
        settle(row.key);
        setFailed({ row, clusters: row.clusters, reason: reasonOf(err) });
      },
    );
  };

  return { changing, failed, start };
}
