// A const: not shown. It is sent as the node's value whenever its slot has a value.
import { z } from "zod";
import type { ConstNode } from "../../wire.gen";
import type { Kind } from "../draft";

export const constKind: Kind<ConstNode, string> = {
  layout: () => "hidden",
  // A stored value that differs is not one the plugin takes: the const replaces it.
  draft: () => "",
  blank: () => "",
  schema: (node) => z.string().transform(() => node.value),
  Widget: () => null,
};
