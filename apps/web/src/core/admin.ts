// The hub's own operations (architecture §5.3), typed by the generated `HubOperations`.
// Their target is their namespace: `call("pairing", "pairing.approve", …)`.
import {
  operations,
  type CallOptions,
  type HubOperations,
  type OpenUrl,
} from "@shelter/sdk";
import { useHub } from "./hub";

export type HubOp = keyof HubOperations;
type Args<Op extends HubOp> = HubOperations[Op]["args"];
type Result<Op extends HubOp> = Promise<HubOperations[Op]["result"]>;

const hub = operations<HubOperations>();

function namespaceOf(op: HubOp): string {
  return op.slice(0, op.indexOf("."));
}

/** Runs a hub operation; a failure is shown to the person and rethrown. */
export function adminCall<Op extends HubOp>(
  op: Op,
  args: Args<Op>,
  options?: CallOptions,
): Result<Op> {
  return hub.call(namespaceOf(op), op, args, options);
}

/** Runs a hub operation whose failure the caller shows. */
export function adminQuery<Op extends HubOp>(
  op: Op,
  args: Args<Op>,
): Result<Op> {
  // The socket carries JSON; the map's result type is what the hub declares it returns.
  return useHub.getState().query(namespaceOf(op), op, args) as Result<Op>;
}

/** Whether the shell opens a setup action's URL: a web page, never a script or a file. */
export function opensInBrowser({ url }: OpenUrl): boolean {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
