// Proxy + backend de AnimeAV1 Tracker (Android/PWA y extensión).
//
// Hace cinco trabajos:
//
// 1) PROXY CORS: un navegador normal (a diferencia de una extensión con
//    host_permissions) no puede leer el HTML de animeav1.com/animeflv.net
//    ni la API de novedades de manhwaweb.com (api.manhwaweb.com) si esos
//    sitios no mandan cabeceras CORS. Este Worker pide la página
//    él mismo (sin esa restricción, porque es un servidor) y te la
//    devuelve con las cabeceras que el navegador necesita.
//    Ruta: /?url=<destino> (también /leer?url=<destino>). Solo https y solo
//    los dominios de la lista blanca, también en cada redirección.
//
// 2) PORTADAS: las imágenes de imgNmw.xyz (Manwhaweb) y las de
//    animeflv.net/uploads/ solo se sirven si la petición lleva el Referer de
//    su web (anti-hotlink). Si ?url= apunta a esos dominios, el Worker pide
//    la imagen con ese Referer y la devuelve en bruto (con caché de un año).
//
// 3) LISTAS EN LA NUBE (D1): varios usuarios, login con Google (id_token
//    validado contra las claves públicas de Google) y sincronización entre
//    dispositivos. Todo lo de /api/... (ver la sección «API de listas en la
//    nube» abajo). El Worker emite su propio token de sesión firmado con
//    SESSION_SECRET; no se canjean ni se renuevan tokens de Google aquí.
//
// 4) ENLACE PÚBLICO DE SOLO LECTURA: el propietario de una lista de la nube puede generar un enlace
//    (https://TU-WORKER.workers.dev/v/<código>) que muestra la lista como página web, sin cuenta ni app,
//    y revocarlo cuando quiera. Ver la sección «Enlace público» abajo.
//    La misma lista se sirve también como JSON público en /v/<código>.json: así la app (PWA o extensión)
//    de un amigo puede COMPARAR tu lista con la suya. La página pública incluye un botón que abre la PWA
//    con ese enlace puesto. Variable opcional PWA_URL: dirección de la PWA para ese botón
//    (por defecto https://umenendez.github.io/App-Android-Animeav1/).
//
// 5) AVISOS PUSH de capítulos nuevos con la app cerrada (solo PWA). Ver la sección «Notificaciones push» abajo.
//    Necesita un Cron Trigger opcional: Worker → Settings → Triggers → Cron Triggers → Add → «*/30 * * * *».
//
// Además, GET /version responde { version, capacidades } sin autenticación ni datos sensibles,
// para que la app pueda comprobar qué sabe hacer el Worker desplegado.
//
// ───────────────────────────── DESPLIEGUE ─────────────────────────────
// 1. Crea la base de datos D1 y enlázala al Worker con el binding llamado DB.
//    Ejecuta schema.sql una vez (es idempotente: CREATE TABLE IF NOT EXISTS):
//      wrangler d1 execute <nombre-de-tu-d1> --file schema.sql
//    Las tablas de enlace público y push también se crean solas, y las columnas
//    nuevas de push_subs se añaden solas al arrancar (migración aditiva).
// 2. Despliega este Worker (wrangler deploy, o pega el código en el editor
//    de dash.cloudflare.com y Deploy).
// 3. Configura en el Worker (Settings → Variables and Secrets, o por CLI):
//      wrangler secret put GOOGLE_CLIENT_ID   (Client ID OAuth «Aplicación web»)
//      wrangler secret put SESSION_SECRET     (cadena larga y aleatoria que inventas tú)
//    YA NO hace falta GOOGLE_CLIENT_SECRET: los antiguos /auth/exchange y
//    /auth/refresh se han eliminado (ningún cliente los usaba). Si lo tenías
//    configurado, puedes borrar ese secret del Worker.
// 4. Variables opcionales:
//      ORIGENES_PERMITIDOS  orígenes web que pueden usar /api y /push, separados
//                           por comas. Si se define, SUSTITUYE a los de por
//                           defecto (la PWA y la extensión): inclúyelos también.
//      PWA_URL              dirección de la PWA para el botón «Comparar».
//      VAPID_SUBJECT        contacto para push («mailto:tu@correo»).
//      VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK
//                           claves VAPID como JSON JWK (ver migración abajo).
//                           Si no están, se usa la clave guardada en D1.
//      PUSH_MAX_SUSCRIPCIONES  cupo global de dispositivos push (defecto 500).
//      PUSH_MAX_POR_IP         cupo de dispositivos push por IP (defecto 20).
//      PUSH_MAX_COMPROBACIONES series que revisa cada pasada del Cron (defecto 30).
// 5. En Ajustes de la app pon el mismo Client ID de siempre, y en "Proxy
//    CORS" la URL de este Worker (con /?url= al final, como antes).
// 6. Opcional, para push: añade el Cron Trigger «*/30 * * * *».
//
// Si NO configuras DB / SESSION_SECRET / GOOGLE_CLIENT_ID, el proxy de
// scraping (portadas, migración, registro) sigue funcionando igual; solo
// faltarán las listas en la nube, el enlace público y los avisos push.
//
// Migración VAPID de D1 a secrets (manual, una sola vez; el Worker NO borra
// nada de D1 automáticamente):
//   a) Lee la clave actual sin compartirla con nadie:
//        wrangler d1 execute <nombre-de-tu-d1> --command "SELECT v FROM push_config WHERE k = 'vapid'"
//      El valor es un JSON { "pub": "...", "priv": { ...JWK privado... } }.
//   b) VAPID_PRIVATE_JWK es exactamente ese objeto "priv" en JSON.
//      VAPID_PUBLIC_JWK es { "kty": "EC", "crv": "P-256", "x": <priv.x>, "y": <priv.y> }
//      (las coordenadas x/y ya vienen dentro de "priv").
//   c) Guarda ambos como secrets:
//        wrangler secret put VAPID_PRIVATE_JWK
//        wrangler secret put VAPID_PUBLIC_JWK
//      y despliega el Worker.
//   d) Comprueba que GET /push/clave devuelve la MISMA clave pública ("pub")
//      que antes y que una notificación de prueba llega. Cambiar el par de
//      claves invalidaría las suscripciones existentes, por eso se reutiliza
//      el mismo par.
//   e) Solo tras comprobarlo, borra la copia de D1:
//        wrangler d1 execute <nombre-de-tu-d1> --command "DELETE FROM push_config WHERE k = 'vapid'"
//      Guarda una copia de seguridad de los JWK en un sitio seguro antes de
//      borrar: sin esa clave privada no se puede avisar a los dispositivos ya
//      suscritos.

const WORKER_VERSION = "1.35.7";

// Dominios de texto/JSON que el proxy puede leer (también sus
// subdominios, p. ej. api.manhwaweb.com; siempre https y revalidando
// cada redirección). Debe coincidir con HOSTS_PROXY de descubrir.js:
// al añadir un dominio hay que redesplegar este Worker.
const PERMITIDOS = ["animeav1.com", "animeflv.net", "www.animeflv.net", "manhwaweb.com"];

// Portadas de Manwhaweb
const HOST_IMG_MW = /(^|\.)img\d+mw\.xyz$/i;
const SITIO_MW = "https://manhwaweb.com/"; // web desde la que se ven normalmente las portadas
// Portadas de AnimeFLV (animeflv.net/uploads/…): también exigen el Referer de su web
const HOST_IMG_FLV = /(^|\.)animeflv\.net$/i;
const SITIO_FLV = "https://animeflv.net/";

const CORS_BASE = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Expose-Headers": "X-Proxy-Upstream-Status, X-Proxy-Upstream-Url",
  "X-Content-Type-Options": "nosniff",
};

// ---- Rate limit en memoria (por IP y por cubo) ----
// Es «best effort»: cada isolate de Cloudflare tiene su propio contador y se
// pierde al reciclarse, pero corta ráfagas y abuso evidente sin bloquear el
// uso normal. La IP sale de CF-Connecting-IP (la pone Cloudflare).
const _rateLimit = new Map();
function ipCliente(request) {
  return request.headers.get("CF-Connecting-IP") ||
    String(request.headers.get("X-Forwarded-For") || "").split(",")[0].trim() ||
    "sin-ip";
}
// Devuelve 0 si la petición pasa, o los segundos de espera (Retry-After) si no.
function comprobarRateLimit(clave, limite, ventanaMs = 60000) {
  const ahora = Date.now();
  if (_rateLimit.size > 5000) {
    for (const [k, v] of _rateLimit) if (v.reset <= ahora) _rateLimit.delete(k);
  }
  let e = _rateLimit.get(clave);
  if (!e || e.reset <= ahora) {
    e = { n: 0, reset: ahora + ventanaMs };
    _rateLimit.set(clave, e);
  }
  e.n++;
  return e.n > limite ? Math.max(1, Math.ceil((e.reset - ahora) / 1000)) : 0;
}
const rateLimitIp = (request, cubo, limite) => comprobarRateLimit(`${cubo}:${ipCliente(request)}`, limite);
function respuesta429(retryAfter, headers = {}, json = false) {
  const cabeceras = {
    ...headers,
    "Retry-After": String(retryAfter),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Type": json ? "application/json" : "text/plain; charset=utf-8",
  };
  return new Response(
    json ? JSON.stringify({ error: "Demasiadas peticiones: espera un momento e inténtalo de nuevo" }) : "Demasiadas peticiones",
    { status: 429, headers: cabeceras }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Versión y capacidades del Worker (sin auth ni datos sensibles)
    if (url.pathname === "/version" && (request.method === "GET" || request.method === "HEAD")) {
      const espera = rateLimitIp(request, "publico", 60);
      if (espera) return respuesta429(espera, CORS_BASE, true);
      const cuerpo = JSON.stringify({
        version: WORKER_VERSION,
        capacidades: { ackSeries: true, pushSecreto: true },
      });
      return new Response(request.method === "HEAD" ? null : cuerpo, {
        headers: { ...CORS_BASE, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    // Notificaciones push (alta/baja de dispositivos): mismo CORS restringido que /api, pero sin sesión de Google
    if (url.pathname === "/push" || url.pathname.startsWith("/push/")) return manejarPush(request, env, url);

    // API de listas en la nube (D1): tiene su propio CORS restringido, por eso va antes
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return manejarApi(request, env, url);

    // Lista pública en JSON (para comparar listas desde la app) y página pública (solo lectura, sin sesión)
    const pubJson = url.pathname.match(/^\/v\/([A-Za-z0-9_-]{16,64})\.json$/);
    const pub = url.pathname.match(/^\/v\/([A-Za-z0-9_-]{16,64})\/?$/);
    if ((pubJson || pub) && (request.method === "GET" || request.method === "HEAD")) {
      const espera = rateLimitIp(request, "publico", 60);
      if (espera) return respuesta429(espera, {}, !!pubJson);
      if (pubJson) return datosPublicos(request, env, pubJson[1]);
      return paginaPublica(request, env, pub[1], url);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_BASE });
    }

    // Los antiguos /auth/exchange y /auth/refresh ya no existen (ningún cliente los usaba)
    if (url.pathname.startsWith("/auth/")) {
      return new Response("Ruta no encontrada", {
        status: 404,
        headers: { ...CORS_BASE, "Cache-Control": "no-store" },
      });
    }
    return manejarProxy(url, request);
  },

  // Tarea programada (Cron Trigger): revisa los capítulos nuevos de las series seguidas y envía los avisos push
  async scheduled(event, env, ctx) {
    ctx.waitUntil(revisarCapitulosNuevos(env).catch((e) => console.error("Error en la revisión de capítulos:", e && e.stack || e)));
  },
};

// --- Proxy de scraping ----------------------------------------------------
// Solo https, solo dominios permitidos (también tras cada redirección, máx. 3),
// con timeout de ~10 s y límite de tamaño de respuesta.

const PROXY_TIMEOUT_MS = 10000;
const PROXY_MAX_TEXTO = 2 * 1024 * 1024;   // HTML de una ficha: de sobra
const PROXY_MAX_IMAGEN = 8 * 1024 * 1024;  // portadas: de sobra
const PROXY_MAX_REDIRECTS = 3;

class ErrorProxy extends Error { constructor(status, mensaje) { super(mensaje); this.status = status; } }

const destinoBaseValido = (d) => d.protocol === "https:" && !d.username && !d.password;
const esTextoPermitido = (d) =>
  destinoBaseValido(d) && PERMITIDOS.some((dominio) => d.hostname === dominio || d.hostname.endsWith("." + dominio));
const esImagenMWPermitida = (d) => destinoBaseValido(d) && HOST_IMG_MW.test(d.hostname);
// Solo las imágenes de /uploads/; el resto de animeflv.net (fichas para el scraping) sigue por el proxy de texto
const esImagenFLVPermitida = (d) => destinoBaseValido(d) && HOST_IMG_FLV.test(d.hostname) && d.pathname.startsWith("/uploads/");

// fetch siguiendo redirecciones a mano para revalidar la lista blanca en cada salto.
// El temporizador sigue vivo al devolver: quien lee el cuerpo debe pararlo (clearTimeout).
async function fetchProxy(destino, init, permitido) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  let actual = destino;
  try {
    for (let salto = 0; salto <= PROXY_MAX_REDIRECTS; salto++) {
      const resp = await fetch(actual.toString(), { ...init, redirect: "manual", signal: controller.signal });
      const esRedirect = [301, 302, 303, 307, 308].includes(resp.status) && resp.headers.get("Location");
      if (!esRedirect) return { resp, final: actual, controller, timer };
      try { await resp.body?.cancel(); } catch (_) {}
      if (salto === PROXY_MAX_REDIRECTS) throw new ErrorProxy(502, "Demasiadas redirecciones");
      let siguiente;
      try { siguiente = new URL(resp.headers.get("Location"), actual); }
      catch (_) { throw new ErrorProxy(502, "Redirección inválida"); }
      if (!permitido(siguiente)) throw new ErrorProxy(403, "Redirección a un dominio no permitido");
      actual = siguiente;
    }
    throw new ErrorProxy(502, "Demasiadas redirecciones"); // inalcanzable
  } catch (e) {
    clearTimeout(timer);
    if (e instanceof ErrorProxy) throw e;
    if (e && e.name === "AbortError") throw new ErrorProxy(504, "El sitio de origen tardó demasiado");
    throw new ErrorProxy(502, "No se pudo contactar con el sitio de origen");
  }
}

// Lee el cuerpo como texto con corte duro de tamaño (content-length y lectura acotada).
async function leerTextoLimitado(resp, limite, timer) {
  try {
    const declarado = Number(resp.headers.get("Content-Length"));
    if (Number.isFinite(declarado) && declarado > limite) {
      try { await resp.body?.cancel(); } catch (_) {}
      throw new ErrorProxy(413, "La respuesta del sitio de origen es demasiado grande");
    }
    if (!resp.body) return "";
    const reader = resp.body.getReader();
    const partes = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limite) {
        try { await reader.cancel(); } catch (_) {}
        throw new ErrorProxy(413, "La respuesta del sitio de origen es demasiado grande");
      }
      partes.push(value);
    }
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const p of partes) { bytes.set(p, o); o += p.length; }
    return new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof ErrorProxy) throw e;
    if (e && e.name === "AbortError") throw new ErrorProxy(504, "El sitio de origen tardó demasiado");
    throw new ErrorProxy(502, "No se pudo leer la respuesta del sitio de origen");
  } finally {
    clearTimeout(timer);
  }
}

