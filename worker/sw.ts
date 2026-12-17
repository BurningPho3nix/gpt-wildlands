export {};
declare const self: ServiceWorkerGlobalScope;
// Filled in by Vite after it knows the final hashed filenames.
declare const build: { version: string; assets: string[]; shell: string[] };

const prefix = "wildlands-shell-";
const shell = prefix + build.version;
const assets = "wildlands-assets";
const urls = new Set(build.assets);
const pages = new Set(build.shell);

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

async function install() {
  // Reuse unchanged models and textures across builds. A failed download
  // leaves the active shell and its assets intact.
  const cache = await caches.open(assets);
  const known = new Set(
    (await cache.keys()).map((key) => new URL(key.url).pathname),
  );
  await cache.addAll(build.assets.filter((path) => !known.has(path)));
  const next = await caches.open(shell);
  await next.addAll(
    build.shell.map((path) => new Request(path, { cache: "reload" })),
  );
}

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

async function activate() {
  for (const key of await caches.keys()) {
    if (key.startsWith(prefix) && key !== shell) await caches.delete(key);
  }
  // Other open tabs can still request their original hashed models and
  // textures after a manual update. Prune them on a later activation.
  const windows = await self.clients.matchAll({ includeUncontrolled: true });
  if (windows.length <= 1) {
    const cache = await caches.open(assets);
    for (const key of await cache.keys()) {
      if (!urls.has(new URL(key.url).pathname)) await cache.delete(key);
    }
  }
  await self.clients.claim();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname === "/index.html" ? "/" : url.pathname;
  const cacheName = path.startsWith("/assets/")
    ? assets
    : pages.has(path)
      ? shell
      : null;
  if (!cacheName) return;
  event.respondWith(
    caches.match(path, { cacheName }).then((hit) => hit ?? fetch(request)),
  );
});
