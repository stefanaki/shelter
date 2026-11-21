import { init } from "@noriginmedia/norigin-spatial-navigation";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/commissioner/greek-400.css"; // Geist has no Greek
import "@fontsource/commissioner/greek-500.css";
import "../styles/app.css";
import { followDaypart } from "../core/daypart";
import { startHub } from "../core/hub";
import { exposeSharedModules } from "../host/expose";
import { mount } from "../core/mount";
import { blockScreensaver, isWebOS } from "../core/webos";
import { TvApp } from "./App";

init({ throttle: 120, throttleKeypresses: true });
blockScreensaver();
exposeSharedModules();
followDaypart(document.documentElement);
// Dev server: plugin UIs from source, hot-reloading. Not in production builds.
if (import.meta.env.DEV) void import("../host/sources").then((m) => m.loadSourceUis());
startHub({ screen: isWebOS() ? "webos22" : "browser" });
mount(<TvApp />);
