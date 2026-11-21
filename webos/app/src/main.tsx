import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/commissioner/greek-400.css"; // Geist has no Greek
import "@fontsource/commissioner/greek-500.css";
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
