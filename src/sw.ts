/// <reference lib="webworker" />
import { PrecacheController, type PrecacheEntry } from "workbox-precaching";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: PrecacheEntry[];
};

const scope = self.registration.scope;
const assets = new URL("assets/", scope).href;
const precache = new PrecacheController();
precache.addToCacheList(self.__WB_MANIFEST);

// A failed download must leave the previous worker in charge. Once the
// complete build is available, don't wait for every editor tab to close.
self.addEventListener("install", (event) => {
  event.waitUntil(precache.install(event).then(() => self.skipWaiting()));
});

// Workbox's default activate() deletes *all* retired chunks. An old editor
// may still need its first lazy import, even offline. Pin only immutable
// assets to the clients open when they retired, not to every future tab.
async function activate() {
  await self.clients.claim();
  const cache = await caches.open(precache.strategy.cacheName);
  const metadata = new URL(".retired-assets", scope).href;
  const previous = await cache.match(metadata);
  const retired: Record<string, string[]> = previous
    ? await previous.json()
    : {};
  const windows = await self.clients.matchAll({ type: "window" });
  const open = new Set(windows.map((tab) => tab.id));
  const current = new Set(precache.getURLsToCacheKeys().values());
  const keep: Record<string, string[]> = {};
  for (const request of await cache.keys()) {
    const url = request.url;
    if (current.has(url) || url === metadata) continue;
    if (url.startsWith(assets) && !new URL(url).search) {
      const owners = retired[url]?.filter((id) => open.has(id)) ?? [...open];
      if (owners.length) {
        keep[url] = owners;
        continue;
      }
    }
    await cache.delete(request);
  }
  await cache.put(metadata, Response.json(keep));

  // One-time migration from the generated worker: it may already have
  // served the app's 404 in the notices tab. Only reopen this exact static
  // URL, never an editor. Navigation itself waits for activation to finish.
  if (!previous) {
    const notices = new URL("notices.html", scope).href;
    for (const tab of windows) {
      if (tab.url === notices) {
        void tab.navigate(notices).catch(() => null); // Tab may have closed.
      }
    }
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

// Optional panels aren't precached. A cached shell can point at a
// retired panel while the next worker is still installing.
async function optionalToolShell(request: Request) {
  const live = await fetch(request, { cache: "no-store" }).catch(() => null);
  if (live?.ok) return live;
  return (
    (await precache.matchPrecache("index.html")) ?? live ?? Response.error()
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(scope)) return;
  const url = new URL(request.url);
  const path = url.pathname.slice(new URL(scope).pathname.length);
  // Only app routes get index.html. Never turn a standalone document
  // (including one added by a later release) into a React Router 404.
  const shell =
    request.mode === "navigate" && /^(?:settings(?:\/.*)?)?$/.test(path);
  const tool = url.searchParams.get("tool");
  if (shell && path === "" && (tool === "query" || tool === "simulator")) {
    event.respondWith(optionalToolShell(request));
    return;
  }
  const key = shell ? "index.html" : url.origin + url.pathname;
  if (precache.getCacheKeyForURL(key)) {
    event.respondWith(
      precache.matchPrecache(key).then((hit) => hit ?? fetch(request)),
    );
  } else if (request.url.startsWith(assets)) {
    event.respondWith(
      caches
        .match(request, { cacheName: precache.strategy.cacheName })
        .then((hit) => hit ?? fetch(request)),
    );
  }
});
