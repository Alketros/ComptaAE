// Fonctionnement hors ligne de Compta SAS.
const VERSION = 'sas-v1.0.0';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'sas.css', '../css/app.css',
  'js/app.js', 'js/engine.js', 'js/accounts.js', 'js/reports.js', 'js/ui.js',
  '../js/db.js', '../js/extract.js', '../js/export.js', '../js/fiscal.js',
  '../vendor/preact-htm.mjs', '../vendor/pdfjs/pdf.min.mjs', '../vendor/pdfjs/pdf.worker.min.mjs',
  '../vendor/jspdf.umd.min.js', '../vendor/jspdf.plugin.autotable.min.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('sas-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/tesseract/')) {
    e.respondWith(caches.open('ocr').then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});
