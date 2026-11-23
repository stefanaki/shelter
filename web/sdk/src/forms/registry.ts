// The module of each node kind. Tuple, map and union, and a list of anything but plain values
// or choices, are drawn in slices 42d2 and 42d3; until then they are edited as JSON.
import type { Registry } from "./draft";
import { booleanKind } from "./kinds/boolean";
import { choiceKind } from "./kinds/choice";
import { constKind } from "./kinds/constant";
import { jsonKind } from "./kinds/json";
import { listKind } from "./kinds/list";
import { numberKind } from "./kinds/number";
import { objectKind } from "./kinds/object";
import { refKind } from "./kinds/ref";
import { secretKind } from "./kinds/secret";
import { textKind } from "./kinds/text";

export const KINDS: Registry = {
  text: textKind,
  number: numberKind,
  boolean: booleanKind,
  const: constKind,
  object: objectKind,
  json: jsonKind(),
  secret: secretKind,
  choice: choiceKind,
  list: listKind,
  tuple: jsonKind(),
  map: jsonKind(),
  union: jsonKind(),
  ref: refKind,
};
