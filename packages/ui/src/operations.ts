// Calls to the operations of entities and connections (architecture §4.3), typed by the
// operations map that `make typegen` writes into each UI package's `types.gen.ts`:
//
//     import type { TapoOperations } from "./types.gen";
//     const tapo = operations<TapoOperations>();
//     await tapo.call(light.id, "tapo.light.set", { on: true });
import { hostState, type CallOptions } from "./host";
import { useQuery, type QueryOptions, type QueryState } from "./query";

/** One entry of an operations map: the operation's arguments and its result. */
export interface Operation {
  args: object;
  result: unknown;
}

/** `call`, `query` and `useQuery` for the operations of one map, keyed by operation id. */
export interface Operations<Ops extends Record<keyof Ops, Operation>> {
  /** Failures are already shown to the person; the promise still rejects, so
   * `.catch(() => undefined)` it. */
  call<Op extends keyof Ops & string>(
    target: string,
    op: Op,
    args: Ops[Op]["args"],
    options?: CallOptions,
  ): Promise<Ops[Op]["result"]>;
  /** A read outside a component. Failures are rethrown only: the caller shows them. */
  query<Op extends keyof Ops & string>(
    target: string,
    op: Op,
    args: Ops[Op]["args"],
  ): Promise<Ops[Op]["result"]>;
  useQuery<Op extends keyof Ops & string>(
    target: string | null | undefined,
    op: Op,
    args: Ops[Op]["args"],
    options?: QueryOptions,
  ): QueryState<Ops[Op]["result"]>;
}

export function operations<
  Ops extends Record<keyof Ops, Operation>,
>(): Operations<Ops> {
  // The socket carries JSON; the map's result type is what the operation declares it returns.
  return {
    call: (target, op, args, options) =>
      call(target, op, args, options) as Promise<Ops[typeof op]["result"]>,
    query: (target, op, args) =>
      hostState().query(target, op, args) as Promise<Ops[typeof op]["result"]>,
    useQuery: (target, op, args, options) =>
      useQuery(target, op, args, options) as QueryState<
        Ops[typeof op]["result"]
      >,
  };
}

/** A call by an operation id known only at run time (a setup action, an automation's step).
 * A plugin UI calls through `operations` instead. */
export function call(
  target: string,
  op: string,
  args: object,
  options?: CallOptions,
): Promise<unknown> {
  return hostState().call(target, op, args, options);
}
