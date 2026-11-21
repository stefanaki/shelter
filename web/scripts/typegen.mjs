// Turns the JSON Schemas from `shelter typegen` (on stdin: {"files": {path: schema}}) into
// TypeScript, one file per path: the hub's wire models into sdk/src/api.gen.ts and the TV
// app's into webos/app/src/api.gen.ts. Paths are relative to the repository root.
//   node scripts/typegen.mjs           write the files
//   node scripts/typegen.mjs --check   fail if a file is out of date (run by `make lint`)
import { compile } from "json-schema-to-typescript";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..");
const check = process.argv.includes("--check");

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { files } = JSON.parse(input);

let stale = 0;
for (const [path, schema] of Object.entries(files)) {
  const ts = await compile(schema, schema.title, {
    bannerComment: `/* ${schema.description} */`,
    additionalProperties: false,
    declareExternallyReferenced: true,
    unreachableDefinitions: true,
    strictIndexSignatures: true,
    maxItems: -1, // plain arrays: the hub checks list lengths
    format: true,
    style: { printWidth: 100, singleQuote: false, trailingComma: "all" },
  });
  const out = join(REPO, path);
  if (check) {
    let current = "";
    try {
      current = readFileSync(out, "utf8");
    } catch {
      /* missing counts as out of date */
    }
    if (current !== ts) {
      console.error(`${path} is out of date with the hub's models. Run \`make typegen\`.`);
      stale++;
    }
  } else {
    writeFileSync(out, ts);
    console.log(`typegen: wrote ${path}`);
  }
}
if (stale) process.exit(1);
if (check) console.log(`typegen: ${Object.keys(files).length} files up to date`);
