// The module of each node kind. Secret, choice and list are drawn in slice 42c2, and tuple, map,
// union and ref in 42d; until then they are edited as JSON.
import type { Registry } from "./draft";
import { booleanKind } from "./kinds/boolean";
import { constKind } from "./kinds/constant";
import { jsonKind } from "./kinds/json";
import { numberKind } from "./kinds/number";
import { objectKind } from "./kinds/object";
import { textKind } from "./kinds/text";

export const KINDS: Registry = {
  text: textKind,
  number: numberKind,
  boolean: booleanKind,
  const: constKind,
  object: objectKind,
  json: jsonKind(),
  secret: jsonKind(),
  choice: jsonKind(),
  list: jsonKind(),
  tuple: jsonKind(),
  map: jsonKind(),
  union: jsonKind(),
  ref: jsonKind(),
};
