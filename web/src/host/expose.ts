// The modules the shell shares with plugin UIs (plugin-ui-plan decision 6). Built plugin
// UIs import them from /sdk/v2/*.js, small shims that read them from here
// (scripts/build-shims.mjs), so there is one React and one store.
import * as sdk from "@shelter/sdk";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";

declare global {
  interface Window {
    __shelter?: Record<string, unknown>;
  }
}

export function exposeSharedModules(): void {
  window.__shelter = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "@shelter/sdk": sdk,
  };
}
