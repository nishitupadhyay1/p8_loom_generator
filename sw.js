// Offline start: network first (so updates arrive), cached copy when offline.
const CACHE = "p8lg-v1.3.0";
const FILES = ["./", "./index.html", "./css/app.css", "./js/checks.js", "./js/commons.js", "./js/crosscheck.js", "./js/csv.js", "./js/dom.js", "./js/drawings.js", "./js/dxf.js", "./js/dxfsvg.js", "./js/geometry.js", "./js/layout.js", "./js/library.js", "./js/main.js", "./js/project.js", "./js/reports.js", "./js/ui-drawings.js", "./js/ui-layout.js", "./js/ui-libedit.js", "./js/ui-library.js", "./js/ui-project.js", "./js/ui-reports.js", "./js/ui-wiring.js", "./js/vendor/OrbitControls.js", "./js/vendor/three.module.min.js", "./js/version.js", "./js/view3d.js", "./js/wiring.js", "./samples/sample-library.json", "./samples/sample-project.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r ?? caches.match("./index.html")))
  );
});
