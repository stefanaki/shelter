import {
  operations,
  type CallOptions,
  type HubOperations,
  type OpenUrl,
} from "@shelter/sdk";
import { useHub } from "./hub";

type HubOp = keyof HubOperations;
type Args<Op extends HubOp> = HubOperations[Op]["args"];
type Result<Op extends HubOp> = Promise<HubOperations[Op]["result"]>;

export const hubOperations = operations<HubOperations>();

function namespaceOf(op: HubOp): string {
  return op.slice(0, op.indexOf("."));
}

export function adminCall<Op extends HubOp>(
  op: Op,
  args: Args<Op>,
  options?: CallOptions,
): Result<Op> {
  return hubOperations.call(namespaceOf(op), op, args, options);
}

export function adminQuery<Op extends HubOp>(
  op: Op,
  args: Args<Op>,
): Result<Op> {
  // The socket carries JSON; the map's result type is what the hub declares it returns.
  return useHub.getState().query(namespaceOf(op), op, args) as Result<Op>;
}

export function opensInBrowser({ url }: OpenUrl): boolean {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
