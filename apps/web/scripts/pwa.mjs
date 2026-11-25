// The installable app (docs/ui.md §8.1): the web app manifest, the service worker and the
// theme colour, from the dark theme. Chrome on Android paints an installed app's navigation
// bar and splash from the manifest, fixed at install; the page sets the status bar's colour
// per scheme (src/core/themeColor.ts).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss from "postcss";

const WORKER = join(import.meta.dirname, "..", "src", "sw.js");
const THEME = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "packages",
  "ui",
  "src",
  "theme.css",
);

/** `--name` on the theme's `:root` (the dark set) as `#rrggbb`; it holds `rgb(r g b)`. */
function rootColor(css, name) {
  let value;
  postcss.parse(css).walkRules(":root", (rule) => {
    if (rule.parent?.type !== "root") return;
    rule.walkDecls(`--${name}`, (decl) => {
      value = decl.value;
    });
  });
  const channels = /^rgb\((\d+) (\d+) (\d+)\)$/
    .exec(value?.trim() ?? "")
    ?.slice(1)
    .map(Number);
  if (!channels || channels.some((c) => c > 255))
    throw new Error(
      `theme: --${name} on :root is not rgb(r g b) (${value ?? "unset"})`,
    );
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** The colours the app takes from the theme's text: the header's for the bars, the background's for the splash. */
export function appColors(css) {
  return {
    bars: rootColor(css, "sidebar"),
    background: rootColor(css, "background"),
  };
}

/** The web app manifest, as JSON text. */
export function webManifest(colors) {
  const manifest = {
    id: "/",
    name: "Shelter",
    short_name: "Shelter",
    description: "The home hub",
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: colors.background,
    theme_color: colors.bars,
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/brand.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The service worker for a build that keeps `files` (paths from the root). */
export function serviceWorker(files, template = readFileSync(WORKER, "utf8")) {
  const precache = [...files].sort();
  const build = createHash("sha256")
    .update(precache.join("\n"))
    .digest("hex")
    .slice(0, 12);
  return `const BUILD = ${JSON.stringify(build)};\nconst PRECACHE = ${JSON.stringify(precache)};\n${template}`;
}

/** The files the worker keeps: the phone's page, the bundle's assets, the manifest, the brand. */
function keptFiles(bundle) {
  const assets = Object.keys(bundle).filter((name) =>
    name.startsWith("assets/"),
  );
  return [
    "/",
    ...[...assets, "manifest.webmanifest", "brand.svg"].map(
      (name) => `/${name}`,
    ),
  ];
}

/** The Vite plugin: the manifest and the worker in the build and on the dev server. */
export function pwa() {
  const colors = appColors(readFileSync(THEME, "utf8"));
  return {
    name: "shelter-pwa",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0];
        if (path === "/manifest.webmanifest") {
          res.setHeader("Content-Type", "application/manifest+json");
          res.end(webManifest(colors));
        } else if (path === "/sw.js") {
          // Keeps nothing, so the dev server's modules always come from the network.
          res.setHeader("Content-Type", "text/javascript");
          res.end(serviceWorker([]));
        } else next();
      });
    },
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { name: "theme-color", content: colors.bars },
          injectTo: "head",
        },
      ];
    },
    generateBundle(_options, bundle) {
      this.emitFile({
        type: "asset",
        fileName: "manifest.webmanifest",
        source: webManifest(colors),
      });
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: serviceWorker(keptFiles(bundle)),
      });
    },
  };
}
