// The automation plugin's UI: a scene's card on home, and the owners' Automations page.
import { usePageRoute, type PluginUi } from "@shelter/sdk";
import { Sparkles, Workflow } from "lucide-react";
import { AutomationsPage } from "./AutomationsPage";
import { AutomationView, NewAutomation, NewScene } from "./AutomationView";
import { isScene } from "./automations";
import { SceneCard } from "./SceneCard";

export default {
  sizes: { automation: { min: [2, 2], default: [3, 2], max: [4, 3] } },
  icon: (entity) => (isScene(entity) ? Sparkles : Workflow),
  card: ({ entity }) => (isScene(entity) ? <SceneCard entity={entity} /> : null),
  page: ({ page }) => (page === "automation.automations" ? <Page /> : null),
} satisfies PluginUi;

/** The page's own routes: [] the list, ["automation", <local id>] one of them, ["new"] a new
 * scene, ["new", "automation"] a new automation. */
function Page() {
  const { path } = usePageRoute();
  const [kind, local] = path;
  if (kind === "automation" && local) return <AutomationView key={local} id={`automation.${local}`} />;
  if (kind === "new") return local === "automation" ? <NewAutomation /> : <NewScene />;
  return <AutomationsPage />;
}