async function manejarProxy(url, request) {
  const espera = rateLimitIp(request, "proxy", 120);
  if (espera) return respuesta429(espera, CORS_BASE);
  const objetivo = url.searchParams.get("url");
  if (!objetivo) {
    return new Response("Falta el parámetro ?url=", { status: 400, headers: CORS_BASE });
  }

  let destino;
  try {
    destino = new URL(objetivo);
  } catch (e) {
    return new Response("URL inválida", { status: 400, headers: CORS_BASE });
  }
  if (!destinoBaseValido(destino)) {
    return new Response("Solo se admiten destinos https", { status: 400, headers: CORS_BASE });
  }

  // Imágenes de Manwhaweb / AnimeFLV: se devuelven en bruto, con el Referer correcto
  if (esImagenMWPermitida(destino)) return manejarImagenProxy(destino, request, SITIO_MW, esImagenMWPermitida);
  if (esImagenFLVPermitida(destino)) return manejarImagenProxy(destino, request, SITIO_FLV, esImagenFLVPermitida);

  if (!esTextoPermitido(destino)) {
    return new Response("Dominio no permitido", { status: 403, headers: CORS_BASE });
  }

  try {
    const { resp, final, timer } = await fetchProxy(destino, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        "Referer": `https://${destino.hostname}/`,
      },
    }, esTextoPermitido);
    const texto = await leerTextoLimitado(resp, PROXY_MAX_TEXTO, timer);

    return new Response(texto, {
      // Si el sitio de origen dio error, lo pasamos como cabecera aparte y
      // respondemos 200 al navegador: así la app puede leer el cuerpo (para
      // saber qué pasó) en vez de que fetch() lo trate como fallo genérico.
      // OJO: estas cabeceras solo las ve el navegador si van en
      // Access-Control-Expose-Headers (ver CORS_BASE arriba).
      status: 200,
      headers: {
        ...CORS_BASE,
        "Content-Type": "text/html; charset=utf-8",
        // El HTML ajeno no debe ejecutarse en el origen del Worker si alguien
        // abre la URL del proxy directamente en el navegador.
        "Content-Security-Policy": "sandbox",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Proxy-Upstream-Status": String(resp.status),
        "X-Proxy-Upstream-Url": final.toString(),
      },
    });
  } catch (e) {
    const status = e instanceof ErrorProxy ? e.status : 502;
    return new Response(e instanceof ErrorProxy ? e.message : "Error del proxy", {
      status,
      headers: { ...CORS_BASE, "Cache-Control": "no-store", "Content-Security-Policy": "sandbox" },
    });
  }
}

// --- Portadas (Manwhaweb / AnimeFLV) --------------------------------------
// Aquí SÍ se devuelve el código de error real (no 200): un <img> necesita
// un fallo de verdad para pasar al siguiente intento. La imagen se sirve en
// streaming contando bytes: si pasa del límite, se corta.

async function manejarImagenProxy(destino, request, sitio, permitido) {
  try {
    const { resp: origen, final, controller, timer } = await fetchProxy(destino, {
      headers: {
        "Referer": sitio,
        "Origin": sitio.replace(/\/$/, ""),
        "User-Agent": request.headers.get("User-Agent") || "Mozilla/5.0",
        "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
      },
      cf: { cacheEverything: true, cacheTtl: 31536000 },
    }, permitido);
    if (!origen.ok) {
      clearTimeout(timer);
      try { await origen.body?.cancel(); } catch (_) {}
      return new Response(`Origen respondió ${origen.status}`, { status: 502, headers: CORS_BASE });
    }
    const tipo = String(origen.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (tipo && !tipo.startsWith("image/") && tipo !== "application/octet-stream") {
      clearTimeout(timer);
      try { await origen.body?.cancel(); } catch (_) {}
      return new Response("El origen no devolvió una imagen", { status: 502, headers: CORS_BASE });
    }
    const declarado = Number(origen.headers.get("Content-Length"));
    if (Number.isFinite(declarado) && declarado > PROXY_MAX_IMAGEN) {
      clearTimeout(timer);
      try { await origen.body?.cancel(); } catch (_) {}
      return new Response("La imagen es demasiado grande", { status: 413, headers: CORS_BASE });
    }
    let total = 0;
    const contador = new TransformStream({
      transform(chunk, ctrl) {
        total += chunk.length;
        if (total > PROXY_MAX_IMAGEN) {
          clearTimeout(timer);
          controller.abort();
          ctrl.error(new Error("La imagen es demasiado grande"));
          return;
        }
        ctrl.enqueue(chunk);
      },
      flush() { clearTimeout(timer); },
    });
    const cuerpo = origen.body ? origen.body.pipeThrough(contador) : null;
    if (!cuerpo) clearTimeout(timer);
    const headers = {
      ...CORS_BASE,
      "Content-Type": tipo || "image/webp",
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Proxy-Upstream-Url": final.toString(),
    };
    if (Number.isFinite(declarado) && declarado >= 0) headers["Content-Length"] = String(declarado);
    return new Response(cuerpo, { status: 200, headers });
  } catch (e) {
    const status = e instanceof ErrorProxy ? e.status : 502;
    return new Response(e instanceof ErrorProxy ? e.message : "Error del proxy de imágenes", {
      status,
      headers: { ...CORS_BASE, "Cache-Control": "no-store", "Content-Security-Policy": "sandbox" },
    });
  }
}

// --- API de listas en la nube (D1) ----------------------------------------
// Varios usuarios: cada uno inicia sesión con Google y solo ve sus listas y las que
// le comparten. Requiere (ver schema.sql y las instrucciones de despliegue):
//   · binding D1 llamado DB
//   · secret GOOGLE_CLIENT_ID   (el mismo de siempre; sirve para validar el login)
//   · secret SESSION_SECRET     (una cadena larga y aleatoria que inventas tú)
//   · variable ORIGENES_PERMITIDOS (opcional): orígenes web que pueden usar la API,
//     separados por comas. Por defecto: https://umenendez.github.io (la PWA) y
//     chrome-extension://cmlaaboekekgplbjbocbjmplnnmjjjpa (la extensión de Chrome). Si defines la
//     variable, SUSTITUYE a estos: incluye también el de la extensión.
//
// Flujo de login: la app obtiene un "id_token" de Google (Google Identity Services), lo
// manda a POST /api/login y el Worker lo valida con las claves públicas de Google. Si es
// válido, devuelve su PROPIO token de sesión, que dura SESION_DIAS días: así no hay que
// volver a iniciar sesión cada hora como pasa con los tokens de Google.

const SESION_DIAS = 60;
const MAX_CAMBIOS = 200;
// La PWA (GitHub Pages) y la extensión de Chrome (su origen sale del "key" del manifest.json).
const ORIGENES_POR_DEFECTO = "https://umenendez.github.io,chrome-extension://cmlaaboekekgplbjbocbjmplnnmjjjpa";

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64uDeBytes(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function bytesDeB64u(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(str.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const jsonDeB64u = (s) => JSON.parse(dec.decode(bytesDeB64u(s)));
const b64uDeJson = (o) => b64uDeBytes(enc.encode(JSON.stringify(o)));

// ---- CORS restringido para /api ----
function origenesPermitidos(env) {
  return String(env.ORIGENES_PERMITIDOS || ORIGENES_POR_DEFECTO).split(",").map((s) => s.trim()).filter(Boolean);
}
function corsApi(request, env) {
  const origen = request.headers.get("Origin");
  const base = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origen && origenesPermitidos(env).includes(origen)) base["Access-Control-Allow-Origin"] = origen;
  return base;
}
// Un navegador desde un origen no autorizado no puede usar la API (aunque tenga token).
// Peticiones sin Origin (curl, pruebas) pasan: lo que protege los datos es el token.
function origenBloqueado(request, env) {
  const origen = request.headers.get("Origin");
  return !!origen && !origenesPermitidos(env).includes(origen);
}

// ---- Token de sesión propio (JWT HS256) ----
async function claveHmac(env) {
  return crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function firmarSesion(env, usuario) {
  const ahora = Math.floor(Date.now() / 1000);
  const payload = { sub: usuario.sub, email: usuario.email, name: usuario.name, iat: ahora, exp: ahora + SESION_DIAS * 86400 };
  const cuerpo = b64uDeJson({ alg: "HS256", typ: "JWT" }) + "." + b64uDeJson(payload);
  const firma = await crypto.subtle.sign("HMAC", await claveHmac(env), enc.encode(cuerpo));
  return { token: cuerpo + "." + b64uDeBytes(firma), exp: payload.exp };
}
async function verificarSesion(env, token) {
  const partes = String(token || "").split(".");
  if (partes.length !== 3) return null;
  try {
    if (jsonDeB64u(partes[0]).alg !== "HS256") return null;
    const ok = await crypto.subtle.verify("HMAC", await claveHmac(env), bytesDeB64u(partes[2]), enc.encode(partes[0] + "." + partes[1]));
    if (!ok) return null;
    const p = jsonDeB64u(partes[1]);
    if (!p.sub || !p.email || p.exp < Date.now() / 1000) return null;
    return { sub: p.sub, email: String(p.email).toLowerCase(), name: p.name || "" };
  } catch (_) { return null; }
}

// ---- Validación del id_token de Google (RS256 con las claves públicas de Google) ----
let _jwks = { keys: null, t: 0 };
async function clavesGoogle(forzar) {
  if (!forzar && _jwks.keys && Date.now() - _jwks.t < 3600e3) return _jwks.keys;
  const r = await fetch("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("No se pudieron obtener las claves de Google");
  _jwks = { keys: (await r.json()).keys || [], t: Date.now() };
  return _jwks.keys;
}
async function verificarIdTokenGoogle(idToken, env) {
  const partes = String(idToken || "").split(".");
  if (partes.length !== 3) throw new Error("Token de Google con formato inválido");
  const cabecera = jsonDeB64u(partes[0]);
  if (cabecera.alg !== "RS256") throw new Error("Algoritmo no admitido");
  let jwk = (await clavesGoogle(false)).find((k) => k.kid === cabecera.kid);
  if (!jwk) jwk = (await clavesGoogle(true)).find((k) => k.kid === cabecera.kid); // Google rota las claves
  if (!jwk) throw new Error("Clave de firma desconocida");
  const clave = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valido = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", clave, bytesDeB64u(partes[2]), enc.encode(partes[0] + "." + partes[1]));
  if (!valido) throw new Error("Firma de Google inválida");
  const c = jsonDeB64u(partes[1]);
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") throw new Error("Emisor inválido");
  if (c.aud !== env.GOOGLE_CLIENT_ID) throw new Error("El token no es para esta aplicación");
  if (!c.exp || c.exp < Date.now() / 1000) throw new Error("El token de Google ha caducado");
  if (!c.sub || !c.email || c.email_verified !== true) throw new Error("Cuenta de Google sin email verificado");
  return { sub: String(c.sub), email: String(c.email).toLowerCase(), name: String(c.name || "") };
}

// ---- Utilidades de respuesta / validación ----
function resp(request, env, cuerpo, status = 200, headersExtra = {}) {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      ...corsApi(request, env),
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headersExtra,
    },
  });
}
class ErrorApi extends Error {
  constructor(status, mensaje, headers) { super(mensaje); this.status = status; this.headers = headers || {}; }
}
const texto = (v, max) => String(v ?? "").slice(0, max);
const ID_VALIDO = /^[A-Za-z0-9_-]{6,64}$/;
const EMAIL_VALIDO = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
// Cuerpo JSON con límite de tamaño (2 MB: un lote de 200 series puede ser grande).
// Se comprueba Content-Length y además se lee de forma acotada por si miente o no viene.
const MAX_JSON = 2 * 1024 * 1024;
async function leerJson(request) {
  const declarado = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declarado) && declarado > MAX_JSON) throw new ErrorApi(413, "Cuerpo demasiado grande");
  let crudo;
  try {
    if (!request.body) throw new Error("sin cuerpo");
    const reader = request.body.getReader();
    const partes = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_JSON) {
        try { await reader.cancel(); } catch (_) {}
        throw new ErrorApi(413, "Cuerpo demasiado grande");
      }
      partes.push(value);
    }
    const bytes = new Uint8Array(total);
    let o = 0;
    for (const parte of partes) { bytes.set(parte, o); o += parte.length; }
    crudo = dec.decode(bytes);
  } catch (e) {
    if (e instanceof ErrorApi) throw e;
    throw new ErrorApi(400, "Cuerpo JSON inválido");
  }
  try {
    const j = JSON.parse(crudo);
    if (j && typeof j === "object") return j;
  } catch (_) {}
  throw new ErrorApi(400, "Cuerpo JSON inválido");
}
// Como leerJson pero el cuerpo es opcional ({} si viene vacío o no es JSON);
// el límite de tamaño sí se sigue aplicando.
async function leerJsonOpcional(request) {
  try { return await leerJson(request); }
  catch (e) { if (e instanceof ErrorApi && e.status === 413) throw e; return {}; }
}
// URL guardada en una serie: solo http/https (o vacío). Si viene otra cosa
// (javascript:, data:, texto suelto de datos viejos…) se guarda "" en vez de
// rechazar todo el lote, para no romper la sincronización de datos antiguos.
function urlHttpSegura(v, max = 1000) {
  const t = String(v ?? "").trim().slice(0, max);
  if (!t) return "";
  try {
    const d = new URL(t);
    return (d.protocol === "https:" || d.protocol === "http:") && !d.username && !d.password ? t : "";
  } catch (_) { return ""; }
}

