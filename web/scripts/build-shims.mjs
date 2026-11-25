// Writes the shims (scripts/shims.mjs) under SDK_BASE in dist/, one per module in
// SHARED_MODULES (packages/ui/shared-modules.ts), with each module's export names as the
// shell loads it.
import { createRequire } from "node:module";
import { join } from "node:path";
import { createServer } from "vite";
import { writeShims } from "./shims.mjs";

const web = join(import.meta.dirname, "..");
const require = createRequire(join(web, "package.json"));

const server = await createServer({
  root: web,
  configFile: false,
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
});
try {
  const sdk = await server.ssrLoadModule(require.resolve("@shelter/sdk"));
  const media = await server.ssrLoadModule(require.resolve("@shelter/media"));
  const { SDK_BASE, SHARED_MODULES } = await server.ssrLoadModule(
    join(web, "..", "packages", "ui", "shared-modules.ts"),
  );
  const names = {
    react: Object.keys(require("react")),
    "react/jsx-runtime": Object.keys(require("react/jsx-runtime")),
    "@shelter/sdk": Object.keys(sdk),
    "@shelter/media": Object.keys(media),
  };
  const written = writeShims(
    join(web, "dist"),
    SDK_BASE,
    SHARED_MODULES,
    names,
  );
  console.log(`shims: wrote ${written.length} modules under ${SDK_BASE}`);
} finally {
  await server.close();
}
