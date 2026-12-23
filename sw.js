// Service worker único de AnimeAV1 Biblioteca (Descubrir + Anime + Biblioteca).
// Sube la versión (vNN) cuando cambien los archivos precargados.
//
// Offline: se precarga TODO lo necesario para abrir los tres paneles y leer
// un PDF local, incluido pdf.js (pdf.min.js ~0,4 MB + pdf.worker.min.js
// ~1,4 MB; es el coste de que Biblioteca abra y lea sin conexión). La
// precarga es atómica (v1.7.3): todo o nada, con URLs versionadas
// (?v=NNN) para que un CDN a medias no mezcle piezas de dos versiones.
const CACHE = 'anime-biblioteca-v21'; // 1.8.0
const COVER_CACHE = 'anime-covers-v3'; // se conserva: portadas ya guardadas
const COVER_CACHE_LECTOR = 'lector-covers-v1';
const COVER_META = 'anime-covers-meta-v1';
const MW = /(^|\.)img\d+mw\.xyz$/i; // imágenes de capítulos: nunca se cachean
const PRECACHE = [
  './index.html?v=180', './shell.css?v=180', './shell.js?v=180', './theme.js?v=180',
  './descubrir.html?v=180', './descubrir.css?v=180', './descubrir.js?v=180', './panel-bridge.js?v=180',
  './anime.html?v=180', './config.js?v=180', './pwa-api.js?v=180', './popup.js?v=180',
  './biblioteca.html?v=180', './biblioteca.css?v=180', './biblioteca.js?v=180', './utils.js?v=180',
  './pdf.min.js?v=180', './pdf.worker.min.js?v=180',
  './manifest.webmanifest?v=180', './privacy.html?v=180',
  './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './apple-touch-icon.png', './icon48.png', './icon192.png',
];
// Solo estos archivos propios se guardan en runtime (allowlist). El resto de
// GET del mismo origen va a red sin tocar la caché.
const PERMITIDOS = new Set(PRECACHE.map((u) => u.replace(/^\.\//, '').split('?')[0]));
PERMITIDOS.add(''); // raíz del scope
// Archivos grandes y estables entre versiones: caché primero (se renuevan
// con la precarga de cada versión del SW), no red primero en cada apertura.
const CACHE_PRIMERO = new Set(['pdf.min.js', 'pdf.worker.min.js',
  'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png',
  'apple-touch-icon.png', 'icon48.png', 'icon192.png']);
const TIMEOUT_RED_MS = 4000;
const PORTADAS_MAX = 300;
const PORTADAS_TTL_MS = 30 * 24 * 3600 * 1000;
const PORTADA_MAX_BYTES = 3 * 1024 * 1024;
// Hosts de portadas conocidos: solo de estos se acepta cachear respuestas
// opacas (sin poder comprobar estado ni tipo). Del resto, solo respuestas
// legibles con tipo imagen.
const HOSTS_PORTADA = [
  /(^|\.)anilist\.co$/i, /(^|\.)myanimelist\.net$/i,
  /^lh3\.googleusercontent\.com$/i, /(^|\.)animeav1\.com$/i,
];

const rutaDe = (url) => {
  const scope = new URL(self.registration.scope);
  return url.pathname.startsWith(scope.pathname)
    ? url.pathname.slice(scope.pathname.length) : null;
};
const claveCache = (url) => {
  const limpia = new URL(url.href);
  const v = limpia.searchParams.get('v');
  limpia.search = v ? '?v=' + encodeURIComponent(v) : '';
  limpia.hash = '';
  return limpia.href;
};

self.addEventListener('install', (event) => {
  // Actualización atómica (v1.7.3): la precarga es todo o nada. Si un
  // solo archivo falla o llega viejo de un CDN a medias, la instalación
  // fracasa y sigue mandando la versión anterior completa, en vez de
  // activar una mezcla (index nuevo con descubrir.js viejo, que fue lo
  // que vio Unax en la v1.7.2). Tampoco hay skipWaiting automático: la
  // versión nueva espera a que el usuario pulse «Recargar».
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const cola = [...PRECACHE];
    const trabajador = async () => {
      while (cola.length) {
        const u = cola.shift();
        const res = await fetch(u, { cache: 'reload' });
        if (!res.ok) throw new Error('Precarga fallida: ' + u + ' (' + res.status + ')');
        await cache.put(u, res);
      }
    };
    try {
      await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
    } catch (e) {
      await caches.delete(CACHE).catch(() => {});
      throw e;
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([CACHE, COVER_CACHE, COVER_CACHE_LECTOR, COVER_META]);
    for (const key of await caches.keys()) {
      if ((key.startsWith('anime-biblioteca-') || key.startsWith('animeav1-pwa-') || key.startsWith('lector-'))
        && !keep.has(key)) await caches.delete(key);
    }
    await podarPortadas().catch(() => {});
    await self.clients.claim();
  })());
});

// --- Metadatos de portadas (fecha por URL) para TTL y límite ---
const META_URL = () => new URL('./__portadas_meta__', self.registration.scope).href;
async function leerMetaPortadas() {
  try {
    const cache = await caches.open(COVER_META);
    const res = await cache.match(META_URL());
    if (!res) return {};
    const datos = await res.json();
    return datos && typeof datos === 'object' ? datos : {};
  } catch (e) { return {}; }
}
async function guardarMetaPortadas(meta) {
  const cache = await caches.open(COVER_META);
  await cache.put(META_URL(), new Response(JSON.stringify(meta), {
    headers: { 'Content-Type': 'application/json' },
  }));
}
async function podarPortadas(metaConocida) {
  const meta = metaConocida || await leerMetaPortadas();
  const ahora = Date.now();
  // Portadas guardadas por versiones anteriores (sin metadatos) se adoptan
  // con fecha de hoy en vez de borrarse: son las portadas instantáneas.
  const cachePrevia = await caches.open(COVER_CACHE);
  for (const req of await cachePrevia.keys()) {
    if (typeof meta[req.url] !== 'number') meta[req.url] = ahora;
  }
  const entradas = Object.entries(meta)
    .filter(([, ts]) => typeof ts === 'number' && ahora - ts < PORTADAS_TTL_MS)
    .sort((a, b) => b[1] - a[1]);
  const conservar = new Map(entradas.slice(0, PORTADAS_MAX));
  const cache = await caches.open(COVER_CACHE);
  for (const req of await cache.keys()) {
    if (!conservar.has(req.url)) await cache.delete(req);
  }
  const nuevaMeta = Object.fromEntries(conservar);
  if (JSON.stringify(nuevaMeta) !== JSON.stringify(meta)) await guardarMetaPortadas(nuevaMeta);
  return nuevaMeta;
}
let podando = null;
function podarEnSegundoPlano(meta) {
  if (!podando) podando = podarPortadas(meta).catch(() => {}).finally(() => { podando = null; });
  return podando;
}

async function servirPortada(request, url, event) {
  const cache = await caches.open(COVER_CACHE);
  const meta = await leerMetaPortadas();
  const guardada = await cache.match(request);
  const fresca = guardada && typeof meta[request.url] === 'number'
    && Date.now() - meta[request.url] < PORTADAS_TTL_MS;
  if (fresca) return guardada;
  try {
    const res = await fetch(request);
    const tipo = res.headers.get('Content-Type') || '';
    const tamano = Number(res.headers.get('Content-Length')) || 0;
    const legibleBuena = res.ok && tipo.startsWith('image/')
      && (!tamano || tamano <= PORTADA_MAX_BYTES);
    const opacaControlada = res.type === 'opaque'
      && HOSTS_PORTADA.some((re) => re.test(url.hostname));
    if (legibleBuena || opacaControlada) {
      const copia = res.clone();
      event.waitUntil((async () => {
        await cache.put(request, copia).catch(() => {});
        meta[request.url] = Date.now();
        await guardarMetaPortadas(meta).catch(() => {});
        if (Object.keys(meta).length > PORTADAS_MAX) await podarEnSegundoPlano(meta);
      })());
    }
    return res;
  } catch (e) {
    if (guardada) return guardada; // caducada pero mejor que nada sin red
    throw e;
  }
}

async function servirPropio(request, url, ruta, event) {
  const cache = await caches.open(CACHE);
  const clave = claveCache(url);
  let guardada = await cache.match(clave);
  if (!guardada && (ruta === '' || ruta === 'index.html')) {
    guardada = await cache.match('./index.html?v=180');
  }
  // Assets versionados (?v=NNN) y precargados: caché primero siempre.
  // La red primero por archivo con timeout permitía mezclar piezas de
  // dos versiones si una petición tardaba (v1.7.2 en el Chrome de Unax).
  if (guardada && (url.searchParams.has('v') || CACHE_PRIMERO.has(ruta)
    || ruta.endsWith('.html') || ruta === '')) return guardada;
  // Red primero con timeout: si la red tarda, se sirve la copia y la
  // respuesta (cuando llegue) actualiza la caché para la próxima vez.
  const red = fetch(request).then(async (res) => {
    if (res.ok && !request.headers.has('range')) {
      await cache.put(clave, res.clone()).catch(() => {});
    }
    return res;
  });
  if (!guardada) {
    try { return await red; } catch (e) { return respaldoNavegacion(request, ruta, cache); }
  }
  const aTiempo = Promise.race([
    red.catch(() => null),
    new Promise((res) => setTimeout(() => res(null), TIMEOUT_RED_MS)),
  ]);
  event.waitUntil(red.catch(() => {}));
  const res = await aTiempo;
  return res && res.ok ? res : guardada;
}

async function respaldoNavegacion(request, ruta, cache) {
  // Fallback solo para la navegación principal; un panel (iframe) recibe su
  // propio HTML guardado, nunca el index (evita carcasa dentro de carcasa).
  if (request.mode === 'navigate') {
    if (ruta === '' || ruta === 'index.html') {
      const principal = await cache.match('./index.html?v=180') || await cache.match('./');
      if (principal) return principal;
    } else if (PERMITIDOS.has(ruta)) {
      const propia = await cache.match(claveCache(new URL(request.url)));
      if (propia) return propia;
    }
    return new Response('Sin conexión y sin copia guardada de esta página.', {
      status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  return Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return; // AniList/Drive/Sheets POST: sin tocar
  let url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (!url.protocol.startsWith('http')) return;
  if (MW.test(url.hostname)) return;
  if (request.headers.has('range')) return; // streaming de PDF: directo a red
  if (url.origin !== location.origin) {
    // Solo portadas cross-origin; el resto (APIs, Drive) sin tocar.
    if (request.destination === 'image') event.respondWith(servirPortada(request, url, event));
    return;
  }
  const ruta = rutaDe(url);
  if (ruta === null || !PERMITIDOS.has(ruta)) return; // allowlist runtime
  event.respondWith(servirPropio(request, url, ruta, event));
});

// Avisos push de AnimeAV1 (capítulos nuevos con la app cerrada).
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; }
  catch (e) { d = { cuerpo: event.data ? event.data.text() : '' }; }
  if (!d || typeof d !== 'object') d = {};
  let destino = './';
  try {
    const u = new URL(String(d.url || './'), self.registration.scope);
    if (u.href.startsWith(self.registration.scope)) destino = u.href;
  } catch (e) {}
  const tareas = [self.registration.showNotification(String(d.titulo || 'AnimeAV1 Tracker').slice(0, 120), {
    body: String(d.cuerpo || '').slice(0, 300),
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: String(d.tag || 'capitulos-nuevos').slice(0, 64),
    renotify: true,
    data: { url: destino },
  })];
  if (typeof d.pendientes === 'number' && Number.isFinite(d.pendientes)
    && self.navigator && 'setAppBadge' in self.navigator) {
    tareas.push((d.pendientes > 0
      ? self.navigator.setAppBadge(Math.min(999, Math.trunc(d.pendientes)))
      : self.navigator.clearAppBadge()).catch(() => {}));
  }
  event.waitUntil(Promise.all(tareas));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let destino = self.registration.scope;
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope);
    if (u.href.startsWith(self.registration.scope)) destino = u.href;
  } catch (e) {}
  event.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // La carcasa (raíz o index.html), no un panel en iframe: es quien escucha.
    const cliente = abiertas.find((c) => {
      try {
        const ruta = rutaDe(new URL(c.url));
        return ruta === '' || ruta === 'index.html';
      } catch (e) { return false; }
    });
    if (cliente) {
      // Navegar de verdad al destino sin recargar la carcasa: ella decide
      // panel/atajo a partir de la URL. Si no escucha (versión antigua),
      // se navega el cliente como respaldo.
      cliente.postMessage({ source: 'anime-biblioteca-sw', type: 'abrir-destino', url: destino });
      if ('focus' in cliente) await cliente.focus();
      return;
    }
    await self.clients.openWindow(destino);
  })());
});
