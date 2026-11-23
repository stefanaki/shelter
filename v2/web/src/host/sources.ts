// The dev server's plugin UIs: each plugin's ui/src/index.tsx, imported from source so
// editing it hot-reloads in the shell (plugin-ui-plan decision 20). A UI's package.json
// says which plugins it draws: {"shelter": {"plugins": ["scene", "automation"]}}.
// Production builds never include this (main.tsx imports it only under import.meta.env.DEV).
import type { PluginUi } from "@shelter/sdk";
import { setLocalUis } from "./loader";

type Importer = () => Promise<{ default: PluginUi }>;

export function loadSourceUis(): void {
  const packages = import.meta.glob<{ shelter?: { plugins?: string[] } }>("../../../{hub,plugins}/**/ui/package.json", {
    eager: true,
    import: "default",
  });
  const entries = import.meta.glob<{ default: PluginUi }>("../../../{hub,plugins}/**/ui/src/index.tsx");
  const local: Record<string, Importer> = {};
  for (const [path, info] of Object.entries(packages)) {
    const entry = entries[path.replace(/package\.json$/, "src/index.tsx")];
    if (!entry) continue;
    for (const plugin of info.shelter?.plugins ?? []) local[plugin] = entry;
  }
  setLocalUis(local);
}
