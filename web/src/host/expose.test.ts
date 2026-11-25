import { expect, test } from "vitest";
import { SHARED_MODULES } from "../../../packages/ui/shared-modules";
import { exposeSharedModules } from "./expose";

test("the shell exposes exactly the shared modules the shims read", () => {
  exposeSharedModules();
  expect(Object.keys(window.__shelter ?? {}).sort()).toEqual(
    Object.keys(SHARED_MODULES).sort(),
  );
});
