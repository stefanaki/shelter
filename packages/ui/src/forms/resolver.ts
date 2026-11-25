// react-hook-form's resolver for a zod schema: the parsed values, or each issue's message
// at its field's path.
import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";

type Tree = { [key: string]: unknown };

function setAt(tree: Tree, path: readonly PropertyKey[], value: unknown): void {
  let node = tree;
  path.forEach((key, i) => {
    const name = String(key);
    if (i === path.length - 1) {
      node[name] ??= value; // the first issue of a field wins
      return;
    }
    const next = node[name];
    node = (
      typeof next === "object" && next !== null ? next : (node[name] = {})
    ) as Tree;
  });
}

export function zodResolver<In extends FieldValues, Out>(
  schema: z.ZodType<Out, In>,
): Resolver<In, unknown, Out> {
  return async (values) => {
    const result = await schema.safeParseAsync(values);
    if (result.success) return { values: result.data, errors: {} };
    const errors: Tree = {};
    for (const issue of result.error.issues) {
      setAt(errors, issue.path.length ? issue.path : ["root"], {
        type: issue.code,
        message: issue.message,
      });
    }
    return { values: {}, errors: errors as FieldErrors<In> };
  };
}
