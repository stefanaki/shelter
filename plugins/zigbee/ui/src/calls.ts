import { operations, type Entity } from "@shelter/sdk";
import { useState } from "react";
import type { ZigbeeOperations } from "./types.gen";

export const zigbee = operations<ZigbeeOperations>();

export interface Pending {
  pending: boolean;
  run(call: Promise<unknown>): void;
}

export function usePending(): Pending {
  const [count, setCount] = useState(0);
  const run = (call: Promise<unknown>) => {
    setCount((n) => n + 1);
    void call.catch(() => undefined).finally(() => setCount((n) => n - 1));
  };
  return { pending: count > 0, run };
}

export function isOffline(entity: Entity): boolean {
  return entity.state?.status === "offline";
}

export type Outcome = "idle" | "pending" | "done" | "failed";

interface Tracked {
  outcome: Outcome;
  run<Result>(call: Promise<Result>, onDone?: (result: Result) => void): void;
  reset(): void;
}

export function useOutcome(): Tracked {
  const [outcome, setOutcome] = useState<Outcome>("idle");
  const run = <Result>(
    call: Promise<Result>,
    onDone?: (result: Result) => void,
  ) => {
    setOutcome("pending");
    call.then(
      (result) => {
        setOutcome("done");
        onDone?.(result);
      },
      () => setOutcome("failed"),
    );
  };
  return { outcome, run, reset: () => setOutcome("idle") };
}

export function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
