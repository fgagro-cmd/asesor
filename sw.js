// Service worker: la app funciona sin conexión (caché primero).
// Al cambiar cualquier fichero de la app, sube VERSION para que los móviles recojan la nueva versión.
const VERSION = 'v2.8.1';
const CACHE = 'asesor-' + VERSION;
const ASSETS = [
  './', 'index.html', 'style.css', 'app.js', 'logic.js', 'tiempo.js', 'vigilancia.js', 'vigilancia-ui.js', 'informes.js', 'gaia.js', 'registro-ui.js', 'buscador-ui.js', 'nomenclatura.js', 'cuaderno.js', 'cuaderno-ui.js', 'maestros.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'vendor/html2canvas.min.js', 'vendor/xlsx.mini.min.js', 'vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js',
  'vendor/fonts/fraunces-latin-400-normal.woff2', 'vendor/fonts/fraunces-latin-600-normal.woff2',
  'vendor/fonts/inter-latin-400-normal.woff2', 'vendor/fonts/inter-latin-600-normal.woff2', 'vendor/fonts/inter-latin-700-normal.woff2',
  'vendor/fonts/ibm-plex-mono-latin-500-normal.woff2', 'vendor/fonts/ibm-plex-mono-latin-600-normal.woff2'
];

self.addEventListener('install', (e) => {
  // «reload»: los ficheros se piden siempre a GitHub, no a la memoria del navegador, que puede tener los de la versión anterior
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('asesor-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Cada versión se sirve solo de su propia caché, que se llena entera al instalarse y después no se toca.
   Así nunca se mezclan ficheros de dos versiones: si la nueva no termina de bajar, sigue la anterior completa. */
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/recintos/')) return; // el mapa de recintos necesita conexión: siempre la última versión
  if (url.pathname.includes('/gaia/')) return; // datos del Registro: los guarda registro-ui.js en el aparato, no esta caché
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); } catch (err) {
      const inicio = e.request.mode === 'navigate' ? await cache.match('index.html') : null;
      return inicio || Response.error();
    }
  })());
});
