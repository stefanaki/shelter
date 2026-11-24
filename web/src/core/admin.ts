// The kernel's own operations (architecture §5.3), typed for the shell. Their target is their
// namespace: `call("pairing", "pairing.approve", …)`.
import type {
  CallOptions,
  ClientOut,
  ConnectionAdminOut,
  JsonValue,
  OpenUrl,
  PendingOut,
  PluginOut,
  Role,
  SuggestionOut,
} from "@shelter/sdk";
import { useHub } from "./hub";

type Settings = Record<string, JsonValue>;

export interface KernelOperations {
  "connections.list": { args: object; result: ConnectionAdminOut[] };
  "connections.plugins": { args: object; result: PluginOut[] };
  "connections.suggest": {
    args: { plugin: string; path: (string | number)[]; settings: Settings; id?: string };
    result: SuggestionOut[];
  };
  "connections.add": { args: { plugin: string; settings: Settings; id?: string; enabled?: boolean }; result: ConnectionAdminOut };
  "connections.change": { args: { id: string; settings: Settings }; result: ConnectionAdminOut };
  "connections.set_enabled": { args: { id: string; enabled: boolean }; result: ConnectionAdminOut };
  "connections.remove": { args: { id: string }; result: null };
  "connections.set_guests": { args: { entity: string; guests: boolean | null }; result: null };
  "clients.list": { args: object; result: ClientOut[] };
  "clients.revoke": { args: { id: string }; result: null };
  "pairing.pending": { args: object; result: PendingOut[] };
  "pairing.approve": { args: { code: string; role: Role; name?: string }; result: PendingOut };
  "pairing.deny": { args: { code: string }; result: PendingOut };
}

export type KernelOp = keyof KernelOperations;
type Args<Op extends KernelOp> = KernelOperations[Op]["args"];
type Result<Op extends KernelOp> = Promise<KernelOperations[Op]["result"]>;

export function namespaceOf(op: KernelOp): string {
  return op.slice(0, op.indexOf("."));
}

/** Runs a kernel operation; a failure is shown to the person and rethrown. */
export function adminCall<Op extends KernelOp>(op: Op, args: Args<Op>, options?: CallOptions): Result<Op> {
  return useHub.getState().call(namespaceOf(op), op, args, options) as Result<Op>;
}

/** Runs a kernel operation whose failure the caller shows. */
export function adminQuery<Op extends KernelOp>(op: Op, args: Args<Op>): Result<Op> {
  return useHub.getState().query(namespaceOf(op), op, args) as Result<Op>;
}

/** A setup action's result that the shell opens in the browser. */
export function isOpenUrl(result: unknown): result is OpenUrl {
  if (typeof result !== "object" || result === null) return false;
  const keys = Object.keys(result);
  return keys.length === 1 && keys[0] === "url" && typeof (result as { url: unknown }).url === "string";
}
