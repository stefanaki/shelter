// The modules the shell shares with plugin UIs, and where it serves them. The Vite preset,
// the shell's shims and the shell's startup read them; nothing here imports Node or Vite.
export const SDK_MAJOR = 3;
export const SDK_BASE = `/sdk/v${SDK_MAJOR}`;

/** Modules the shell shares with plugin UIs, and the shim each one is served as. */
export const SHARED_MODULES: Readonly<Record<string, string>> = {
  react: "react.js",
  "react/jsx-runtime": "react-jsx-runtime.js",
  "@shelter/sdk": "sdk.js",
  "@shelter/media": "media.js",
};
