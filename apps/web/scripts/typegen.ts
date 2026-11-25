// Writes the files from `shelter typegen` (on stdin: {"files": {path: content}, "plugins":
// {id: content}}), one per path: a JSON Schema becomes TypeScript (the kernel's wire models into
// packages/ui/src/wire.gen.ts, each UI package's state types and operations into its src/types.gen.ts,
// and the types of each plugin the shell calls into src/core/<id>.gen.ts), and a `.json`
// path's value is written as it is (the SDK's corpus of forms). Paths are relative to the
// repository root.
//   node scripts/typegen.ts           write the files
//   node scripts/typegen.ts --check   fail if a file is out of date (run by `make check`)
import { compile, type JSONSchema } from "json-schema-to-typescript";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REPO = join(import.meta.dirname, "..", "..", "..");
/** The plugins whose operations the shell itself calls: notify's for the push switch, agent's
 * for the chat, automation's for the palette's scenes. */
export const SHELL_PLUGINS: readonly string[] = [
  "notify",
  "agent",
  "automation",
];

/** The shell's files of the plugins in `ids`, from every installed plugin's types. */
export function shellFiles(
  plugins: Readonly<Record<string, JSONSchema>>,
  ids: readonly string[] = SHELL_PLUGINS,
): Record<string, JSONSchema> {
  const files: Record<string, JSONSchema> = {};
  for (const id of ids) {
    if (!(id in plugins))
      throw new Error(
        `the shell calls the plugin ${id}, which is not installed`,
      );
    files[`apps/web/src/core/${id}.gen.ts`] = plugins[id];
  }
  return files;
}

/** The text of the file at `path` for `content`. */
export async function render(
  path: string,
  content: JSONSchema,
): Promise<string> {
  if (path.endsWith(".json")) return `${JSON.stringify(content, null, 2)}\n`;
  return compile(content, content.title ?? "", {
    bannerComment: `/* ${content.description} */`,
    additionalProperties: false,
    declareExternallyReferenced: true,
    unreachableDefinitions: true,
    strictIndexSignatures: true,
    maxItems: -1, // plain arrays: the hub checks list lengths
    format: true,
    style: { printWidth: 100, singleQuote: false, trailingComma: "all" },
  });
}

/** The paths whose file differs from what `files` makes. `read` gives a file's text, or null. */
export async function stalePaths(
  files: Readonly<Record<string, JSONSchema>>,
  read: (path: string) => string | null,
): Promise<string[]> {
  const stale: string[] = [];
  for (const [path, content] of Object.entries(files)) {
    if (read(path) !== (await render(path, content))) stale.push(path);
  }
  return stale;
}

function current(path: string): string | null {
  try {
    return readFileSync(join(REPO, path), "utf8");
  } catch {
    return null;
  }
}

interface TypegenOutput {
  files: Record<string, JSONSchema>;
  plugins: Record<string, JSONSchema>;
}

async function main(): Promise<void> {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const output: TypegenOutput = JSON.parse(input);
  const files = { ...output.files, ...shellFiles(output.plugins) };
  if (process.argv.includes("--check")) {
    const stale = await stalePaths(files, current);
    for (const path of stale)
      console.error(
        `${path} is out of date with the hub. Run \`make typegen\`.`,
      );
    if (stale.length > 0) process.exit(1);
    console.log(`typegen: ${Object.keys(files).length} files up to date`);
    return;
  }
  for (const [path, content] of Object.entries(files)) {
    writeFileSync(join(REPO, path), await render(path, content));
    console.log(`typegen: wrote ${path}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
