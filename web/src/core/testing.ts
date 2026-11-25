// Test helpers: entities, connections and their messages, and a store wired to a fake
// connection.
import {
  CallFailed,
  type ConnectionOut,
  type EntityOut,
  type HubMessage,
  type StateMessage,
  type UiOut,
} from "@shelter/sdk";
import { createHubStore, type HubSocket } from "./store";

/** An entity as the hub sends it, with the value of its first `state` (none when null). */
export interface Thing {
  entity: EntityOut;
  value: Record<string, unknown> | null;
}

/** An entity of some plugin's type, of the connection its id names; the shell never looks
 * inside its value. */
export function thing(
  id: string,
  value: Record<string, unknown> | null = {},
  extra: Partial<EntityOut> = {},
): Thing {
  const entity = {
    id,
    connection: id.split(".")[0] ?? "test",
    name: id,
    types: ["test.thing"],
    guests: false,
    ...extra,
  };
  return { entity, value };
}

export function state(
  id: string,
  value: Record<string, unknown> | null,
  status: StateMessage["status"] = "live",
): StateMessage {
  return { type: "state", id, value, status, at: 1 };
}

/** A running, healthy connection of a plugin named by the id's first part. */
export function connection(
  id: string,
  extra: Partial<ConnectionOut> = {},
): ConnectionOut {
  return {
    id,
    plugin: id.split("_")[0] ?? id,
    name: id,
    status: "running",
    health: { level: "ok", problem: null },
    ui: null,
    ...extra,
  };
}

/** A plugin's UI bundle with these pages, each shown to guests when its id says so. */
export function bundle(plugin: string, pages: string[] = []): UiOut {
  return {
    entry: `/plugins/${plugin}/ui/index.js`,
    css: [],
    pages: pages.map((id) => ({
      id,
      title: id,
      icon: null,
      guests: id.startsWith("guest"),
    })),
  };
}

/** What the hub sends after `hello`: `sync`, then a `state` for each entity with a value. */
export function synced(
  things: Thing[],
  connections: ConnectionOut[],
): HubMessage[] {
  return [
    { type: "sync", connections, entities: things.map((t) => t.entity) },
    ...things.flatMap((t) =>
      t.value === null ? [] : [state(t.entity.id, t.value)],
    ),
  ];
}

export interface FakeCall {
  target: string;
  op: string;
  args: object;
  confirmed: boolean;
  resolve(value?: unknown): void;
  reject(code?: string): void;
}

/** A store whose calls wait until the test resolves or rejects them; what it sends that
 * expects no result is kept in `sent`. */
export function fakeHub() {
  const calls: FakeCall[] = [];
  const sent: object[] = [];
  const fake: HubSocket = {
    send(message: object) {
      sent.push(message);
      return true;
    },
    call(target: string, op: string, args: object, confirmed = false) {
      return new Promise((resolve, reject) => {
        calls.push({
          target,
          op,
          args,
          confirmed,
          resolve: (value) => resolve(value),
          reject: (code = "failed") =>
            reject(new CallFailed({ code, message: "nope" })),
        });
      });
    },
  };
  const store = createHubStore(() => fake);
  const send = (message: HubMessage) => store.getState().handle(message);
  return { store, calls, send, sent };
}
