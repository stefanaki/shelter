import { init } from "@noriginmedia/norigin-spatial-navigation";
import "@fontsource/outfit/200.css";
import "@fontsource/outfit/300.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/commissioner/greek-200.css"; // Outfit has no Greek
import "@fontsource/commissioner/greek-300.css";
import "@fontsource/commissioner/greek-400.css";
import "@fontsource/commissioner/greek-500.css";
import "@shelter/sdk/tokens.css";
import "../styles/base.css";
import "../styles/tv.css";
import { startHub } from "../core/hub";
import { exposeSharedModules } from "../host/expose";
import { mount } from "../core/mount";
import { blockScreensaver, isWebOS } from "../core/webos";
import { TvApp } from "./App";

init({ throttle: 120, throttleKeypresses: true });
blockScreensaver();
exposeSharedModules();
// Dev server: plugin UIs from source, hot-reloading. Not in production builds.
if (import.meta.env.DEV) void import("../host/sources").then((m) => m.loadSourceUis());
startHub({ screen: isWebOS() ? "webos22" : "browser" });
mount(<TvApp />);
