// The kernel's own operations (architecture §5.3), typed by the generated `KernelOperations`.
// Their target is their namespace: `call("pairing", "pairing.approve", …)`.
import {
  operations,
  type CallOptions,
  type KernelOperations,
  type OpenUrl,
} from "@shelter/sdk";
import { useHub } from "./hub";

export type KernelOp = keyof KernelOperations;
type Args<Op extends KernelOp> = KernelOperations[Op]["args"];
type Result<Op extends KernelOp> = Promise<KernelOperations[Op]["result"]>;

const kernel = operations<KernelOperations>();

function namespaceOf(op: KernelOp): string {
  return op.slice(0, op.indexOf("."));
}

/** Runs a kernel operation; a failure is shown to the person and rethrown. */
export function adminCall<Op extends KernelOp>(
  op: Op,
  args: Args<Op>,
  options?: CallOptions,
): Result<Op> {
  return kernel.call(namespaceOf(op), op, args, options);
}

/** Runs a kernel operation whose failure the caller shows. */
export function adminQuery<Op extends KernelOp>(
  op: Op,
  args: Args<Op>,
): Result<Op> {
  // The socket carries JSON; the map's result type is what the kernel declares it returns.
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
