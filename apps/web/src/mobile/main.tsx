import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/commissioner/greek-400.css"; // Geist has no Greek
import "@fontsource/commissioner/greek-500.css";
import "../styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startHub } from "../core/hub";
import { followThemeColor } from "../core/themeColor";
import { exposeSharedModules } from "../host/expose";
import { MobileApp } from "./App";

exposeSharedModules();
if (import.meta.env.DEV)
  void import("../host/sources").then((m) => m.loadSourceUis());
followThemeColor();
if (
  import.meta.env.PROD &&
  window.isSecureContext &&
  "serviceWorker" in navigator
) {
  navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
    console.warn("service worker not registered", error);
  });
}
startHub();

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");
createRoot(root).render(
  <StrictMode>
    <MobileApp />
  </StrictMode>,
);
