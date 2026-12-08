// Shelter's service worker. It keeps the phone shell of one build, so the installed app opens
// when the hub is out of reach, and it shows the hub's push notifications (the `notify`
// plugin). scripts/pwa.ts prepends `BUILD` (the build's id) and `PRECACHE` (its files).
// Nothing under /api or a connection's routes (/c/: pictures, relays, live streams) is touched.
const CACHE = `shelter-${BUILD}`;
const HUB_PATHS = ["/api/", "/c/"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (HUB_PATHS.some((prefix) => url.pathname.startsWith(prefix))) return;
  if (request.mode === "navigate") {
    // The network first, so a new build reaches the phone; the kept shell only when it fails.
    if (url.pathname === "/")
      event.respondWith(fetch(request).catch(() => cached("/")));
    return;
  }
  // A kept file belongs to this build; the next build brings a new worker and a new cache.
  // ignoreVary: a module script's request carries an Origin header the kept one lacks.
  event.respondWith(
    caches
      .match(request, { ignoreVary: true })
      .then((hit) => hit || fetch(request)),
  );
});

async function cached(path) {
  const hit = await caches.match(path);
  return hit || Response.error();
}

function safeUrl(raw) {
  if (typeof raw !== "string" || !raw) return "/";
  try {
    const parsed = new URL(raw, self.location.origin);
    if (
      parsed.origin === self.location.origin &&
      (parsed.protocol === "http:" || parsed.protocol === "https:")
    ) {
      return parsed.href;
    }
  } catch {
    // Fall through to root.
  }
  return "/";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Shelter", {
      body: data.body || "",
      data: { url: safeUrl(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) => {
        const app = open.find((c) => new URL(c.url).pathname === "/");
        return app ? app.focus() : self.clients.openWindow(url);
      }),
  );
});
