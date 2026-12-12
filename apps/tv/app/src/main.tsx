import "@fontsource-variable/geologica";
import "@fontsource-variable/jetbrains-mono";
import "./app.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Hub } from "./hub";
import { blockScreensaver, isWebOS } from "./webos";

blockScreensaver();
const hub = new Hub({ profile: isWebOS() ? "webos22" : "browser" });
hub.start();
const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");
createRoot(root).render(<App hub={hub} />);
