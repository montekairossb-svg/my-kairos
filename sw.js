/* My Kairos · service worker: tutta l'app resta sul dispositivo e funziona senza internet */
const VERSION = "18b92e4a74";
const CACHE = "mykairos-" + VERSION;
const FILES = ["assistant.js", "crop.js", "fonts.css", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "index.html", "local.js", "lock.js", "manifest.webmanifest", "ocr.js", "rates.js", "sync.js", "vendor/fonts/barlow-semi-condensed-latin-600-normal.woff2", "vendor/fonts/merriweather-latin-300-italic.woff2", "vendor/fonts/merriweather-latin-300-normal.woff2", "vendor/fonts/merriweather-latin-400-normal.woff2", "vendor/fonts/montserrat-latin-wght-italic.woff2", "vendor/fonts/montserrat-latin-wght-normal.woff2", "vendor/geo/comuni.js", "vendor/lang/ita.traineddata.gz", "vendor/libs/jspdf.plugin.autotable.min.js", "vendor/libs/jspdf.umd.min.js", "vendor/libs/xlsx.full.min.js", "vendor/tesseract/tesseract-core-lstm.wasm.js", "vendor/tesseract/tesseract-core-relaxedsimd-lstm.wasm.js", "vendor/tesseract/tesseract-core-simd-lstm.wasm.js", "vendor/tesseract/tesseract.min.js", "vendor/tesseract/worker.min.js"];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(["./", ...FILES].map(f => new Request(f, { cache: "reload" })));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("mykairos-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function idbBlob(id) {
  return new Promise(res => {
    const r = indexedDB.open("mykairos");
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try {
        const t = r.result.transaction("blobs", "readonly").objectStore("blobs").get(id);
        t.onsuccess = () => res(t.result && !t.result.del ? t.result.blob : null);
        t.onerror = () => res(null);
      } catch (_) { res(null); }
    };
  });
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const m = url.pathname.match(/\/_blob\/([^/]+)$/);
  if (m) {
    e.respondWith(idbBlob(decodeURIComponent(m[1])).then(b => b ? new Response(b, { headers: { "Content-Type": b.type || "image/jpeg" } }) : new Response("", { status: 404 })));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === "navigate" ? await c.match("./") : null);
    if (hit) return hit;
    try {
      const r = await fetch(e.request);
      if (r.ok && r.type === "basic") c.put(e.request, r.clone());
      return r;
    } catch (_) {
      return new Response("Offline", { status: 503 });
    }
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow("./")));
});
