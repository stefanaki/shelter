// The automation plugin's UI: a scene's card on home, and the owners' Automations page.
import { usePageRoute, type UiProps } from "@shelter/sdk";
import { AutomationsPage } from "./AutomationsPage";
import { AutomationView, NewAutomation, NewScene } from "./AutomationView";
import { isScene } from "./automations";
import { SceneCard } from "./SceneCard";

export default function AutomationUi(props: UiProps) {
  if (props.slot === "card") return isScene(props.entity) ? <SceneCard entity={props.entity} /> : null;
  if (props.slot === "page") return props.page === "automation.automations" ? <Page /> : null;
  return null;
}

/** The page's own routes: [] the list, ["automation", <local id>] one of them, ["new"] a new
 * scene, ["new", "automation"] a new automation. */
function Page() {
  const { path } = usePageRoute();
  const [kind, local] = path;
  if (kind === "automation" && local) return <AutomationView key={local} id={`automation.${local}`} />;
  if (kind === "new") return local === "automation" ? <NewAutomation /> : <NewScene />;
  return <AutomationsPage />;
}
