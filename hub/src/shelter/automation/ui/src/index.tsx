// The automation plugin's UI: the cards of scenes and automations, and the owners'
// Automations page.
import { usePageRoute, type PluginUi } from "@shelter/sdk";
import { FlowArrowIcon, SparkleIcon } from "@phosphor-icons/react";
import { AutomationsPage } from "./AutomationsPage";
import { AutomationView, NewAutomation, NewScene } from "./AutomationView";
import { isScene } from "./automations";
import { AutomationCard, SceneCard } from "./Cards";

export default {
  sizes: { automation: { min: [2, 2], default: [3, 2], max: [4, 3] } },
  icon: (entity) => (isScene(entity) ? SparkleIcon : FlowArrowIcon),
  card: ({ entity }) => (isScene(entity) ? <SceneCard entity={entity} /> : <AutomationCard entity={entity} />),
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
