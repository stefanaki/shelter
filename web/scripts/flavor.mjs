// The flavour the shell builds with (docs/ui.md U2): `SHELTER_FLAVOR`, `shadcn` by default.
// A flavour is a folder of web/sdk/src/flavors/ with an index.ts.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const FLAVORS_DIR = join(import.meta.dirname, "..", "sdk", "src", "flavors");
export const DEFAULT_FLAVOR = "shadcn";

/** The flavours in `dir`, by name. */
export function flavors(dir = FLAVORS_DIR) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "index.ts")))
    .map((entry) => entry.name)
    .sort();
}

/** `name` (unset: the default) when it is a flavour in `dir`; else it throws. */
export function flavorName(name, dir = FLAVORS_DIR) {
  const chosen = name || DEFAULT_FLAVOR;
  const known = flavors(dir);
  if (!known.includes(chosen)) throw new Error(`SHELTER_FLAVOR=${chosen}: not a flavour (${known.join(", ")})`);
  return chosen;
}

/** The module `@shelter/flavor` resolves to for `name`. */
export function flavorEntry(name, dir = FLAVORS_DIR) {
  return join(dir, flavorName(name, dir), "index.ts");
}