// ---- Acceso a listas ----
// Devuelve "propietario" | "edicion" | "lectura" | null. Sin acceso se responde 404 (no se
// revela si la lista existe).
async function rolEnLista(env, usuario, listaId) {
  // Una sola consulta (antes eran dos seguidas): la lista y, si no eres el propietario, tu fila de miembro
  const f = await env.DB.prepare(
    "SELECT l.propietario AS propietario, m.rol AS rol FROM listas l LEFT JOIN miembros m ON m.lista_id = l.id AND m.email = ? WHERE l.id = ?"
  ).bind(usuario.email, listaId).first();
  if (!f) return null;
  if (f.propietario === usuario.sub) return "propietario";
  if (!f.rol) return null;
  return f.rol === "edicion" ? "edicion" : "lectura";
}
async function exigirRol(env, usuario, listaId, roles) {
  const rol = await rolEnLista(env, usuario, listaId);
  if (!rol) throw new ErrorApi(404, "Lista no encontrada");
  if (!roles.includes(rol)) throw new ErrorApi(403, "No tienes permiso para esto en esta lista");
  return rol;
}
const listaParaCliente = (f, rol) => ({
  id: f.id, nombre: f.nombre, generos: JSON.parse(f.generos || "[]"), actualizado: f.actualizado, rol,
});

