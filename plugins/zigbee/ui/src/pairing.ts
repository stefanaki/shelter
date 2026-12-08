import { type Entity, stateOf, useEntities } from "@shelter/sdk";
import { useCallback, useMemo } from "react";
import { zigbee } from "./calls";
import { type Read, useRead } from "./readings";
import type { DeviceState, Join, Pairing } from "./types.gen";

export const PAIRING_PAGE = "pairing";
export const LONGEST_WINDOW_S = 254;
export const POLL_MS = 3000;

export function usePairing(
  connection: string,
  devices: Entity[],
): Read<Pairing> {
  // What of a device a join shows: a new one, its name, and how its interview went.
  const revision = devices
    .map(
      (device) =>
        `${device.id} ${device.name} ${device.state?.status} ${stateOf<DeviceState>(device)?.info.interview_state}`,
    )
    .join("\n");
  const read = useCallback(
    () => zigbee.query(connection, "zigbee.pairing", {}),
    [connection],
  );
  return useRead(
    read,
    (pairing) => (pairing !== null && isBusy(pairing) ? POLL_MS : null),
    revision,
  );
}

function isBusy(pairing: Pairing): boolean {
  return pairing.open || pairing.joins.some(isInterviewing);
}

function isInterviewing(join: Join): boolean {
  return join.left_at == null && join.interview === "started";
}

export function useConnectionDevices(connection: string): Entity[] {
  return useEntities(
    useMemo(() => ({ connection, type: "zigbee.device" }), [connection]),
  );
}

export function routersOf(devices: Entity[]): Entity[] {
  return devices
    .filter(
      (device) => stateOf<DeviceState>(device)?.info.device_type === "Router",
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function secondsLeft(pairing: Pairing, nowMs: number): number {
  if (!pairing.open || pairing.ends_at == null) return 0;
  return Math.max(0, Math.ceil(pairing.ends_at - nowMs / 1000));
}

export type Milestone =
  | { kind: "minutes"; count: number }
  | { kind: "underMinute" }
  | { kind: "under30" }
  | { kind: "under10" }
  | { kind: "closing" };

export function milestoneOf(left: number): Milestone {
  if (left >= 60) return { kind: "minutes", count: Math.floor(left / 60) };
  if (left > 30) return { kind: "underMinute" };
  if (left > 10) return { kind: "under30" };
  if (left > 0) return { kind: "under10" };
  return { kind: "closing" };
}

export type JoinStatus =
  "waiting" | "interviewing" | "paired" | "unsupported" | "failed" | "left";

export function statusOf(join: Join): JoinStatus {
  if (join.left_at != null) return "left";
  switch (join.interview) {
    case "waiting":
      return "waiting";
    case "started":
      return "interviewing";
    case "failed":
      return "failed";
    case "successful":
      return join.supported === false ? "unsupported" : "paired";
  }
}

export type Step =
  | { kind: "joined"; at: number }
  | { kind: "waiting" }
  | { kind: "started"; at: number | null; running: boolean }
  | { kind: "succeeded"; at: number | null }
  | { kind: "failed"; at: number | null; reason: string | null }
  | { kind: "supported" }
  | { kind: "unsupported" }
  | { kind: "left"; at: number };

export function stepsOf(join: Join): Step[] {
  const steps: Step[] = [{ kind: "joined", at: join.joined_at }];
  const started = join.interview_started_at ?? null;
  const ended = join.interview_ended_at ?? null;
  switch (join.interview) {
    case "waiting":
      if (join.left_at == null) steps.push({ kind: "waiting" });
      break;
    case "started":
      steps.push({
        kind: "started",
        at: started,
        running: join.left_at == null,
      });
      break;
    case "successful":
      steps.push({ kind: "started", at: started, running: false });
      steps.push({ kind: "succeeded", at: ended });
      steps.push({
        kind: join.supported === false ? "unsupported" : "supported",
      });
      break;
    case "failed":
      steps.push({ kind: "started", at: started, running: false });
      steps.push({ kind: "failed", at: ended, reason: join.failure ?? null });
      break;
  }
  if (join.left_at != null) steps.push({ kind: "left", at: join.left_at });
  return steps;
}
