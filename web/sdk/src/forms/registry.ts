// The module of each node kind.
import type { Registry } from "./draft";
import { booleanKind } from "./kinds/boolean";
import { choiceKind } from "./kinds/choice";
import { constKind } from "./kinds/constant";
import { jsonKind } from "./kinds/json";
import { listKind } from "./kinds/list";
import { mapKind } from "./kinds/map";
import { numberKind } from "./kinds/number";
import { objectKind } from "./kinds/object";
import { refKind } from "./kinds/ref";
import { secretKind } from "./kinds/secret";
import { textKind } from "./kinds/text";
import { tupleKind } from "./kinds/tuple";
import { unionKind } from "./kinds/union";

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
  tuple: tupleKind,
  map: mapKind,
  union: unionKind,
  ref: refKind,
};
