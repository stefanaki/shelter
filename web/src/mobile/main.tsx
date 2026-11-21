import { init, pause } from "@noriginmedia/norigin-spatial-navigation";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/commissioner/greek-400.css"; // Geist has no Greek
import "@fontsource/commissioner/greek-500.css";
import "../styles/app.css";
import { startHub } from "../core/hub";
import { followThemeColor } from "../core/themeColor";
import { registerWorker } from "../core/worker";
import { exposeSharedModules } from "../host/expose";
import { mount } from "../core/mount";
import { MobileApp } from "./App";

// Shared components use spatial navigation for the TV; on touch screens it stays off.
init();
pause();
exposeSharedModules();
// Dev server: plugin UIs from source, hot-reloading. Not in production builds.
if (import.meta.env.DEV) void import("../host/sources").then((m) => m.loadSourceUis());
followThemeColor();
if (import.meta.env.PROD) registerWorker();
startHub();
mount(<MobileApp />);