// ---- Router ----
async function manejarApi(request, env, url) {
  if (origenBloqueado(request, env)) {
    return new Response("Origen no permitido", { status: 403, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsApi(request, env) });
  const espera = rateLimitIp(request, "api", 60);
  if (espera) return respuesta429(espera, corsApi(request, env), true);
  if (!env.DB) return resp(request, env, { error: "Falta el binding D1 llamado DB en el Worker." }, 500);
  if (!env.SESSION_SECRET || !env.GOOGLE_CLIENT_ID) {
    return resp(request, env, { error: "Faltan los secrets SESSION_SECRET y/o GOOGLE_CLIENT_ID en el Worker." }, 500);
  }
  try {
    const ruta = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    const metodo = request.method;

    if (ruta[0] === "login" && metodo === "POST") return await apiLogin(request, env);

    const auth = request.headers.get("Authorization") || "";
    const usuario = await verificarSesion(env, auth.replace(/^Bearer\s+/i, ""));
    if (!usuario) throw new ErrorApi(401, "Sesión no válida o caducada: vuelve a iniciar sesión");

    if (ruta[0] === "yo" && metodo === "GET") return resp(request, env, { usuario });
    if (ruta[0] === "listas") {
      if (ruta.length === 1 && metodo === "GET") return await apiListas(request, env, usuario);
      if (ruta.length === 1 && metodo === "POST") return await apiCrearLista(request, env, usuario);
      const id = ruta[1];
      if (ruta.length === 2 && metodo === "GET") return await apiLista(request, env, usuario, id);
      if (ruta.length === 2 && metodo === "PATCH") return await apiEditarLista(request, env, usuario, id);
      if (ruta.length === 2 && metodo === "DELETE") return await apiBorrarLista(request, env, usuario, id);
      if (ruta[2] === "series" && ruta.length === 3 && metodo === "GET") return await apiSeriesGet(request, env, usuario, id, url);
      if (ruta[2] === "series" && ruta.length === 3 && metodo === "POST") return await apiSeriesPost(request, env, usuario, id);
      if (ruta[2] === "enlace" && ruta.length === 3 && metodo === "GET") return await apiEnlaceGet(request, env, usuario, id, url);
      if (ruta[2] === "enlace" && ruta.length === 3 && metodo === "POST") return await apiEnlaceCrear(request, env, usuario, id, url);
      if (ruta[2] === "enlace" && ruta.length === 3 && metodo === "DELETE") return await apiEnlaceQuitar(request, env, usuario, id);
      if (ruta[2] === "miembros" && ruta.length === 3 && metodo === "POST") return await apiMiembroAnadir(request, env, usuario, id);
      if (ruta[2] === "miembros" && ruta.length === 3 && metodo === "DELETE") return await apiMiembroQuitar(request, env, usuario, id, url);
    }
    throw new ErrorApi(404, "Ruta no encontrada");
  } catch (e) {
    if (e instanceof ErrorApi) return resp(request, env, { error: e.message }, e.status, e.headers);
    console.error("Error en la API:", e && e.stack || e);
    return resp(request, env, { error: "Error interno del servidor" }, 500);
  }
}

async function apiLogin(request, env) {
  const { id_token } = await leerJson(request);
  let usuario;
  try { usuario = await verificarIdTokenGoogle(id_token, env); }
  catch (e) { throw new ErrorApi(401, "Login de Google rechazado: " + e.message); }
  const ahora = Date.now();
  await env.DB.prepare(
    "INSERT INTO usuarios (sub, email, nombre, creado, ultimo_acceso) VALUES (?, ?, ?, ?, ?) " +
    "ON CONFLICT(sub) DO UPDATE SET email = excluded.email, nombre = excluded.nombre, ultimo_acceso = excluded.ultimo_acceso"
  ).bind(usuario.sub, usuario.email, usuario.name, ahora, ahora).run();
  const { token, exp } = await firmarSesion(env, usuario);
  return resp(request, env, { token, exp, usuario });
}

async function apiListas(request, env, usuario) {
  const { results } = await env.DB.prepare(
    "SELECT id, nombre, generos, actualizado, 'propietario' AS rol FROM listas WHERE propietario = ? " +
    "UNION ALL " +
    "SELECT l.id, l.nombre, l.generos, l.actualizado, m.rol AS rol FROM miembros m JOIN listas l ON l.id = m.lista_id WHERE m.email = ? " +
    "ORDER BY nombre COLLATE NOCASE"
  ).bind(usuario.sub, usuario.email).all();
  return resp(request, env, { listas: results.map((f) => listaParaCliente(f, f.rol)) });
}

async function apiCrearLista(request, env, usuario) {
  const b = await leerJson(request);
  // El id lo puede traer la app (así una lista local se sube con el mismo id). Si ya existe y es
  // tuya, la petición es idempotente (se actualiza); si es de otro, conflicto.
  const id = b.id ? String(b.id) : crypto.randomUUID().replace(/-/g, "");
  if (!ID_VALIDO.test(id)) throw new ErrorApi(400, "Id de lista inválido (6-64 caracteres: letras, números, - y _)");
  const nombre = texto(b.nombre, 100).trim();
  if (!nombre) throw new ErrorApi(400, "Falta el nombre de la lista");
  const generos = JSON.stringify(Array.isArray(b.generos) ? b.generos.slice(0, 200).map((g) => texto(g, 60)) : []);
  const existente = await env.DB.prepare("SELECT propietario FROM listas WHERE id = ?").bind(id).first();
  if (existente && existente.propietario !== usuario.sub) throw new ErrorApi(409, "Ese id de lista ya está en uso");
  const ahora = Date.now();
  await env.DB.prepare(
    "INSERT INTO listas (id, propietario, nombre, generos, creado, actualizado) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, generos = excluded.generos, actualizado = excluded.actualizado"
  ).bind(id, usuario.sub, nombre, generos, ahora, ahora).run();
  return resp(request, env, { lista: { id, nombre, generos: JSON.parse(generos), actualizado: ahora, rol: "propietario" } }, existente ? 200 : 201);
}

async function apiLista(request, env, usuario, id) {
  const rol = await exigirRol(env, usuario, id, ["propietario", "edicion", "lectura"]);
  const f = await env.DB.prepare("SELECT id, nombre, generos, actualizado FROM listas WHERE id = ?").bind(id).first();
  const out = { lista: listaParaCliente(f, rol) };
  if (rol === "propietario") {
    const { results } = await env.DB.prepare("SELECT email, rol FROM miembros WHERE lista_id = ? ORDER BY email").bind(id).all();
    out.miembros = results;
  }
  return resp(request, env, out);
}

async function apiEditarLista(request, env, usuario, id) {
  const rol = await exigirRol(env, usuario, id, ["propietario", "edicion"]);
  const b = await leerJson(request);
  const sets = [], vals = [];
  if (b.nombre !== undefined) {
    if (rol !== "propietario") throw new ErrorApi(403, "Solo el propietario puede cambiar el nombre");
    const nombre = texto(b.nombre, 100).trim();
    if (!nombre) throw new ErrorApi(400, "El nombre no puede estar vacío");
    sets.push("nombre = ?"); vals.push(nombre);
  }
  if (b.generos !== undefined) {
    if (!Array.isArray(b.generos)) throw new ErrorApi(400, "generos debe ser una lista");
    sets.push("generos = ?"); vals.push(JSON.stringify(b.generos.slice(0, 200).map((g) => texto(g, 60))));
  }
  if (!sets.length) throw new ErrorApi(400, "Nada que actualizar");
  sets.push("actualizado = ?"); vals.push(Date.now());
  await env.DB.prepare(`UPDATE listas SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, id).run();
  const f = await env.DB.prepare("SELECT id, nombre, generos, actualizado FROM listas WHERE id = ?").bind(id).first();
  return resp(request, env, { lista: listaParaCliente(f, rol) });
}

async function apiBorrarLista(request, env, usuario, id) {
  await exigirRol(env, usuario, id, ["propietario"]);
  await asegurarTablaEnlaces(env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM enlaces_publicos WHERE lista_id = ?").bind(id),
    env.DB.prepare("DELETE FROM series WHERE lista_id = ?").bind(id),
    env.DB.prepare("DELETE FROM miembros WHERE lista_id = ?").bind(id),
    env.DB.prepare("DELETE FROM listas WHERE id = ?").bind(id),
  ]);
  return resp(request, env, { ok: true });
}

// GET /api/listas/:id/series?since=<ms>  → series cambiadas desde `since` (borradas incluidas).
// La app guarda `hasta` y lo manda como `since` la próxima vez (conviene restarle ~2 s de margen:
// aplicar dos veces el mismo cambio es inofensivo, perderlo no).
async function apiSeriesGet(request, env, usuario, id, url) {
  const rol = await exigirRol(env, usuario, id, ["propietario", "edicion", "lectura"]);
  const since = Math.max(0, Number(url.searchParams.get("since")) || 0);
  const { results } = await env.DB.prepare(
    "SELECT id, titulo, url, nota, estado, genero, portada, ultimo_cap_url, extra, actualizado, servidor, borrada " +
    "FROM series WHERE lista_id = ? AND servidor > ? ORDER BY servidor, id"
  ).bind(id, since).all();
  const series = results.map((f) => ({
    id: f.id, titulo: f.titulo, url: f.url, nota: f.nota, estado: f.estado, genero: f.genero,
    portada: f.portada, ultimo_cap_url: f.ultimo_cap_url, extra: safeJson(f.extra),
    actualizado: f.actualizado, servidor: f.servidor, borrada: !!f.borrada,
  }));
  const hasta = results.length ? results[results.length - 1].servidor : since;
  return resp(request, env, { series, hasta, ahora: Date.now(), rol });
}
function safeJson(s) { try { return JSON.parse(s); } catch (_) { return {}; } }

// POST /api/listas/:id/series  { cambios: [ {id, titulo, url, nota, estado, genero, portada,
//   ultimo_cap_url, extra, actualizado, borrada}, ... ] }  (máx. 200 por petición)
// Cada cambio se aplica solo si es más reciente (campo `actualizado`) que lo que ya hay.
// Respuesta: { ok, recibidos, ahora, resultados: [{ id, aplicado }], conflictos }.
async function apiSeriesPost(request, env, usuario, id) {
  await exigirRol(env, usuario, id, ["propietario", "edicion"]);
  const { cambios } = await leerJson(request);
  if (!Array.isArray(cambios)) throw new ErrorApi(400, "Falta la lista «cambios»");
  if (cambios.length > MAX_CAMBIOS) throw new ErrorApi(413, `Máximo ${MAX_CAMBIOS} cambios por petición`);
  const ahora = Date.now();
  // Validación completa ANTES de escribir nada: un campo que no cabe o una
  // URL no http/https rechaza el lote entero (CAMPO_NO_REPRESENTABLE:<campo>)
  // en vez de truncarse/descartarse en silencio y perder el dato.
  const LIMITES = { titulo: 300, url: 2000, estado: 40, genero: 300, portada: 2000, ultimo_cap_url: 2000 };
  const urlValida = (v) => {
    const t = String(v ?? "").trim();
    if (!t) return "";
    try {
      const d = new URL(t);
      if ((d.protocol === "https:" || d.protocol === "http:") && !d.username && !d.password) return t;
    } catch (_) {}
    return null;
  };
  const validados = cambios.map((c) => {
    if (!c || typeof c !== "object" || !ID_VALIDO.test(String(c.id))) throw new ErrorApi(400, "Serie con id inválido (6-64 caracteres: letras, números, - y _)");
    const extraObj = c.extra && typeof c.extra === "object" && !Array.isArray(c.extra) ? c.extra : {};
    if (c.borrada) return { c, extra: JSON.stringify(extraObj), nota: null, url: "", portada: "", ultimo: "" };
    for (const [campo, max] of Object.entries(LIMITES)) {
      const v = c[campo];
      if (v !== undefined && v !== null && typeof v !== "string") throw new ErrorApi(400, `CAMPO_NO_REPRESENTABLE:${campo}`);
      if (String(v ?? "").length > max) throw new ErrorApi(400, `CAMPO_NO_REPRESENTABLE:${campo}`);
    }
    if (!String(c.titulo ?? "").trim()) throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:titulo");
    const notaCruda = c.nota === null || c.nota === undefined || c.nota === "" ? null : Number(c.nota);
    if (notaCruda !== null && (!Number.isFinite(notaCruda) || notaCruda < 0 || notaCruda > 10)) {
      throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:nota");
    }
    let url = urlValida(c.url);
    if (url === null) {
      // La URL interna de un grupo («group:<id>») sí se conserva tal cual.
      if (extraObj.isGroup && /^group:[A-Za-z0-9_-]{1,100}$/.test(String(c.url).trim())) url = String(c.url).trim();
      else throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:url");
    }
    const portada = urlValida(c.portada);
    if (portada === null) throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:portada");
    const ultimo = urlValida(c.ultimo_cap_url);
    if (ultimo === null) throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:ultimo_cap_url");
    if (extraObj.group !== undefined && (typeof extraObj.group !== "string" || extraObj.group.length > 300)) {
      throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:grupo");
    }
    if (extraObj.anilistId !== undefined && !(Number.isInteger(extraObj.anilistId) && extraObj.anilistId > 0)) {
      throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:anilistId");
    }
    if (extraObj.groupId !== undefined && (typeof extraObj.groupId !== "string" || extraObj.groupId.length > 100)) {
      throw new ErrorApi(400, "CAMPO_NO_REPRESENTABLE:groupId");
    }
    const extra = JSON.stringify(extraObj);
    if (extra.length > 4000) throw new ErrorApi(413, "El campo extra de una serie es demasiado grande");
    return { c, extra, nota: notaCruda, url, portada, ultimo };
  });
  const sentencias = [];
  for (const { c, extra, nota, url, portada, ultimo } of validados) {
    // No se aceptan horas del futuro (un reloj mal puesto ganaría para siempre a los demás)
    const act = Math.min(Number(c.actualizado) || ahora, ahora + 60e3);
    sentencias.push(env.DB.prepare(
      "INSERT INTO series (lista_id, id, titulo, url, nota, estado, genero, portada, ultimo_cap_url, extra, actualizado, servidor, borrada) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(lista_id, id) DO UPDATE SET titulo = excluded.titulo, url = excluded.url, nota = excluded.nota, " +
      "estado = excluded.estado, genero = excluded.genero, portada = excluded.portada, ultimo_cap_url = excluded.ultimo_cap_url, " +
      "extra = excluded.extra, actualizado = excluded.actualizado, servidor = excluded.servidor, borrada = excluded.borrada " +
      "WHERE excluded.actualizado >= series.actualizado"
    ).bind(
      id, String(c.id), String(c.titulo ?? ""), url, nota, String(c.estado ?? ""), String(c.genero ?? ""),
      portada, ultimo, extra, act, ahora, c.borrada ? 1 : 0
    ));
  }
  // Ack real por cambio: D1 devuelve meta.changes por sentencia, en orden.
  // aplicado=false significa que había una versión más reciente y este cambio
  // perdió el conflicto (last-write-wins): el cliente ya no debe darlo por enviado.
  const resultados = [];
  for (let i = 0; i < sentencias.length; i += 50) {
    const lote = await env.DB.batch(sentencias.slice(i, i + 50));
    lote.forEach((r, k) => {
      resultados.push({ id: String(cambios[i + k].id), aplicado: Number(r && r.meta && r.meta.changes) > 0 });
    });
  }
  const conflictos = resultados.filter((r) => !r.aplicado).length;
  return resp(request, env, { ok: true, recibidos: cambios.length, ahora, resultados, conflictos });
}

async function apiMiembroAnadir(request, env, usuario, id) {
  await exigirRol(env, usuario, id, ["propietario"]);
  const b = await leerJson(request);
  const email = String(b.email || "").trim().toLowerCase();
  // Solo roles explícitos: cualquier otra cosa (u omitido) es «lectura»
  const rol = b.rol === "edicion" ? "edicion" : "lectura";
  if (!EMAIL_VALIDO.test(email)) throw new ErrorApi(400, "Email inválido");
  if (email === usuario.email) throw new ErrorApi(400, "Ya eres el propietario de la lista");
  await env.DB.prepare(
    "INSERT INTO miembros (lista_id, email, rol) VALUES (?, ?, ?) ON CONFLICT(lista_id, email) DO UPDATE SET rol = excluded.rol"
  ).bind(id, email, rol).run();
  return resp(request, env, { ok: true, email, rol });
}

async function apiMiembroQuitar(request, env, usuario, id, url) {
  await exigirRol(env, usuario, id, ["propietario"]);
  const email = String(url.searchParams.get("email") || "").trim().toLowerCase();
  if (!email) throw new ErrorApi(400, "Falta ?email=");
  await env.DB.prepare("DELETE FROM miembros WHERE lista_id = ? AND email = ?").bind(id, email).run();
  return resp(request, env, { ok: true });
}

// --- Enlace público de solo lectura ----------------------------------------
// El propietario de una lista de la nube genera un enlace /v/<código> que cualquiera puede abrir
// (sin cuenta y sin instalar nada) para ver la lista como una página web. Es solo lectura: el
// código solo sirve para ver esa página, no da acceso a la API ni a las demás listas.
//   · Una lista tiene como mucho un enlace.
//   · «Revocar» borra el enlace: deja de funcionar al instante (la página no se guarda en caché).
//   · «Renovar» lo sustituye por otro código nuevo: el anterior deja de valer.
//   · Se muestran título, portada, nota, estado, géneros y enlace de cada serie; nada más
//     (ni el último capítulo visto, ni quién más tiene acceso a la lista, ni el email del dueño).
// La tabla se crea sola la primera vez que se usa: no hay que tocar schema.sql.

let _tablaEnlaces = false;
async function asegurarTablaEnlaces(env) {
  if (_tablaEnlaces) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS enlaces_publicos (token TEXT PRIMARY KEY, lista_id TEXT NOT NULL UNIQUE, creado INTEGER NOT NULL)"
  ).run();
  _tablaEnlaces = true;
}
const urlEnlace = (url, token) => `${url.origin}/v/${token}`;

async function apiEnlaceGet(request, env, usuario, id, url) {
  await exigirRol(env, usuario, id, ["propietario"]);
  await asegurarTablaEnlaces(env);
  const f = await env.DB.prepare("SELECT token, creado FROM enlaces_publicos WHERE lista_id = ?").bind(id).first();
  return resp(request, env, { enlace: f ? { token: f.token, url: urlEnlace(url, f.token), creado: f.creado } : null });
}

// POST /api/listas/:id/enlace            → crea el enlace (o devuelve el que ya existe)
// POST /api/listas/:id/enlace {renovar}  → lo sustituye por uno nuevo
async function apiEnlaceCrear(request, env, usuario, id, url) {
  await exigirRol(env, usuario, id, ["propietario"]);
  await asegurarTablaEnlaces(env);
  const b = await leerJsonOpcional(request);
  const renovar = !!b.renovar;
  if (!renovar) {
    const ya = await env.DB.prepare("SELECT token, creado FROM enlaces_publicos WHERE lista_id = ?").bind(id).first();
    if (ya) return resp(request, env, { enlace: { token: ya.token, url: urlEnlace(url, ya.token), creado: ya.creado } });
  }
  const token = b64uDeBytes(crypto.getRandomValues(new Uint8Array(24))); // 192 bits: imposible de adivinar
  const creado = Date.now();
  // lista_id es UNIQUE: si ya había enlace, INSERT OR REPLACE lo sustituye (el código viejo deja de valer)
  await env.DB.prepare("INSERT OR REPLACE INTO enlaces_publicos (token, lista_id, creado) VALUES (?, ?, ?)").bind(token, id, creado).run();
  return resp(request, env, { enlace: { token, url: urlEnlace(url, token), creado } }, 201);
}

async function apiEnlaceQuitar(request, env, usuario, id) {
  await exigirRol(env, usuario, id, ["propietario"]);
  await asegurarTablaEnlaces(env);
  await env.DB.prepare("DELETE FROM enlaces_publicos WHERE lista_id = ?").bind(id).run();
  return resp(request, env, { ok: true });
}

// ---- Página pública (GET /v/<código>) ----
// Mismos estados que la app: [valor guardado, etiqueta, clase CSS]
const ESTADOS_PUBLICOS = [
  ["-", "Viendo", "viendo"], ["✔", "Visto", "visto"], ["✖", "Sin ver", "sin"], ["📉", "Dropeado", "drop"], ["@", "Por ver", "por"],
];
const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function enlaceHttp(u) {
  try { const d = new URL(String(u || "").trim()); return d.protocol === "https:" || d.protocol === "http:" ? d.toString() : ""; }
  catch (_) { return ""; }
}
// Las portadas de Manwhaweb solo se ven con el Referer correcto: pasan por el proxy de este mismo Worker
function portadaPublica(u, origen) {
  let d;
  try { d = new URL(String(u || "").trim()); } catch (_) { return ""; }
  if (d.protocol !== "https:") return "";
  if (HOST_IMG_MW.test(d.hostname)) return origen + "/?url=" + encodeURIComponent(d.toString());
  return d.toString();
}

const LOGO_PUBLICO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAMAAABg3Am1AAABCGlDQ1BJQ0MgUHJvZmlsZQAAeJxjYGA8wQAELAYMDLl5JUVB7k4KEZFRCuwPGBiBEAwSk4sLGHADoKpv1yBqL+viUYcLcKakFicD6Q9ArFIEtBxopAiQLZIOYWuA2EkQtg2IXV5SUAJkB4DYRSFBzkB2CpCtkY7ETkJiJxcUgdT3ANk2uTmlyQh3M/Ck5oUGA2kOIJZhKGYIYnBncAL5H6IkfxEDg8VXBgbmCQixpJkMDNtbGRgkbiHEVBYwMPC3MDBsO48QQ4RJQWJRIliIBYiZ0tIYGD4tZ2DgjWRgEL7AwMAVDQsIHG5TALvNnSEfCNMZchhSgSKeDHkMyQx6QJYRgwGDIYMZAKbWPz9HbOBQAAAA/1BMVEUYHzAUGigVGy8qLStWlakpM0MAAP84bIIxOEhNO01xT11ObYGzPULf3eA9hpwAVVWrRUwsNEJcLj9VVVW/wMbEPkLAv8Y7R1sAAAAuOE5CTWFASl5NVmkNGDH59vbs6OojLETIyM0ZJDxxeIeoqrPW1dkBAw9XYnSVmaQAAD+Fipaxs7o1V21kansBCyYcKUK5vMNDhJp5hJIQGCw6ZHo3S2GOkZ2XoqwCBhYAAFVKeY1Ml61uOkj///+QOUM7dowAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA2U48MAAAAQHRSTlOcaOcP/7QB/9T///////8D/3//A/////4B/P7+/vz///z+/P7+/1D+/gT////+//z+//61/v7//2oD/v7/Af/+l+fKEwAABKRJREFUeNp1Vol2mzoQVdyk2fP6VjHSCLSAoezeU8d1/v+vOpIBOz15Og4EMVd39oFFl+u7v8zZaqYB9GzF5tPmtFj0cc0ZSBSS05JCcFh5zI/PAV+j6BUEcm07IIawOMrZa3j1GcMroOyspStorb10Thgh7OsnDKToSqDSiGkSVyqsViQCOADy1dkSNsrPLXQKUUGcuhhbkrcqjzXdQHO08xHBRnkgC41BAYmd7XpLuljVZErlVb8EjXpEsElegouTuMDEFVmckwkNL4wqs6apKtQIA+LE8EULLnjjAflzbJypVFvGWZzCjpRSDXLwHCPgZ0R2cfJ9EmcpZGXbAllRFbbEDriPBi2FNniXAH9EK9QUKwGFMRmYRuk2NbPeqSBNS9BNa1z5CDK6vKLuiIEosqQH41pLvsIcB3F+Cjtw/krCLChEQaJnwc1zin1JAG2WepAcIaSZ8ip9j67IJP9IWuVJBn3SQDhADuJywAneXUXfGRFwRUGQ4GlTo52jCFCCyLPoyAHqC6k0R2unPW6W1gf3AJOonDDSU7CIoScYtxBU9yAPR34WdqV/LwPFigAhu86WWfj27f7pwL0ZJ6Eig4lCRWwuLO/4BeLw7/HwdM/RoTyZbBIxGWLnjAkrzzr5E49PxyMHCoP3lPQJgxNAM8akhUsAiR2f7jedzXPMKXRQxHE+WQ4rdscVvxSnTf0XOTnHZe9JckNJfwbMGOU9hIKfPEXeA+xN7pCKlJs47mFSCRTjGrdUNj64Qk5JgMa85MWy2qWZoRqZVAiAJjNZWhb+wPEFQJq97OM4qeKdqyBtxuARgKJgyrTKDIITIE/ZAHWxXe7ixFcgZWazvGC4A6wAylST7ajGAO2SLEtIPjGJWey9voO2M8Y4b1pFqZduS629AfSrlwnp4xFk8svjGzmeh9jjigKnOSWn3fIZsQ+xW9dFkKdlzPXb3u9jQRjB2FwSQCmxBbXFoQigzm/TOOgUm3K5Q89bxI4qbe6Tj6JDRqTpciSADe4fKQBx8kx/pvDJh0nyuMw1ZesNKSfocIn2lGQbgEN9fe2qKskq4ki9F6BMzDblq1BAGlpw4NzoogMcH+oNFOUDplTkoiFSlyRl5qib+RIlnVpb9Hysknt+eOjWt7e9KYp4X2+8BVWVb42YDU1AI/U6HAmoyYBS74u9+U+ILN77VFncAiSO+yYQBYpKthMBTSvRuvw9N45D09fktf1bDa4ngq9DI+uksiOga+0/5bKk2ITW8r4Gvr6+3sCyGRpZ9Df1Ae2z4kSgt5QXO5omvgokv62hXrwt6M3YKkMzpoLvBoDIqMP2KaQnr61rWAcAzsZm7Gen9K4SJ63QZBkFLcPwSE4KAAHzDwOFnDMCKFWpENxQl/XaM+z5x4HiEdKe6kfysnenfxY18S084BGuoi+/DUUYcpVjQ8nlW8r7dQ0+Uzbv73yUvxy7DE+ti85OqdI0X6x5OAP4TTTK/zbYQ/1QadOsTsqhyDZI6py/Hi4AP6PoSmlRr4miKNI09B5Kiz/Dq88+HX6Ej5OuDnPQ0cym2w2dTlPw/75mhs+fmzsKZH53w67CTP4g8gtl5ACM6ClVhgAAAABJRU5ErkJggg==";

// Mismo diseño que la app (index.html): mismos colores, tamaños, rejilla y tarjetas teñidas según el estado
const CSS_PUBLICO = `
:root{color-scheme:light dark;
--bg:light-dark(#f4f5f8,#0e131b);--surface:light-dark(#fff,#171d29);--field:light-dark(#eef0f4,#202837);--border:light-dark(#e1e4ea,#2a3345);--text:light-dark(#141824,#e8ebf2);--muted:light-dark(#667085,#8b95a7);--accent:light-dark(#dc2626,#f05252);
--c-viendo:light-dark(#c2410c,#fb923c);--c-visto:light-dark(#15803d,#4ade80);--c-sin:light-dark(#b91c1c,#f87171);--c-drop:light-dark(#9f1239,#f472b6);--c-por:light-dark(#7e22ce,#c084fc);
--st:var(--muted);--tinte:var(--surface)}
[data-estado="-"]{--st:var(--c-viendo);--tinte:#f97316}
[data-estado="✔"]{--st:var(--c-visto);--tinte:#22c55e}
[data-estado="✖"]{--st:var(--c-sin);--tinte:#ef4444}
[data-estado="📉"]{--st:var(--c-drop);--tinte:#9f1239}
[data-estado="@"]{--st:var(--c-por);--tinte:#9333ea}
[hidden]{display:none!important}
*{box-sizing:border-box}
body{margin:0;padding:12px;background:var(--bg);color:var(--text);font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1200px;margin:0 auto;display:flex;flex-direction:column;gap:10px}
:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
button,select,input{font:inherit;color:inherit}
button{cursor:pointer}
.cabecera{display:flex;align-items:center;gap:8px}
.logo{width:24px;height:24px;border-radius:50%;flex-shrink:0}
h1{font-size:15px;font-weight:700;margin:0;min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#contador{font-size:12px;color:var(--muted);flex-shrink:0}
.filtros{display:flex;flex-direction:column;gap:5px}
.fila{display:flex;flex-wrap:wrap;gap:5px}
.fila>*{flex:1 1 80px;min-width:0}
.fila>#q{flex:2 1 120px}
#q,.filtros select{height:28px;padding:0 8px;border:1px solid var(--border);border-radius:8px;background:var(--surface)}
#q::placeholder{color:var(--muted)}
select{appearance:none;-webkit-appearance:none;cursor:pointer;padding-right:20px;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path d='M1 1l4 4 4-4' stroke='%239ca3af' stroke-width='1.5' fill='none' stroke-linecap='round' stroke-linejoin='round'/></svg>");background-repeat:no-repeat;background-position:right 7px center}
.chips{display:flex;flex-wrap:nowrap;gap:5px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:1px}
.chips::-webkit-scrollbar{display:none}
.chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;border:1px solid var(--border);background:var(--surface);font-size:11.5px;font-weight:500}
.chip:hover{border-color:var(--muted)}
.chip .punto{width:7px;height:7px;border-radius:50%;background:var(--st)}
.chip .n{color:var(--muted);font-size:11px}
.chip.vacio{opacity:.4}
.chip[aria-pressed="true"]{background:var(--text);color:var(--bg);border-color:var(--text)}
.chip[aria-pressed="true"] .n{color:inherit;opacity:.7}
.chip[aria-pressed="true"][data-estado]{background:color-mix(in srgb,var(--st) 16%,var(--surface));color:var(--st);border-color:var(--st)}
#grid{display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:min-content;align-content:start;gap:7px;margin:0;padding:0 0 12px;list-style:none}
@media (min-width:480px){#grid{grid-template-columns:repeat(4,1fr)}}
@media (min-width:620px){#grid{grid-template-columns:repeat(5,1fr)}}
@media (min-width:860px){#grid{grid-template-columns:repeat(6,1fr)}}
.card{display:flex;flex-direction:column;min-width:0;background:color-mix(in srgb,var(--tinte) 12%,var(--surface));border:1px solid color-mix(in srgb,var(--tinte) 40%,var(--border));border-radius:12px}
.portada{position:relative;aspect-ratio:2/3;background:var(--field);overflow:hidden;border-radius:11px 11px 0 0}
.portada::after{content:"";position:absolute;inset:auto 0 0 0;height:3px;background:var(--st)}
.cover{width:100%;height:100%;object-fit:cover;display:block}
.js .cover{opacity:0;transition:opacity .25s}
.js .cover.lista{opacity:1}
.sin-portada{height:100%;display:grid;place-items:center;color:var(--muted);font-size:11px}
.nota{position:absolute;top:5px;left:5px;width:34px;height:19px;line-height:19px;text-align:center;font-size:10.5px;font-weight:700;border-radius:6px;background:rgba(15,20,29,.72);color:rgba(255,255,255,.6);z-index:10}
.info{display:flex;flex-direction:column;gap:4px;padding:6px}
.titulo{color:var(--text);text-decoration:none;font-weight:650;font-size:10.5px;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:25px;overflow-wrap:anywhere}
a.titulo:hover{text-decoration:underline}
.est,.gen{display:block;width:100%;height:23px;line-height:21px;padding:0 6px;font-size:10.5px;border:1px solid var(--border);border-radius:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.est{font-weight:600;color:var(--st);border-color:color-mix(in srgb,var(--st) 45%,var(--border));background:color-mix(in srgb,var(--st) 12%,var(--surface))}
.gen{color:var(--muted);background:var(--field)}
.aviso{text-align:center;color:var(--muted);padding:40px 12px}
.comparar{display:flex;flex-direction:column;gap:1px;padding:8px 10px;border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:10px;background:var(--surface);color:var(--text);text-decoration:none}
.comparar b{font-size:12px}.comparar span{font-size:10.5px;color:var(--muted)}
.comparar:hover{border-color:var(--accent)}
footer{color:var(--muted);font-size:11px;text-align:center;padding:0 0 14px}
`;

function htmlAviso(titulo, texto, nonce) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escHtml(titulo)}</title><style nonce="${nonce}">${CSS_PUBLICO}</style></head><body><main><header class="cabecera"><img class="logo" src="${LOGO_PUBLICO}" alt=""><h1>AnimeAV1 Tracker</h1></header><div class="aviso"><strong>${escHtml(titulo)}</strong><br>${escHtml(texto)}</div></main></body></html>`;
}

// Código que se ejecuta en el navegador de quien abre el enlace (buscar, filtrar por estado y género, ordenar).
// Se inserta con .toString(): no puede usar nada de fuera de la función.
function guionPublico() {
  var q = document.getElementById("q"), orden = document.getElementById("orden"), gen = document.getElementById("gen"), grid = document.getElementById("grid");
  var vacio = document.getElementById("vacio"), cont = document.getElementById("contador");
  var cartas = Array.prototype.slice.call(grid.children), chips = document.querySelectorAll(".chip"), estado = "";
  function norm(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  cartas.forEach(function (c) { c._b = norm(c.getAttribute("data-b")); });
  function aplicar() {
    var t = norm(q.value.trim()), g = gen ? gen.value : "", n = 0;
    cartas.forEach(function (c) {
      var ok = (!estado || c.getAttribute("data-estado") === estado) && (!t || c._b.indexOf(t) !== -1) &&
        (!g || c.getAttribute("data-g").indexOf("|" + g + "|") !== -1);
      c.hidden = !ok;
      if (ok) n++;
    });
    cont.textContent = n + (n === 1 ? " serie" : " series");
    vacio.hidden = n !== 0;
  }
  function ordenar() {
    var m = orden.value;
    cartas.slice().sort(function (a, b) {
      if (m === "score-desc" || m === "score-asc") {
        var x = +a.getAttribute("data-n"), y = +b.getAttribute("data-n");
        if (x < 0 && y >= 0) return 1; // las series sin nota van siempre al final
        if (y < 0 && x >= 0) return -1;
        if (x !== y) return m === "score-desc" ? y - x : x - y;
      }
      return a.getAttribute("data-i") - b.getAttribute("data-i");
    }).forEach(function (c) { grid.appendChild(c); });
  }
  q.addEventListener("input", aplicar);
  if (gen) gen.addEventListener("change", aplicar);
  orden.addEventListener("change", ordenar);
  Array.prototype.forEach.call(chips, function (ch) {
    ch.addEventListener("click", function () {
      estado = ch.getAttribute("data-estado") || "";
      Array.prototype.forEach.call(chips, function (o) { o.setAttribute("aria-pressed", String(o === ch)); });
      aplicar();
    });
  });
  aplicar();
}

function htmlListaPublica(nombre, seriesTodas, origen, nonce, enlaceComparar) {
  const series = seriesTodas.filter((f) => !safeJson(f.extra).isGroup); // los grupos no son series
  const cuentas = {}, todosGeneros = new Set(), coloresNota = new Map();
  const tarjetas = series.map((f, i) => {
    cuentas[f.estado || ""] = (cuentas[f.estado || ""] || 0) + 1;
    const est = ESTADOS_PUBLICOS.find((e) => e[0] === f.estado);
    const titulo = String(f.titulo || "").trim() || "(sin título)";
    const enlace = enlaceHttp(f.url);
    const portada = portadaPublica(f.portada, origen);
    const nota = f.nota === null || f.nota === undefined ? NaN : Number(f.nota);
    const hayNota = Number.isFinite(nota) && nota > 0; // en la app, 0 significa «sin valorar»
    const generos = String(f.genero || "").split(",").map((g) => g.trim().replace(/\|/g, "")).filter(Boolean);
    generos.forEach((g) => todosGeneros.add(g));
    // Misma escala que la app: rojo (0) → verde (10); fuera de escala, amarillo
    // (con la CSP no valen los style="" en línea: se generan clases en el <style> de la página)
    const claseNota = !hayNota ? "" : nota > 10 ? "cy" : "c" + Math.round(nota * 10);
    if (claseNota && !coloresNota.has(claseNota)) coloresNota.set(claseNota, nota > 10 ? "background:#facc15;color:#78350f" : `background:hsl(${(nota / 10) * 120},72%,38%);color:#fff`);
    const tituloHtml = enlace
      ? `<a class="titulo" href="${escHtml(enlace)}" target="_blank" rel="noopener noreferrer" title="${escHtml(titulo)}">${escHtml(titulo)}</a>`
      : `<span class="titulo" title="${escHtml(titulo)}">${escHtml(titulo)}</span>`;
    return `<li class="card" data-estado="${escHtml(f.estado || "")}" data-n="${hayNota ? nota : -1}" data-i="${i}" data-g="${escHtml("|" + generos.join("|") + "|")}" data-b="${escHtml(titulo + " " + generos.join(" "))}">` +
      `<div class="portada">${portada ? `<img class="cover" src="${escHtml(portada)}" alt="" loading="lazy" decoding="async">` : `<div class="sin-portada">Sin portada</div>`}` +
      `<span class="nota${claseNota ? " " + claseNota : ""}">${hayNota ? escHtml(String(nota).replace(".", ",")) : "-"}</span></div>` +
      `<div class="info">${tituloHtml}${est ? `<span class="est">${est[1]}</span>` : ""}<span class="gen" title="${escHtml(generos.join(", "))}">${escHtml(generos.join(" · ") || "Sin género")}</span></div></li>`;
  }).join("");

  const chips = [`<button class="chip" type="button" aria-pressed="true">Todos<span class="n">${series.length}</span></button>`]
    .concat(ESTADOS_PUBLICOS.map((e) =>
      `<button class="chip${cuentas[e[0]] ? "" : " vacio"}" type="button" data-estado="${escHtml(e[0])}" aria-pressed="false"><span class="punto"></span>${e[1]}<span class="n">${cuentas[e[0]] || 0}</span></button>`)).join("");

  const listaGeneros = [...todosGeneros].sort((a, b) => a.localeCompare(b, "es"));
  const selGenero = listaGeneros.length
    ? `<select id="gen" aria-label="Filtrar por género"><option value="">Todos los géneros</option>${listaGeneros.map((g) => `<option value="${escHtml(g)}">${escHtml(g)}</option>`).join("")}</select>` : "";

  const ultimo = series.reduce((m, f) => Math.max(m, Number(f.servidor) || 0), 0);
  const fecha = ultimo ? new Date(ultimo).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" }) : "";
  const n = series.length;

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">` +
    `<title>${escHtml(nombre)} · AnimeAV1 Tracker</title><style nonce="${nonce}">${CSS_PUBLICO}${[...coloresNota].map(([c, r]) => `.nota.${c}{${r}}`).join("")}</style>` +
    `<script nonce="${nonce}">document.documentElement.className="js";` +
    `document.addEventListener("load",function(e){var t=e.target;if(t&&t.tagName==="IMG"&&t.className==="cover")t.classList.add("lista")},true);` +
    `document.addEventListener("error",function(e){var t=e.target;if(t&&t.tagName==="IMG"&&t.className==="cover"){var p=t.parentNode,d=document.createElement("div");d.className="sin-portada";d.textContent="Sin portada";t.remove();p.insertBefore(d,p.firstChild)}},true);` +
    `</script></head><body><main>` +
    `<header class="cabecera"><img class="logo" src="${LOGO_PUBLICO}" alt=""><h1>${escHtml(nombre)}</h1><span id="contador">${n} ${n === 1 ? "serie" : "series"}</span></header>` +
    (enlaceComparar ? `<a class="comparar" href="${escHtml(enlaceComparar)}" target="_blank" rel="noopener noreferrer"><b>Comparar con mi lista</b><span>Abre la app y mira qué tenéis en común y en qué opináis distinto</span></a>` : "") +
    `<div class="filtros"><div class="chips">${chips}</div><div class="fila"><input id="q" type="search" placeholder="Buscar por título" aria-label="Buscar por título">${selGenero}` +
    `<select id="orden" aria-label="Ordenar"><option value="">Sin ordenar</option><option value="score-desc">Nota: mayor a menor</option><option value="score-asc">Nota: menor a mayor</option></select></div></div>` +
    `<ul id="grid">${tarjetas}</ul><div id="vacio" class="aviso" hidden>Ninguna serie coincide con los filtros.</div>` +
    `<footer>Lista compartida en solo lectura${fecha ? ` · actualizada el ${escHtml(fecha)}` : ""}</footer></main>` +
    `<script nonce="${nonce}">(${guionPublico.toString()})()</script></body></html>`;
}

// Lista de un enlace público: nombre y series (sin las borradas). null si el enlace no existe o se revocó.
async function leerListaPublica(env, token) {
  await asegurarTablaEnlaces(env);
  const lista = await env.DB.prepare(
    "SELECT l.id AS id, l.nombre AS nombre FROM enlaces_publicos e JOIN listas l ON l.id = e.lista_id WHERE e.token = ?"
  ).bind(token).first();
  if (!lista) return null;
  const { results } = await env.DB.prepare(
    "SELECT titulo, url, nota, estado, genero, portada, extra, servidor FROM series WHERE lista_id = ? AND borrada = 0 ORDER BY titulo COLLATE NOCASE"
  ).bind(lista.id).all();
  return { nombre: lista.nombre, series: results };
}

// GET /v/<código>.json — los mismos datos que la página pública, para que la app los compare con otra lista.
// Es público y de solo lectura (como la página), por eso admite cualquier origen (CORS *).
async function datosPublicos(request, env, token) {
  const cabeceras = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
  };
  const salida = (obj, status) => new Response(request.method === "HEAD" ? null : JSON.stringify(obj), { status, headers: cabeceras });
  if (!env.DB) return salida({ error: "SIN_BASE_DE_DATOS" }, 500);
  try {
    const datos = await leerListaPublica(env, token);
    if (!datos) return salida({ error: "ENLACE_NO_DISPONIBLE" }, 404);
    const ultimo = datos.series.reduce((m, f) => Math.max(m, Number(f.servidor) || 0), 0);
    return salida({
      nombre: datos.nombre,
      actualizado: ultimo || null,
      series: datos.series.map((f) => {
        const nota = f.nota === null || f.nota === undefined ? NaN : Number(f.nota);
        const portada = enlaceHttp(f.portada);
        const extra = safeJson(f.extra);
        return {
          titulo: String(f.titulo || ""),
          url: enlaceHttp(f.url),
          nota: Number.isFinite(nota) && nota > 0 ? nota : null, // 0 = sin valorar
          estado: String(f.estado || ""),
          generos: String(f.genero || ""),
          portada: portada.startsWith("https:") ? portada : "",
          grupo: String(extra.group || ""),
          esGrupo: !!extra.isGroup,
        };
      }),
    }, 200);
  } catch (e) {
    console.error("Error en la lista pública (JSON):", e && e.stack || e);
    return salida({ error: "ERROR_INTERNO" }, 500);
  }
}

// Enlace para abrir la PWA y comparar: <PWA>?comparar=<enlace público>. "" si la dirección de la PWA no es https.
const PWA_URL_POR_DEFECTO = "https://umenendez.github.io/App-Android-Animeav1/";
function urlComparar(env, enlace) {
  try {
    const base = new URL(String(env.PWA_URL || PWA_URL_POR_DEFECTO).trim());
    if (base.protocol !== "https:") return "";
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    base.searchParams.set("comparar", enlace);
    return base.href;
  } catch (_) { return ""; }
}

async function paginaPublica(request, env, token, url) {
  const nonce = b64uDeBytes(crypto.getRandomValues(new Uint8Array(12)));
  const cabeceras = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store", // si se revoca el enlace, deja de verse al instante
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "origin", // nunca se envía el código a otras webs (las portadas sí necesitan saber de qué web vienen)
    "Content-Security-Policy": `default-src 'none'; img-src https: data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  };
  const cuerpo = (html) => (request.method === "HEAD" ? null : html);
  const aviso = (titulo, texto, status) => new Response(cuerpo(htmlAviso(titulo, texto, nonce)), { status, headers: cabeceras });
  if (!env.DB) return aviso("Servicio no disponible", "Este Worker no tiene configurada la base de datos.", 500);
  try {
    const datos = await leerListaPublica(env, token);
    if (!datos) return aviso("Enlace no disponible", "Este enlace no existe o su dueño lo ha desactivado.", 404);
    return new Response(cuerpo(htmlListaPublica(datos.nombre, datos.series, url.origin, nonce, urlComparar(env, `${url.origin}/v/${token}`))), { headers: cabeceras });
  } catch (e) {
    console.error("Error en la página pública:", e && e.stack || e);
    return aviso("Error", "No se pudo cargar la lista. Inténtalo de nuevo dentro de un rato.", 500);
  }
}

// --- Notificaciones push: avisos de capítulos nuevos con la app cerrada ------------------------
// La PWA se suscribe (Opciones > Series > «Notificaciones con la app cerrada») y le pasa al Worker qué series
// tienes en «Viendo» y por qué capítulo vas (el Worker no puede leer tu Google Sheet). Una tarea programada
// (Cron Trigger) mira cada cierto tiempo la ficha de esas series en animeav1.com y, si hay un capítulo nuevo
// que aún no has visto, envía una notificación push al móvil aunque la app esté cerrada.
//   · Las tablas push_* y las claves VAPID (la «identidad» del Worker ante Google/Apple/Mozilla) se crean solas.
//   · Hay que añadir el Cron Trigger a mano: Worker → Settings → Triggers → Cron Triggers → Add → «*/30 * * * *».
//   · Se avisa una sola vez por capítulo. Lo que ya estaba publicado al activar las notificaciones no genera aviso.
//   · Cada pasada comprueba como mucho PUSH_MAX_COMPROBACIONES series (por defecto 30; el plan gratuito de
//     Cloudflare permite 50 peticiones externas por ejecución), empezando por las que hace más que no se miran.
//   · Variables opcionales: VAPID_SUBJECT (contacto, «mailto:tu@correo»),
//     PUSH_MAX_SUSCRIPCIONES (cupo global, por defecto 500), PUSH_MAX_POR_IP (por defecto 20),
//     VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK (claves VAPID en JSON JWK; si están, mandan sobre D1;
//     ver la migración manual en la cabecera del archivo).
//   · Solo se aceptan suscripciones de los servicios de Chrome/Edge (FCM, WNS), Firefox y Safari, y solo desde
//     los orígenes permitidos (la PWA y la extensión, como en /api).
//   · Secreto de dispositivo: el cliente nuevo manda «secretoDispositivo» (16-128 caracteres) en
//     suscribir/baja/prueba. Solo se guarda su SHA-256. Una suscripción con secreto solo se puede
//     actualizar, dar de baja o probar con ese secreto; una antigua sin secreto (legacy) se reclama
//     guardando el hash la primera vez que llega uno, y mientras tanto baja/prueba siguen permitidas
//     (prueba con rate limit estricto) para no romper clientes viejos.

const PUSH_HOSTS = ["fcm.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
const PUSH_MAX_SERIES = 200;
const PUSH_SLUG = /^[a-z0-9-]{1,80}$/;
const PUSH_REVISAR_CADA = 20 * 60 * 1000; // una ficha no se vuelve a mirar hasta pasados 20 minutos

let _tablasPush = false;
async function asegurarTablasPush(env) {
  if (_tablasPush) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS push_config (k TEXT PRIMARY KEY, v TEXT NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, series TEXT NOT NULL DEFAULT '[]', creado INTEGER NOT NULL, sincronizado INTEGER NOT NULL, ultimo_aviso INTEGER, fallos INTEGER NOT NULL DEFAULT 0, secreto_hash TEXT, ip_hash TEXT, actualizado INTEGER)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS push_caps (slug TEXT PRIMARY KEY, maximo INTEGER, comprobado INTEGER NOT NULL)"),
  ]);
  // Migración aditiva para bases ya existentes: columnas nuevas si faltan
  // (SQLite no tiene ADD COLUMN IF NOT EXISTS, se mira el PRAGMA antes).
  try {
    const { results } = await env.DB.prepare("PRAGMA table_info(push_subs)").all();
    const columnas = new Set(results.map((f) => f.name));
    for (const [nombre, tipo] of [["secreto_hash", "TEXT"], ["ip_hash", "TEXT"], ["actualizado", "INTEGER"]]) {
      if (!columnas.has(nombre)) {
        try { await env.DB.prepare(`ALTER TABLE push_subs ADD COLUMN ${nombre} ${tipo}`).run(); }
        catch (_) { /* otra petición simultánea ya la añadió */ }
      }
    }
  } catch (e) {
    console.error("No se pudo comprobar el esquema de push_subs:", e && e.message || e);
  }
  _tablasPush = true;
}

// SHA-256 en hex: para el secreto de dispositivo y para la IP (nunca se guarda ninguno en claro)
async function sha256Hex(texto) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(texto));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function comparacionSegura(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}
// secretoDispositivo del cliente nuevo (opcional por compatibilidad): devuelve su hash o null.
async function hashSecretoDispositivo(cuerpo) {
  const secreto = cuerpo ? cuerpo.secretoDispositivo : undefined;
  if (secreto === undefined || secreto === null || secreto === "") return null;
  if (typeof secreto !== "string" || secreto.length < 16 || secreto.length > 128) {
    throw new ErrorApi(400, "secretoDispositivo debe ser una cadena de 16 a 128 caracteres");
  }
  return sha256Hex(secreto);
}
// Hash de la IP con sal (SESSION_SECRET si está): sirve para el cupo por IP sin guardar la IP.
async function hashIp(request, env) {
  return sha256Hex(`${env.SESSION_SECRET || "animeav1-tracker"}|push-ip|${ipCliente(request)}`);
}
// Si la suscripción ya tiene secreto, exigir el correcto (403 si falta o no coincide).
function exigirSecretoPush(fila, secretoHash) {
  if (fila && fila.secreto_hash && (!secretoHash || !comparacionSegura(fila.secreto_hash, secretoHash))) {
    throw new ErrorApi(403, "Secreto de dispositivo no válido para esta suscripción");
  }
}

const unirBytes = (...partes) => {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of partes) { out.set(p, o); o += p.length; }
  return out;
};

// Claves VAPID (ECDSA P-256) y dirección del Worker (para el «sub» del token).
// Preferencia: secrets VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK (JSON JWK). Si no están,
// fallback histórico: la clave guardada en D1 (push_config), generada la primera vez.
// La clave de D1 NO se borra automáticamente: ver la migración manual en la cabecera.
function vapidDesdeEnv(env) {
  const pubCrudo = env.VAPID_PUBLIC_JWK, privCrudo = env.VAPID_PRIVATE_JWK;
  if (!pubCrudo && !privCrudo) return null;
  if (!pubCrudo || !privCrudo) throw new Error("Falta una de las variables VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK");
  let pub, priv;
  try { pub = JSON.parse(pubCrudo); priv = JSON.parse(privCrudo); }
  catch (_) { throw new Error("VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK no son JSON válido"); }
  const jwkValido = (j, conPrivada) =>
    j && j.kty === "EC" && j.crv === "P-256" &&
    typeof j.x === "string" && typeof j.y === "string" &&
    (!conPrivada || typeof j.d === "string");
  if (!jwkValido(pub, false) || !jwkValido(priv, true)) {
    throw new Error("VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK deben ser JWK EC P-256 (la privada con «d»)");
  }
  if (pub.x !== priv.x || pub.y !== priv.y) throw new Error("Las claves VAPID pública y privada no son pareja");
  const x = bytesDeB64u(pub.x), y = bytesDeB64u(pub.y);
  if (x.length !== 32 || y.length !== 32) throw new Error("Coordenadas VAPID con longitud inválida");
  // Clave pública en bruto (punto sin comprimir), como la espera el navegador y el JWT VAPID
  return { pub: b64uDeBytes(unirBytes(new Uint8Array([4]), x, y)), priv };
}
async function configPush(env) {
  const leer = async () => {
    const { results } = await env.DB.prepare("SELECT k, v FROM push_config").all();
    const m = new Map(results.map((f) => [f.k, f.v]));
    return { vapid: m.has("vapid") ? JSON.parse(m.get("vapid")) : null, origen: m.get("origen") || "" };
  };
  let c = await leer();
  const deEnv = vapidDesdeEnv(env);
  if (deEnv) c.vapid = deEnv;
  if (!c.vapid) {
    const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const pub = b64uDeBytes(await crypto.subtle.exportKey("raw", par.publicKey));
    const priv = await crypto.subtle.exportKey("jwk", par.privateKey);
    await env.DB.prepare("INSERT OR IGNORE INTO push_config (k, v) VALUES ('vapid', ?)").bind(JSON.stringify({ pub, priv })).run();
    c = await leer(); // si otra petición se adelantó, se usan sus claves
  }
  c.asunto = String(env.VAPID_SUBJECT || c.origen || "mailto:avisos@example.com");
  return c;
}

// Token VAPID (RFC 8292): JWT ES256 firmado con la clave del Worker, válido 12 h, para el servidor push del endpoint
async function firmaVapid(vapid, endpoint, asunto) {
  const cab = b64uDeJson({ typ: "JWT", alg: "ES256" });
  const cuerpo = b64uDeJson({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: asunto });
  const clave = await crypto.subtle.importKey("jwk", vapid.priv, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const firma = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, clave, enc.encode(`${cab}.${cuerpo}`));
  return `${cab}.${cuerpo}.${b64uDeBytes(firma)}`;
}

// Cifrado del mensaje (RFC 8291, «aes128gcm»): clave efímera ECDH + secreto de autenticación de la suscripción.
// `prueba` (par de claves y sal fijos) solo se usa en las pruebas automáticas.
async function cifrarPush(texto, p256dh, auth, prueba) {
  const uaPublica = bytesDeB64u(p256dh);
  const secretoAuth = bytesDeB64u(auth);
  const par = prueba?.par || await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const uaClave = await crypto.subtle.importKey("raw", uaPublica, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaClave }, par.privateKey, 256));
  const sal = prueba?.sal || crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salB, ikm, info, bits) => {
    const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salB, info }, k, bits));
  };
  const ikm = await hkdf(secretoAuth, ecdh, unirBytes(enc.encode("WebPush: info\0"), uaPublica, asPublica), 256);
  const cek = await hkdf(sal, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(sal, ikm, enc.encode("Content-Encoding: nonce\0"), 96);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, unirBytes(enc.encode(texto), new Uint8Array([2]))));
  // cabecera: sal (16) + tamaño de bloque (4096) + longitud de la clave (65) + clave pública del servidor
  return unirBytes(sal, new Uint8Array([0, 0, 0x10, 0]), new Uint8Array([asPublica.length]), asPublica, cifrado);
}

// Envía una notificación a una suscripción. Devuelve el estado HTTP del servicio push (0 si no hubo conexión).
async function enviarPush(cfg, sub, objeto) {
  try {
    const jwt = await firmaVapid(cfg.vapid, sub.endpoint, cfg.asunto);
    const r = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        "Authorization": `vapid t=${jwt}, k=${cfg.vapid.pub}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": "86400",
        "Urgency": "normal",
      },
      body: await cifrarPush(JSON.stringify(objeto), sub.p256dh, sub.auth),
      signal: AbortSignal.timeout(10000),
    });
    try { await r.arrayBuffer(); } catch (_) {}
    return r.status;
  } catch (e) {
    console.error("No se pudo enviar el push:", e && e.message || e);
    return 0;
  }
}

// ---- Rutas /push/... (las usa la PWA; solo con origen permitido) ----
async function manejarPush(request, env, url) {
  if (origenBloqueado(request, env)) {
    return new Response("Origen no permitido", { status: 403, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsApi(request, env) });
  const espera = rateLimitIp(request, "push", 60);
  if (espera) return respuesta429(espera, corsApi(request, env), true);
  if (!env.DB) return resp(request, env, { error: "Falta el binding D1 llamado DB en el Worker." }, 500);
  try {
    await asegurarTablasPush(env);
    const ruta = url.pathname.replace(/^\/push\/?/, "").replace(/\/$/, "");
    const metodo = request.method;
    if (ruta === "clave" && metodo === "GET") return resp(request, env, { clave: (await configPush(env)).vapid.pub });
    if (ruta === "suscribir" && metodo === "POST") return await pushSuscribir(request, env, url);
    if (ruta === "baja" && metodo === "POST") return await pushBaja(request, env);
    if (ruta === "prueba" && metodo === "POST") return await pushPrueba(request, env);
    return resp(request, env, { error: "Ruta no encontrada" }, 404);
  } catch (e) {
    if (e instanceof ErrorApi) return resp(request, env, { error: e.message }, e.status, e.headers);
    console.error("Error en /push:", e && e.stack || e);
    return resp(request, env, { error: "Error interno" }, 500);
  }
}

function validarSuscripcion(s) {
  const endpoint = String(s?.endpoint || "");
  let u;
  try { u = new URL(endpoint); } catch (_) { throw new ErrorApi(400, "Suscripción no válida"); }
  if (u.protocol !== "https:" || endpoint.length > 700 || !PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h))) {
    throw new ErrorApi(400, "Servicio de notificaciones no admitido");
  }
  const p256dh = String(s?.keys?.p256dh || ""), auth = String(s?.keys?.auth || "");
  let pk, au;
  try { pk = bytesDeB64u(p256dh); au = bytesDeB64u(auth); } catch (_) { throw new ErrorApi(400, "Claves de la suscripción no válidas"); }
  if (pk.length !== 65 || pk[0] !== 4 || au.length !== 16) throw new ErrorApi(400, "Claves de la suscripción no válidas");
  return { endpoint, p256dh, auth };
}
const leerSeriesPush = (texto) => {
  try { const j = JSON.parse(texto); return Array.isArray(j) ? j.filter((x) => x && PUSH_SLUG.test(x.s)) : []; } catch (_) { return []; }
};

// POST /push/suscribir { subscription, series: [{ slug, titulo, visto }] }: alta o actualización (idempotente).
// La lista de series sustituye a la anterior; lo ya avisado de cada serie se conserva.
async function pushSuscribir(request, env, url) {
  const cuerpo = await leerJson(request);
  const sub = validarSuscripcion(cuerpo.subscription);
  if (!Array.isArray(cuerpo.series)) throw new ErrorApi(400, "Falta la lista de series");
  const vistas = new Set(), series = [];
  for (const s of cuerpo.series) {
    const slug = String(s?.slug || "").toLowerCase();
    if (!PUSH_SLUG.test(slug) || vistas.has(slug)) continue;
    vistas.add(slug);
    series.push({ slug, titulo: texto(s.titulo, 80) || slug, visto: Math.min(99999, Math.max(0, parseInt(s.visto, 10) || 0)) });
    if (series.length >= PUSH_MAX_SERIES) break;
  }
  const ahora = Date.now();
  const secretoHash = await hashSecretoDispositivo(cuerpo);
  const ipHash = await hashIp(request, env);
  // CAS con reintento: si el cron actualizó «series» (último avisado) entre
  // la lectura y la escritura, se relee y se recalcula en vez de pisarlo
  // (pisarlo duplicaría avisos).
  let previa = null, lista = [];
  for (let intento = 0; intento < 4; intento++) {
    previa = await env.DB.prepare("SELECT series, secreto_hash FROM push_subs WHERE endpoint = ?").bind(sub.endpoint).first();
    // Si ya tiene secreto, solo su dueño puede actualizarla. Si es legacy (sin
    // secreto) y viene uno, se reclama guardando el hash en la escritura.
    exigirSecretoPush(previa, secretoHash);
    if (!previa && intento === 0) {
      const topeGlobal = Number(env.PUSH_MAX_SUSCRIPCIONES) > 0 ? Number(env.PUSH_MAX_SUSCRIPCIONES) : 500;
      const topeIp = Number(env.PUSH_MAX_POR_IP) > 0 ? Number(env.PUSH_MAX_POR_IP) : 20;
      const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first();
      if (n >= topeGlobal) throw new ErrorApi(429, "Hay demasiados dispositivos con notificaciones en este Worker");
      const { n: nIp } = await env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs WHERE ip_hash = ?").bind(ipHash).first();
      if (nIp >= topeIp) throw new ErrorApi(429, "Hay demasiados dispositivos con notificaciones desde esta red");
    }
    const antes = new Map(previa ? leerSeriesPush(previa.series).map((x) => [x.s, x]) : []);
    // Las series nuevas parten del último capítulo que ya conocemos (si lo conocemos): no se avisa de lo ya publicado
    let caps = new Map();
    if (series.some((s) => !antes.has(s.slug))) {
      const { results } = await env.DB.prepare("SELECT slug, maximo FROM push_caps").all();
      caps = new Map(results.map((f) => [f.slug, f.maximo]));
    }
    lista = series.map((s) => ({ s: s.slug, t: s.titulo, v: s.visto, a: antes.has(s.slug) ? antes.get(s.slug).a ?? null : caps.get(s.slug) ?? null }));
    let r;
    if (previa) {
      r = await env.DB.prepare(
        "UPDATE push_subs SET p256dh = ?, auth = ?, series = ?, sincronizado = ?, fallos = 0, " +
        "secreto_hash = COALESCE(secreto_hash, ?), ip_hash = ?, actualizado = ? WHERE endpoint = ? AND series = ?"
      ).bind(sub.p256dh, sub.auth, JSON.stringify(lista), ahora, secretoHash, ipHash, ahora, sub.endpoint, previa.series).run();
    } else {
      r = await env.DB.prepare(
        "INSERT OR IGNORE INTO push_subs (endpoint, p256dh, auth, series, creado, sincronizado, fallos, secreto_hash, ip_hash, actualizado) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)"
      ).bind(sub.endpoint, sub.p256dh, sub.auth, JSON.stringify(lista), ahora, ahora, secretoHash, ipHash, ahora).run();
    }
    if (Number(r && r.meta && r.meta.changes) > 0) break;
    if (intento === 3) throw new ErrorApi(409, "La suscripción cambió a la vez: inténtalo de nuevo");
  }
  await env.DB.prepare("INSERT OR IGNORE INTO push_config (k, v) VALUES ('origen', ?)").bind(url.origin).run();
  return resp(request, env, { ok: true, series: lista.length, protegido: !!(secretoHash || (previa && previa.secreto_hash)) });
}

async function pushBaja(request, env) {
  const cuerpo = await leerJson(request);
  const endpoint = String(cuerpo.endpoint || "");
  if (!endpoint || endpoint.length > 700) throw new ErrorApi(400, "Falta el endpoint");
  const secretoHash = await hashSecretoDispositivo(cuerpo);
  const fila = await env.DB.prepare("SELECT secreto_hash FROM push_subs WHERE endpoint = ?").bind(endpoint).first();
  exigirSecretoPush(fila, secretoHash); // legacy sin secreto: se permite (cliente viejo)
  await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(endpoint).run();
  return resp(request, env, { ok: true });
}

// POST /push/prueba { endpoint }: manda una notificación de prueba a esa suscripción (para comprobar que todo funciona)
async function pushPrueba(request, env) {
  const cuerpo = await leerJson(request);
  const endpoint = String(cuerpo.endpoint || "");
  const secretoHash = await hashSecretoDispositivo(cuerpo);
  const sub = endpoint ? await env.DB.prepare("SELECT endpoint, p256dh, auth, secreto_hash FROM push_subs WHERE endpoint = ?").bind(endpoint).first() : null;
  if (!sub) throw new ErrorApi(404, "Este dispositivo no está registrado: vuelve a activar las notificaciones");
  exigirSecretoPush(sub, secretoHash);
  if (sub.secreto_hash) {
    const espera = rateLimitIp(request, "push-prueba", 20);
    if (espera) throw new ErrorApi(429, "Demasiadas notificaciones de prueba: espera un momento", { "Retry-After": String(espera) });
  } else {
    // Legacy sin secreto: cualquiera que conozca el endpoint podría pedir una
    // prueba, así que el límite es estricto por IP y por endpoint.
    const esperaIp = rateLimitIp(request, "push-prueba-legacy", 5);
    const esperaEndpoint = comprobarRateLimit(`push-prueba-legacy-endpoint:${await sha256Hex(endpoint)}`, 20);
    const espera = Math.max(esperaIp, esperaEndpoint);
    if (espera) throw new ErrorApi(429, "Demasiadas notificaciones de prueba: espera un momento", { "Retry-After": String(espera) });
  }
  const estado = await enviarPush(await configPush(env), sub, {
    titulo: "Notificaciones activadas",
    cuerpo: "Así te avisaré cuando salga un capítulo nuevo de una serie en «Viendo».",
    tag: "prueba", url: "./",
  });
  if (estado === 404 || estado === 410) {
    await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(endpoint).run();
    throw new ErrorApi(410, "El navegador ya no acepta notificaciones de este dispositivo: vuelve a activarlas");
  }
  if (estado < 200 || estado >= 300) throw new ErrorApi(502, estado ? `El servicio de notificaciones respondió ${estado}` : "No se pudo conectar con el servicio de notificaciones");
  return resp(request, env, { ok: true });
}

// ---- Tarea programada: busca capítulos nuevos y avisa ----
// Último capítulo publicado de una serie: el mayor /media/<serie>/<n> que aparece en su ficha (como hace la app).
async function capituloMaximoPublicado(slug) {
  try {
    const r = await fetch(`https://animeav1.com/media/${slug}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        "Referer": "https://animeav1.com/",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) { try { await r.body?.cancel(); } catch (_) {} return null; }
    const html = await leerTextoLimitado(r, PROXY_MAX_TEXTO, setTimeout(() => {}, 0));
    let max = 0;
    for (const m of html.matchAll(new RegExp(`/media/${slug}/(\\d+)(?!\\d)`, "gi"))) max = Math.max(max, parseInt(m[1], 10));
    return max > 0 ? max : null;
  } catch (_) { return null; }
}

function textoAviso(items, pendientes) {
  const corto = (t) => (t.length > 60 ? t.slice(0, 57) + "…" : t);
  if (items.length === 1) {
    const i = items[0];
    return {
      titulo: corto(i.x.t),
      cuerpo: i.desde >= i.hasta ? `Ya está disponible el capítulo ${i.hasta}` : `Ya están disponibles los capítulos ${i.desde} a ${i.hasta}`,
      tag: "capitulos-nuevos", url: "./", pendientes,
    };
  }
  const lista = items.slice(0, 4).map((i) => `${corto(i.x.t)} (cap. ${i.hasta})`).join(", ") + (items.length > 4 ? ` y ${items.length - 4} más` : "");
  return { titulo: `${items.length} series con capítulos nuevos`, cuerpo: lista, tag: "capitulos-nuevos", url: "./", pendientes };
}

async function revisarCapitulosNuevos(env) {
  if (!env.DB) return { error: "SIN_DB" };
  await asegurarTablasPush(env);
  const ahora = Date.now();
  const maxComprobar = Number(env.PUSH_MAX_COMPROBACIONES) > 0 ? Number(env.PUSH_MAX_COMPROBACIONES) : 30;
  await env.DB.prepare("DELETE FROM push_subs WHERE sincronizado < ?").bind(ahora - 90 * 86400000).run(); // dispositivos que ya no abren la app
  const { results: filas } = await env.DB.prepare("SELECT endpoint, p256dh, auth, series, fallos, sincronizado FROM push_subs").all();
  const subs = filas.map((f) => ({ ...f, lista: leerSeriesPush(f.series) })).filter((s) => s.lista.length);
  if (!subs.length) return { suscripciones: 0, revisadas: 0, avisos: 0 };

  // 1) Qué fichas toca mirar: las de todas las series seguidas, empezando por las más antiguas
  const { results: capsFilas } = await env.DB.prepare("SELECT slug, maximo, comprobado FROM push_caps").all();
  const caps = new Map(capsFilas.map((f) => [f.slug, { maximo: f.maximo, comprobado: f.comprobado }]));
  const slugs = new Set();
  subs.forEach((s) => s.lista.forEach((x) => slugs.add(x.s)));
  const tocan = [...slugs]
    .filter((sl) => !caps.has(sl) || ahora - caps.get(sl).comprobado >= PUSH_REVISAR_CADA)
    .sort((a, b) => (caps.get(a)?.comprobado ?? 0) - (caps.get(b)?.comprobado ?? 0))
    .slice(0, maxComprobar);
  const guardar = [];
  for (let i = 0; i < tocan.length; i += 5) {
    const tanda = tocan.slice(i, i + 5);
    const maximos = await Promise.all(tanda.map(capituloMaximoPublicado));
    tanda.forEach((sl, k) => {
      const maximo = maximos[k] ?? caps.get(sl)?.maximo ?? null; // si la ficha no responde, se conserva lo último conocido
      caps.set(sl, { maximo, comprobado: ahora });
      guardar.push(env.DB.prepare(
        "INSERT INTO push_caps (slug, maximo, comprobado) VALUES (?, ?, ?) ON CONFLICT(slug) DO UPDATE SET maximo = excluded.maximo, comprobado = excluded.comprobado"
      ).bind(sl, maximo, ahora));
    });
  }
  if (guardar.length) await env.DB.batch(guardar);

  // 2) Avisos: capítulo publicado > último visto y > último avisado
  const cfg = await configPush(env);
  const cambios = [];
  let avisos = 0;
  for (const s of subs) {
    const items = [];
    let pendientes = 0, cambio = false;
    for (const x of s.lista) {
      const m = caps.get(x.s)?.maximo;
      if (!Number.isFinite(m)) continue;
      if (m > x.v) pendientes++;
      if (x.a === null || x.a === undefined) { x.a = m; cambio = true; continue; } // primera lectura: es la base, no se avisa
      if (m > x.a) {
        if (m > x.v) items.push({ x, desde: Math.max(x.a, x.v) + 1, hasta: m });
        else { x.a = m; cambio = true; } // ya lo habías visto
      }
    }
    let ultimoAviso = null, fallos = s.fallos || 0, borrar = false;
    if (items.length) {
      const estado = await enviarPush(cfg, s, textoAviso(items, pendientes));
      if (estado >= 200 && estado < 300) {
        items.forEach((i) => { i.x.a = i.hasta; });
        ultimoAviso = ahora; fallos = 0; cambio = true; avisos++;
      } else if (estado === 404 || estado === 410) {
        borrar = true; // el navegador ya no acepta notificaciones de este dispositivo
      } else {
        fallos++; cambio = true; // se reintenta en la próxima pasada
        if (fallos >= 10) borrar = true;
      }
    }
    // CAS: solo si la fila sigue como se leyó; si el dispositivo se
    // resuscribió entre medias, no se pisa su lista nueva (la próxima
    // pasada del cron la revisará).
    if (borrar) cambios.push(env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND series = ? AND sincronizado = ?").bind(s.endpoint, s.series, s.sincronizado));
    else if (cambio) {
      cambios.push(env.DB.prepare("UPDATE push_subs SET series = ?, fallos = ?, ultimo_aviso = COALESCE(?, ultimo_aviso), actualizado = ? WHERE endpoint = ? AND series = ? AND sincronizado = ?")
        .bind(JSON.stringify(s.lista), fallos, ultimoAviso, ahora, s.endpoint, s.series, s.sincronizado));
    }
  }
  if (cambios.length) await env.DB.batch(cambios);
  const resumen = { suscripciones: subs.length, revisadas: tocan.length, avisos };
  console.log("Revisión de capítulos nuevos:", JSON.stringify(resumen));
  return resumen;
}
