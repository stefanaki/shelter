// Test helpers: entities and a store wired to a fake connection.
import { CallFailed, type ConnectionOut, type EntityOut, type HubMessage } from "@shelter/sdk";
import type { Connection } from "./connection";
import { createHubStore } from "./store";

/** An entity of some plugin's type; the shell never looks inside it. */
export function thing(id: string, value: Record<string, unknown>, extra: Partial<EntityOut> = {}): EntityOut {
  return {
    id,
    plugin: id.split(".")[0] ?? "test",
    connection: id.split(".")[0] ?? "test",
    type: "test.thing",
    name: id,
    capabilities: [],
    options: {},
    ranges: {},
    guests: false,
    state: { value, status: "live", at: 0 },
    ...extra,
  };
}

/** A running, healthy connection of a plugin named by the id's first part. */
export function connection(id: string, name = id): ConnectionOut {
  return {
    id,
    plugin: id.split("_")[0] ?? id,
    name,
    status: "running",
    health: { level: "ok", problem: null },
    ui: null,
  };
}

export interface FakeCall {
  op: string;
  args: Record<string, unknown>;
  confirmed: boolean;
  resolve(v?: unknown): void;
  reject(code?: string): void;
}

/** A store whose calls wait until the test resolves or rejects them; what it sends that
 * expects no result is kept in `sent`. */
export function fakeHub() {
  const calls: FakeCall[] = [];
  const sent: object[] = [];
  const conn = {
    send(msg: object) {
      sent.push(msg);
      return true;
    },
    call(op: string, args: Record<string, unknown>, confirmed = false) {
      return new Promise((resolve, reject) => {
        calls.push({
          op,
          args,
          confirmed,
          resolve: (v) => resolve(v),
          reject: (code = "failed") => reject(new CallFailed({ code, message: "nope" })),
        });
      });
    },
  } as unknown as Connection;
  const store = createHubStore(() => conn);
  const send = (msg: HubMessage) => store.getState().handle(msg);
  return { store, calls, send, sent };
}
