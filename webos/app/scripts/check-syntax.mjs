// Fails if the build uses syntax webOS 22 (~Chromium 87) cannot parse. Chromium 87 supports
// all of ES2021; anything newer (top-level await, class static blocks) must be transpiled
// away by the build.
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const assets = join(import.meta.dirname, "..", "dist", "assets");
let failed = false;
for (const name of readdirSync(assets).filter((f) => f.endsWith(".js"))) {
  const src = readFileSync(join(assets, name), "utf8");
  try {
    parse(src, { ecmaVersion: 2021, sourceType: "module" });
  } catch (err) {
    failed = true;
    const pos = err.pos ?? 0;
    console.error(
      `${name}: ${err.message}\n  ...${src.slice(Math.max(0, pos - 60), pos + 20)}...`,
    );
  }
}
if (failed) process.exit(1);
console.log("TV syntax check: OK (ES2021 / Chromium 87)");
