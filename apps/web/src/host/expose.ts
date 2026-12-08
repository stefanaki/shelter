import * as media from "@shelter/media";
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
    "@shelter/media": media,
  };
}
