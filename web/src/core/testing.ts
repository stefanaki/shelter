// Test helpers: entities and a store wired to a fake connection.
import type { EntityOut, ServerMessage } from "@shelter/sdk";
import { CallFailed, type Connection } from "./connection";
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
    state: { value, available: true, stale: false, updated_at: 0 },
    ...extra,
  };
}

export interface FakeCall {
  action: string;
  args: Record<string, unknown>;
  resolve(v?: unknown): void;
  reject(code?: string): void;
}

/** A store whose calls wait until the test resolves or rejects them. */
export function fakeHub() {
  const calls: FakeCall[] = [];
  const conn = {
    call(action: string, args: Record<string, unknown>) {
      return new Promise((resolve, reject) => {
        calls.push({
          action,
          args,
          resolve: (v) => resolve(v),
          reject: (code = "action_failed") => reject(new CallFailed({ code, message: "nope" })),
        });
      });
    },
  } as unknown as Connection;
  const store = createHubStore(() => conn);
  const send = (msg: ServerMessage) => store.getState().handle(msg);
  return { store, calls, send };
}
