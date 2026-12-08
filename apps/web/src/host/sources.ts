import type { PluginUi } from "@shelter/sdk";
import { setLocalUis } from "./loader";

type Importer = () => Promise<{ default: PluginUi }>;

const ENTRY = /\/plugins\/([^/]+)\/ui\/src\/index\.tsx$/;

export function loadSourceUis(): void {
  const entries = import.meta.glob<{ default: PluginUi }>(
    "../../../../plugins/*/ui/src/index.tsx",
  );
  const local: Record<string, Importer> = {};
  for (const [path, entry] of Object.entries(entries)) {
    const plugin = ENTRY.exec(path)?.[1];
    if (plugin) local[plugin] = entry;
  }
  setLocalUis(local);
}
