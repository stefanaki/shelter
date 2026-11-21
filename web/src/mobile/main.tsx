import { init, pause } from "@noriginmedia/norigin-spatial-navigation";
import "@shelter/flavor";
import "../styles/app.css";
import { followDaypart } from "../core/daypart";
import { startHub } from "../core/hub";
import { exposeSharedModules } from "../host/expose";
import { mount } from "../core/mount";
import { MobileApp } from "./App";

// Shared components use spatial navigation for the TV; on touch screens it stays off.
init();
pause();
exposeSharedModules();
followDaypart(document.documentElement);
// Dev server: plugin UIs from source, hot-reloading. Not in production builds.
if (import.meta.env.DEV) void import("../host/sources").then((m) => m.loadSourceUis());
startHub();
mount(<MobileApp />);
