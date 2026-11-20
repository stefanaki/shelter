// Fails if the built bundle uses syntax the TV (webOS 22, ~Chromium 87) can't parse.
// Chromium 87 supports all of ES2021; anything newer (e.g. top-level await, class
// static blocks) must be transpiled away by the build.
import { parse } from "acorn";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// The shell's bundle and the SDK shims, plus any plugin UI dist/ folders given as arguments
// (plugin UIs are also checked by the @shelter/sdk/vite preset as they build).
const dist = join(import.meta.dirname, "..", "dist");
const dirs = [join(dist, "assets"), join(dist, "sdk", "v1"), ...process.argv.slice(2)];
let failed = false;
for (const dir of dirs)
for (const name of readdirSync(dir).filter((f) => f.endsWith(".js"))) {
  const src = readFileSync(join(dir, name), "utf8");
  try {
    parse(src, { ecmaVersion: 2021, sourceType: "module" });
  } catch (err) {
    failed = true;
    const pos = err.pos ?? 0;
    console.error(`${name}: ${err.message}\n  ...${src.slice(Math.max(0, pos - 60), pos + 20)}...`);
  }
}
if (failed) process.exit(1);
console.log("TV syntax check: OK (ES2021 / Chromium 87)");
