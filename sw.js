// Sube la versión (vNN) cuando cambien los archivos de CORE: el activate borra
// las cachés antiguas. Último bump: v66 (⏭ fuentes SPA: escaneo continuo + fusión capsConocidos + reintento 60 s, 1.35.3).
const CACHE = "animeav1-pwa-v66";
const COVER_CACHE = "anime-covers-v3"; // v3: descarta copias opacas antiguas que podían ser respuestas de error
const MW = /(^|\.)img\d+mw\.xyz$/i;
// Críticos: sin ellos la app no arranca; si falta uno, la instalación debe fallar
// y reintentarse. Opcionales (iconos, privacidad): un 404 suyo no debe impedir
// instalar el service worker.
const CORE = ["./", "./index.html", "./theme.js", "./config.js", "./pwa-api.js", "./popup.js", "./register-sw.js", "./manifest.webmanifest"];
const CORE_OPCIONALES = ["./privacy.html", "./icon16.png", "./icon48.png", "./icon128.png", "./icon192.png", "./icon512.png"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(async c => {
        await c.addAll(CORE);
        await Promise.allSettled(CORE_OPCIONALES.map(u => c.add(u)));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keep = new Set([CACHE, COVER_CACHE]);
    for (const key of await caches.keys()) {
      if (key.startsWith("animeav1-pwa-") || key.startsWith("anime-covers-")) {
        if (!keep.has(key)) await caches.delete(key);
      }
    }
    // Limpia portadas de Manwhaweb guardadas antes (podían ser respuestas de error).
    try {
      const cc = await caches.open(COVER_CACHE);
      for (const r of await cc.keys()) if (MW.test(new URL(r.url).hostname)) await cc.delete(r);
    } catch (_) {}
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  // Solo GET: nunca se cachea un POST (ni se intercepta).
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Portadas de Manwhaweb: sin caché ni intermediarios, que las gestione el navegador.
  if (MW.test(url.hostname)) return;

  // Si ya existe una copia local de una portada, servirla directamente.
  // Esto permite que <img src="URL-original"> use la copia guardada sin
  // convertir respuestas CORS/opaque en Blob.
  if (request.method === "GET" && request.destination === "image") {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request))
    );
    return;
  }

  // Archivos de la propia PWA: red primero (así las actualizaciones llegan
  // solas) y, si no hay conexión, la copia guardada. Una navegación sin
  // conexión (o a una ruta con parámetros de compartir/comparar/atajo) cae a
  // index.html guardado, para que la app abra igual sin red.
  if (url.origin === location.origin) {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok && !request.headers.has("range")) {
          const copy = response.clone();
          caches.open(CACHE).then(c => c.put(request, copy)).catch(() => {});
        }
        return response;
      }).catch(async () => {
        const guardada = await caches.match(request, { ignoreSearch: true });
        if (guardada) return guardada;
        if (request.mode === "navigate") return (await caches.match("./index.html")) || (await caches.match("./"));
        return Response.error();
      })
    );
  }
});

// --- Avisos push: capítulos nuevos con la app cerrada ---------------------------------------------
// El Worker (tarea programada) manda un mensaje cifrado { titulo, cuerpo, tag, url, pendientes }. Chrome exige mostrar
// siempre una notificación al recibir un push.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { cuerpo: event.data ? event.data.text() : "" }; }
  const tareas = [self.registration.showNotification(String(d.titulo || "AnimeAV1 Tracker"), {
    body: String(d.cuerpo || ""),
    icon: "./icon192.png",
    tag: String(d.tag || "capitulos-nuevos"),
    renotify: true,
    data: { url: String(d.url || "./") },
  })];
  // Contador del icono de la app: series en «Viendo» con capítulos sin ver
  if (typeof d.pendientes === "number" && self.navigator && "setAppBadge" in self.navigator) {
    tareas.push((d.pendientes > 0 ? self.navigator.setAppBadge(d.pendientes) : self.navigator.clearAppBadge()).catch(() => {}));
  }
  event.waitUntil(Promise.all(tareas));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Solo se abre dentro del scope de la PWA: una URL externa en el push no debe
  // llevar a otro sitio al pulsar la notificación.
  let destino = self.registration.scope;
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || "./", self.registration.scope);
    if (u.href.startsWith(self.registration.scope)) destino = u.href;
  } catch (e) {}
  event.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of abiertas) {
      if (c.url.startsWith(self.registration.scope) && "focus" in c) { await c.focus(); return; }
    }
    await self.clients.openWindow(destino);
  })());
});
