import { init, pause } from "@noriginmedia/norigin-spatial-navigation";
import "@fontsource/outfit/300.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/commissioner/greek-300.css"; // Outfit has no Greek
import "@fontsource/commissioner/greek-400.css";
import "@fontsource/commissioner/greek-500.css";
import "@shelter/sdk/tokens.css";
import "../styles/base.css";
import "../styles/mobile.css";
import { startHub } from "../core/hub";
import { exposeSharedModules } from "../host/expose";
import { mount } from "../core/mount";
import { MobileApp } from "./App";

// Shared components use spatial navigation for the TV; on touch screens it stays off.
init();
pause();
exposeSharedModules();
// Dev server: plugin UIs from source, hot-reloading. Not in production builds.
if (import.meta.env.DEV) void import("../host/sources").then((m) => m.loadSourceUis());
startHub();
mount(<MobileApp />);
