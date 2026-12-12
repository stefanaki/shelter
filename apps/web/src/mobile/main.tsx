import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/commissioner/greek-400.css"; // Geist has no Greek
import "@fontsource/commissioner/greek-500.css";
import "../styles/app.css";
import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { startHub } from "../core/hub";
import { followThemeColor } from "../core/themeColor";
import { exposeSharedModules } from "../host/expose";
import { MobileApp } from "./App";

class RootBoundary extends Component<
  { children: ReactNode },
  { crashed: boolean }
> {
  state = { crashed: false };
  static getDerivedStateFromError() {
    return { crashed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("unhandled shell error", error);
  }
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-base font-medium">Something went wrong.</p>
        <button
          type="button"
          className="rounded-md border px-3 py-1.5 text-sm"
          onClick={() => location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}

exposeSharedModules();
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
if (import.meta.env.DEV) {
  void import("../host/sources")
    .then((m) => m.loadSourceUis())
    .finally(() => startHub());
} else {
  startHub();
}

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing");
createRoot(root).render(
  <StrictMode>
    <RootBoundary>
      <MobileApp />
    </RootBoundary>
  </StrictMode>,
);
