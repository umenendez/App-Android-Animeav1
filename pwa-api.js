/* AnimeAV1 Tracker - capa web para la PWA.
 * Sustituye chrome.storage/chrome.identity por localStorage + Google Identity Services.
 */
(function () {
  const CFG = window.PWA_CONFIG || {};
  const COVER_CACHE = "anime-covers-v3";
  const ESTADO_VIENDO = "-";

  // En Android, si el navegador nota que casi no usas la PWA, puede borrar
  // sus datos (localStorage incluido) para liberar espacio — eso es lo que
  // hacía que, pasado un tiempo, se perdiera el enlace del Sheet guardado y
  // volviera a pedirlo. Pedir almacenamiento "persistente" evita ese borrado
  // automático. Es un permiso silencioso (no muestra ningún diálogo en la
  // mayoría de los casos) y si el navegador lo deniega no pasa nada más.
  try {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persisted().then((yaConcedido) => {
        if (!yaConcedido) navigator.storage.persist().catch(() => {});
      }).catch(() => {});
    }
  } catch (e) {}

  let accessToken = null;
  let tokenExpiresAt = 0;
  // Dirección del Worker: sale de config.js (workerUrl). El valor de respaldo es
  // el que se usaba antes de unificar la configuración, para que una instalación
  // con un config.js antiguo (sin workerUrl) siga funcionando igual.
  const WORKER_URL = String(CFG.workerUrl || "").trim().replace(/\/+$/, "") || "https://red-violet-9fed.unaxmenendez.workers.dev";
  // Fórmula =IMAGE("…",1) de Sheets con las comillas escapadas (duplicadas), siempre igual.
  const formulaImagen = (url) => `=IMAGE("${String(url).replace(/"/g, '""')}",1)`;
  // Aviso visible cuando un guardado local falla (cuota llena, etc.): consola + evento
  // que popup.js muestra como toast. Nunca se traga el error en silencio.
  const avisosGuardado = new Set();
  function avisarErrorGuardado(clave, e) {
    console.error("[AnimeAV1 Tracker] No se pudo guardar en este dispositivo (" + clave + "):", e);
    if (avisosGuardado.has(clave)) return; // una vez por clave y sesión: sin spam de avisos
    avisosGuardado.add(clave);
    try { window.dispatchEvent(new CustomEvent("animeav1:error-guardado", { detail: { clave } })); } catch (_) {}
  }
  // Guarda en localStorage avisando si falla; por defecto propaga SIN_ESPACIO_LOCAL
  // para que el llamador (que ya maneja errores) no dé el cambio por guardado.
  // --- Varias pestañas y serialización global (v1.1) -------------------------
  // Toda operación que cambia la configuración activa o toca una lista pasa
  // por UNA cola exclusiva en esta pestaña y, si el navegador lo permite,
  // por un Web Lock entre pestañas del mismo origen. Así conLista ya no
  // puede cruzarse con otra escritura ni con la misma operación en otra
  // pestaña. Las lecturas puras de red (capítulos, estado push…) quedan
  // fuera para no bloquear la interfaz.
  const idPestana = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let canalDatos = null;
  try { if (typeof BroadcastChannel !== "undefined") canalDatos = new BroadcastChannel("animeav1-tracker-datos-v1"); } catch (e) {}
  const esClaveRelevante = (clave) => /^(config|listas|listaActivaId|fuentes|seriesVinculadas)$/.test(String(clave || ""))
    || /^(datosLista|vinculoBase2):/.test(String(clave || ""));
  function avisarCambioLocal(clave) {
    if (!esClaveRelevante(clave)) return;
    try { canalDatos?.postMessage({ tipo: "datos", clave: String(clave), origen: idPestana, ts: Date.now() }); } catch (e) {}
  }
  function avisarCambioExterno(clave) {
    if (!esClaveRelevante(clave)) return;
    try { resetConfig(); } catch (e) {}
    try { window.dispatchEvent(new CustomEvent("anime:datos-externos", { detail: { clave: String(clave || "") } })); } catch (e) {}
  }
  try {
    if (canalDatos) canalDatos.onmessage = (e) => {
      if (e?.data?.tipo === "datos" && e.data.origen !== idPestana) avisarCambioExterno(e.data.clave);
    };
    window.addEventListener("storage", (e) => { if (e.key) avisarCambioExterno(e.key); });
  } catch (e) {}
  let colaGlobal = Promise.resolve();
  async function conBloqueoDatos(fn) {
    if (!navigator.locks?.request) return fn();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30000);
    try {
      return await navigator.locks.request("animeav1-tracker-datos-v1", { signal: ctl.signal }, async () => {
        clearTimeout(timer);
        return fn();
      });
    } catch (e) {
      clearTimeout(timer);
      if (e?.name === "AbortError") throw new Error("OCUPADO_OTRA_PESTANA");
      throw e;
    }
  }
  function enColaGlobal(fn) {
    const p = colaGlobal.catch(() => {}).then(() => conBloqueoDatos(fn));
    colaGlobal = p;
    return p;
  }
  const MENSAJES_FUERA_DE_COLA = new Set([
    "GET_CAPITULOS", "CAP_EXISTE", "NUBE_ESPERAR_SYNC", "PUSH_ESTADO",
    "PUSH_SINCRONIZAR", "PUSH_PRUEBA", "GET_CLIENT_ID", "NUBE_ESTADO",
    "NUBE_LISTAR", "NUBE_MIEMBROS", "NUBE_ENLACE", "GET_FUENTES",
    "GET_RECUPERACION", "EXPORTAR_RESPALDO",
  ]);

  function guardarLocal(clave, valor, propagar = true) {
    try { localStorage.setItem(clave, valor); avisarCambioLocal(clave); return true; }
    catch (e) { avisarErrorGuardado(clave, e); if (propagar) throw new Error("SIN_ESPACIO_LOCAL"); return false; }
  }
  function borrarLocal(clave) {
    try { localStorage.removeItem(clave); avisarCambioLocal(clave); return true; } catch (e) { return false; }
  }

  // --- Validación y recuperación de datos guardados (v1.1) -------------------
  // Compatibilidad total: los formatos antiguos se aceptan y solo se reparan
  // en memoria los huecos inequívocos (p. ej. falta «siguiente»). Si algo no
  // se puede interpretar sin adivinar, se entra en modo recuperación: se
  // conserva una copia cruda y ninguna escritura sobrescribe el original
  // hasta que el usuario restaure un respaldo válido o exporte el crudo.
  const esObjetoPlano = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  function guardarRespaldoCorrupto(claveRespaldo, crudo, esValido) {
    if (!crudo) return;
    try {
      const previo = localStorage.getItem(claveRespaldo);
      if (previo && previo !== crudo && esValido && esValido(previo)) return; // un respaldo bueno no se pisa
      if (previo !== crudo) localStorage.setItem(claveRespaldo, crudo);
    } catch (e) {}
  }
  function validarListasArray(arr) {
    if (!Array.isArray(arr)) return { ok: false, error: "listas no es una lista" };
    const porId = new Map(); const limpias = [];
    for (const l of arr) {
      if (!esObjetoPlano(l) || !String(l.id || "").trim() || typeof l.name !== "string") return { ok: false, error: "entrada de lista sin id/nombre" };
      const previa = porId.get(l.id);
      if (previa) {
        if (JSON.stringify(previa) === JSON.stringify(l)) continue; // duplicado idéntico: se limpia sin perder nada
        return { ok: false, error: "dos listas distintas con el mismo id" };
      }
      porId.set(l.id, l); limpias.push(l);
    }
    return { ok: true, listas: limpias };
  }
  // v1.8: se abandona la sincronización Hoja↔Nube. Una lista vinculada ya
  // eran DOS listas (hoja y nube) enlazadas: la migración solo quita el
  // enlace. Ambas conservan sus datos tal cual, ninguna copia se borra ni
  // se fusiona, y cada una vive desde ahora en su único origen. Se deja un
  // aviso para explicarlo una vez en la interfaz.
  function migrarVinculos180(listas) {
    const vinculadas = listas.filter((l) => l && l.vinculo);
    if (!vinculadas.length) return listas;
    const nombres = vinculadas.map((l) => l.name || "Mi lista");
    for (const l of listas) delete l.vinculo;
    try {
      // La base vinculoBase2 se conserva: sin vínculo no sincroniza nada
      // y permite volver atrás con una versión antigua si hiciera falta.
      localStorage.setItem("avisoListasIndependientes180", JSON.stringify(nombres));
      localStorage.setItem("listas", JSON.stringify(listas));
      avisarCambioLocal("listas");
    } catch (e) { /* si no cabe, se reintenta en la próxima lectura; en memoria ya van sueltas */ }
    return listas;
  }
  function estadoListasGuardadas() {
    const crudo = localStorage.getItem("listas");
    if (!crudo) return { listas: [], corrupto: false, crudo: null };
    try {
      const v = validarListasArray(JSON.parse(crudo));
      if (!v.ok) throw new Error(v.error);
      return { listas: migrarVinculos180(v.listas), corrupto: false, crudo };
    } catch (e) {
      guardarRespaldoCorrupto("listasCorruptas", crudo, (x) => { try { return validarListasArray(JSON.parse(x)).ok; } catch (_) { return false; } });
      return { listas: [], corrupto: true, crudo, error: String(e?.message || e) };
    }
  }
  function leerConfigGuardada() {
    const crudo = localStorage.getItem("config");
    if (!crudo) return { config: null, corrupto: false, crudo: null };
    try {
      const c = JSON.parse(crudo);
      if (c !== null && !esObjetoPlano(c)) throw new Error("config no es un objeto");
      if (c && !c.spreadsheetId && !((c.tipo === "local" || c.tipo === "nube") && c.listaId)) throw new Error("config sin hoja ni lista");
      return { config: c, corrupto: false, crudo };
    } catch (e) {
      guardarRespaldoCorrupto("configCorrupta", crudo, null);
      return { config: null, corrupto: true, crudo, error: String(e?.message || e) };
    }
  }
  function guardarConfigLocal(config, { recuperacion = false } = {}) {
    const actual = leerConfigGuardada();
    if (actual.corrupto && !recuperacion) {
      // Conectar una hoja es una acción explícita del usuario y el crudo ya
      // quedó respaldado en configCorrupta: no se pierden series por esto.
    }
    guardarLocal("config", JSON.stringify(config));
  }
  const LIMITES_NUBE = { title: 300, url: 2000, genre: 300, status: 40, cover: 2000, lastEpisodeUrl: 2000, group: 300 };
  function urlHttpSeguraApi(u, permitirGrupo = false) {
    const s = String(u ?? "").trim();
    if (!s) return "";
    if (permitirGrupo && /^group:[A-Za-z0-9_-]+$/.test(s)) return s;
    try { const x = new URL(s); return x.protocol === "http:" || x.protocol === "https:" ? x.href : null; } catch (e) { return null; }
  }
  function extraerAnilistId(s) {
    const directo = s?.anilistId ?? s?.idAniList ?? s?.anilist_id ?? (s?.fuente === "anilist" ? s?.id : undefined);
    const n = Number(directo);
    if (Number.isInteger(n) && n > 0) return n;
    for (const u of [s?.url, s?.siteUrl]) {
      const m = String(u || "").match(/anilist\.co\/(?:anime|manga)\/(\d+)(?:[/?#]|$)/i);
      if (m) return Number(m[1]);
    }
    return null;
  }
  function normalizarUrlComparable(u) {
    const s = String(u || "").trim();
    if (!s || s.startsWith("group:")) return "";
    try {
      const x = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
      if (!/^https?:$/.test(x.protocol)) return "";
      return "https://" + x.host.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "");
    } catch (e) { return ""; }
  }
  const normalizarTituloComparable = (t) => normalizarTitulo(String(t || ""));
  // Duplicado por AniList ID, URL normalizada o título normalizado exacto.
  // Los grupos se comparan solo con grupos (por título); las series, con series.
  function buscarDuplicadoEnItems(items, serie) {
    const lista = Array.isArray(items) ? items : [];
    const esGrupo = !!serie?.isGroup;
    const titulo = normalizarTituloComparable(serie?.title);
    if (esGrupo) return lista.find((a) => a?.isGroup && normalizarTituloComparable(a.title) === titulo && titulo) || null;
    const anilistId = extraerAnilistId(serie);
    if (anilistId) {
      const porId = lista.find((a) => a && !a.isGroup && extraerAnilistId(a) === anilistId);
      if (porId) return porId;
    }
    const url = normalizarUrlComparable(serie?.url || serie?.siteUrl);
    if (url) {
      const porUrl = lista.find((a) => a && !a.isGroup && normalizarUrlComparable(a.url) === url);
      if (porUrl) return porUrl;
    }
    if (titulo) return lista.find((a) => a && !a.isGroup && normalizarTituloComparable(a.title) === titulo) || null;
    return null;
  }
  // Campos que la nube (D1) no puede representar tal cual: se rechazan ANTES
  // de guardar en local, en vez de truncarlos en silencio al sincronizar.
  function campoNoRepresentableNube(it) {
    for (const [campo, max] of Object.entries(LIMITES_NUBE)) {
      const v = String(it?.[campo] ?? "");
      if (v.length > max) return campo;
    }
    for (const campo of ["url", "cover", "lastEpisodeUrl"]) {
      if (String(it?.[campo] ?? "").trim() && urlHttpSeguraApi(it[campo], campo === "url" && !!it?.isGroup) === null) return campo;
    }
    const nota = it?.score === "" || it?.score === null || it?.score === undefined ? null : Number(String(it.score).replace(",", "."));
    if (nota !== null && (!Number.isFinite(nota) || nota < 0 || nota > 10)) return "score";
    return null;
  }
  function validarSerieEntrada(s, { nube = false } = {}) {
    const title = String(s?.title ?? "").trim();
    if (!title) throw new Error("FALTA_TITULO");
    if (title.length > 5000) throw new Error("CAMPO_NO_REPRESENTABLE:title");
    for (const campo of ["url", "cover", "lastEpisodeUrl"]) {
      const v = String(s?.[campo] ?? "").trim();
      if (v && urlHttpSeguraApi(v, campo === "url" && !!s?.isGroup) === null) throw new Error("URL_INVALIDA:" + campo);
      if (v.length > 5000) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
    }
    if (nube) {
      const campo = campoNoRepresentableNube({ ...s, title });
      if (campo) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
    }
  }

  // --- Alta tolerante desde Descubrir (v1.9, bloque C) -----------------------
  // Campos aceptados en la serie de ADD_SERIE_COMPLETA / ADD_SERIE_LOCAL:
  //   estado: `estado` | `state` | `estadoSerie` (mandan sobre `status`) o el
  //     propio `status`; valor: símbolo (- ✔ ✖ 📉 @) o etiqueta («Viendo»,
  //     «Visto», «Sin ver», «Dropeado», «Por ver», equivalentes EN/AniList).
  //   último capítulo: `lastEpisodeUrl` | `ultimoCapituloUrl` (URL) o
  //     `ultimoCapitulo` | `capitulo` | `chapter` | `episode` | `episodio` |
  //     `progreso` | `progress` (URL o número). Un número con URL AnimeAV1
  //     /media/<slug> se convierte en /media/<slug>/<n>; si no se puede
  //     construir el enlace, el número se conserva como `capitulo` en
  //     local/nube y en Sheets se avisa (CAPITULO_NO_GUARDADO_EN_SHEETS).
  // Sin estos campos (o con valores no reconocibles) se conserva el
  // comportamiento anterior: manda `status`/`lastEpisodeUrl` tal cual.
  const ESTADOS_POR_ETIQUETA = {
    "-": "-", "✔": "✔", "✖": "✖", "📉": "📉", "@": "@",
    viendo: "-", watching: "-", current: "-", repeating: "-", "en curso": "-",
    visto: "✔", vista: "✔", completado: "✔", completada: "✔", completed: "✔", terminado: "✔", terminada: "✔",
    "sin ver": "✖", "no visto": "✖", "no vista": "✖", unwatched: "✖",
    dropeado: "📉", dropeada: "📉", abandonado: "📉", abandonada: "📉", dropped: "📉",
    "por ver": "@", pendiente: "@", planificado: "@", planning: "@", "plan to watch": "@",
  };
  function normalizarEstadoSerie(v) {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (ESTADOS_POR_ETIQUETA[s]) return ESTADOS_POR_ETIQUETA[s];
    return ESTADOS_POR_ETIQUETA[normalizarTitulo(s).replace(/\s+/g, " ").trim()] || null;
  }
  function capituloEntradaSerie(s, url) {
    for (const campo of ["lastEpisodeUrl", "ultimoCapituloUrl", "ultimoCapitulo", "capitulo", "chapter", "episode", "episodio", "progreso", "progress"]) {
      const v = s?.[campo];
      if (v === undefined || v === null || (typeof v === "string" && !v.trim())) continue;
      if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) return { lastEpisodeUrl: v.trim() };
      const texto = typeof v === "number" ? String(v) : String(v).trim();
      const m = texto.match(/^(?:cap(?:[ií]tulo)?\.?\s*)?(\d+(?:[.,]\d+)?)$/i);
      if (!m) continue;
      const n = parseFloat(m[1].replace(",", "."));
      if (!Number.isFinite(n) || n <= 0) continue;
      const ficha = String(url || "").trim().match(/^(https?:\/\/(?:www\.)?animeav1\.com\/media\/[^/?#]+)\/?$/i);
      if (ficha && Number.isInteger(n)) return { lastEpisodeUrl: `${ficha[1]}/${n}` };
      return { capitulo: n };
    }
    return null;
  }
  function aplicarEstadoCapituloEntrada(s) {
    if (!esObjetoPlano(s)) return s;
    const serie = { ...s };
    const estado = normalizarEstadoSerie(serie.estado) || normalizarEstadoSerie(serie.state)
      || normalizarEstadoSerie(serie.estadoSerie) || normalizarEstadoSerie(serie.status);
    if (estado) serie.status = estado;
    const cap = capituloEntradaSerie(serie, serie.url ?? serie.siteUrl);
    if (cap?.lastEpisodeUrl) { serie.lastEpisodeUrl = cap.lastEpisodeUrl; delete serie.capitulo; }
    else if (cap?.capitulo && !String(serie.lastEpisodeUrl || "").trim()) serie.capitulo = cap.capitulo;
    return serie;
  }

  // Posición original para deshacer (eliminar/mover): `serie.posicion` =
  // { indice, fila, despuesDe: {title,url}, antesDe: {title,url} }. Los
  // vecinos mandan sobre el índice (la lista pudo cambiar entre medias) y
  // `fila` solo se reutiliza si está libre; si no, se añade al final como
  // siempre. Sin posición, el alta es la de siempre (al final).
  function posicionEntradaSerie(s) {
    const p = s?.posicion;
    if (!esObjetoPlano(p)) return null;
    const vecino = (v) => (esObjetoPlano(v) && (String(v.title || "").trim() || String(v.url || "").trim())
      ? { title: String(v.title || ""), url: String(v.url || "") } : null);
    const pos = {
      indice: Number.isInteger(p.indice) && p.indice >= 0 ? p.indice : null,
      fila: Number.isInteger(p.fila) && p.fila >= 2 ? p.fila : null,
      despuesDe: vecino(p.despuesDe), antesDe: vecino(p.antesDe),
    };
    return (pos.indice !== null || pos.fila !== null || pos.despuesDe || pos.antesDe) ? pos : null;
  }
  function indiceInsercionLocal(items, pos) {
    if (!pos) return items.length;
    if (pos.despuesDe) {
      const ref = buscarDuplicadoEnItems(items, pos.despuesDe);
      if (ref) return items.indexOf(ref) + 1;
    }
    if (pos.antesDe) {
      const ref = buscarDuplicadoEnItems(items, pos.antesDe);
      if (ref) return items.indexOf(ref);
    }
    return pos.indice !== null ? Math.min(pos.indice, items.length) : items.length;
  }
  // localStorage (no sessionStorage): tiene que sobrevivir a cerrar del
  // todo la app y volver a abrirla, no solo a recargar la pestaña. Sigue
  // sin evitar el aviso pasada la hora de vida del token (eso ya es un
  // límite de Google, no nuestro), pero si abres/cierras varias veces
  // dentro de esa hora ya no debería volver a pedir nada.
  try {
    const guardado = JSON.parse(localStorage.getItem("gauth") || "null");
    if (guardado?.token && guardado.exp > Date.now()) {
      accessToken = guardado.token;
      tokenExpiresAt = guardado.exp;
    }
  } catch (e) {}
  function guardarTokenSesion() {
    try { localStorage.setItem("gauth", JSON.stringify({ token: accessToken, exp: tokenExpiresAt })); } catch (e) {}
  }
  function borrarTokenSesion() {
    try { localStorage.removeItem("gauth"); } catch (e) {}
  }
  let spreadsheetId = null;
  let gidConfig = null;
  let gid = 0;
  let gridFilas = null; // filas de la pestaña (para saber si hay que ampliarla al añadir series)
  let gridColumnas = null;
  let cachedSheetName = null;
  let listaLocalId = null; // id de la lista activa si es una lista local (sin Google Sheets)
  let configTemporal = null; // conLista: configuración en memoria, nunca se escribe en localStorage
  let tokenClient = null;
  let tokenClientId = null;
  let gisReady = null;

  function parsearEnlaceSheet(texto) {
    const t = String(texto || "").trim();
    const m = t.match(/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    const id = m ? m[1] : /^[a-zA-Z0-9_-]{25,}$/.test(t) ? t : null;
    if (!id) return null;
    const g = t.match(/[#&?]gid=(\d+)/);
    return { spreadsheetId: id, gid: g ? parseInt(g[1], 10) : null };
  }

  // El Client ID de OAuth ya no hace falta pegarlo en config.js: se pide en
  // el propio formulario junto al enlace del Google Sheet y se guarda en
  // este dispositivo (localStorage). config.js solo se usa como valor por
  // defecto si el usuario no ha guardado ninguno todavía.
  function obtenerClientIdGuardado() {
    try { return (localStorage.getItem("oauthClientId") || "").trim(); } catch (e) { return ""; }
  }
  function guardarClientIdLocal(id) {
    try {
      if (id) localStorage.setItem("oauthClientId", id);
      else localStorage.removeItem("oauthClientId");
    } catch (e) {}
  }
  function obtenerClientId() {
    return obtenerClientIdGuardado() || CFG.googleClientId || "";
  }

  // Con listas locales no se usa nada de Google: el script de inicio de sesión solo se
  // descarga la primera vez que hace falta (al usar una hoja de Google Sheets).
  function cargarScriptGIS() {
    if (window.google?.accounts?.oauth2 || document.querySelector("script[data-gis]")) return;
    const sc = document.createElement("script");
    sc.src = "https://accounts.google.com/gsi/client";
    sc.async = true;
    sc.dataset.gis = "1";
    document.head.append(sc);
  }

  function esperarGIS() {
    if (gisReady) return gisReady;
    cargarScriptGIS();
    gisReady = new Promise((resolve, reject) => {
      const start = Date.now();
      const tick = () => {
        if (window.google?.accounts?.oauth2) return resolve();
        if (Date.now() - start > 15000) return reject(new Error("GOOGLE_GIS_NO_CARGA"));
        setTimeout(tick, 100);
      };
      tick();
    });
    return gisReady;
  }

  // --- Inicio de sesión de Google (solo del lado del cliente) -------------
  // El token de Google dura 1 hora y sin servidor no hay forma de renovarlo
  // del todo a escondidas. Lo que sí se puede hacer:
  //  - recordar el correo de la cuenta y pasarlo como "hint": la ventana de
  //    Google elige esa cuenta sola y, como ya diste permiso, se cierra al
  //    instante (nada de selector ni de "cambiar de cuenta");
  //  - renovar el token con el primer toque cuando le queda poco, para que
  //    no caduque mientras usas la app;
  //  - si de verdad hace falta iniciar sesión, abrir directamente el
  //    selector de cuentas de Google.
  const SCOPES = (CFG.googleScopes || "https://www.googleapis.com/auth/spreadsheets") +
    " https://www.googleapis.com/auth/userinfo.email";
  let pendiente = null;
  let tokenEnCurso = null;

  function emailGuardado() {
    try { return localStorage.getItem("gemail") || ""; } catch (e) { return ""; }
  }
  function guardarEmail(e) {
    try { if (e) localStorage.setItem("gemail", e); else localStorage.removeItem("gemail"); } catch (x) {}
  }
  async function recordarCuenta(token) {
    try {
      const r = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return;
      const d = await r.json();
      if (d.email) guardarEmail(d.email);
    } catch (e) {}
  }

  function crearTokenClient(clientId) {
    if (tokenClient && tokenClientId === clientId) return tokenClient;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (r) => pendiente && pendiente.ok(r),
      // Sin esto, si el navegador bloquea o se cierra la ventana de Google,
      // la promesa se quedaba colgada para siempre.
      error_callback: (e) => pendiente && pendiente.err(new Error(e?.type || "popup_error"))
    });
    tokenClientId = clientId;
    return tokenClient;
  }

  // GIS a veces no llama ni a callback ni a error_callback (prompt silencioso
  // bloqueado por cookies de terceros, PWA instalada, ventana que no abre):
  // sin tiempo máximo la promesa quedaba pendiente para siempre y la app se
  // quedaba en «Cargando tu lista…». Silencioso: 12 s. Selector de cuentas
  // (hay una persona delante): 90 s.
  let pendienteSeq = 0;
  function pedirToken(clientId, prompt) {
    return new Promise((resolve, reject) => {
      const cliente = crearTokenClient(clientId);
      const id = ++pendienteSeq;
      const timer = setTimeout(() => {
        if (pendiente?.id !== id) return;
        pendiente = null; // un callback tardío de GIS ya no resuelve nada
        reject(new Error(prompt ? "NECESITA_INICIO_SESION" : "popup_failed_to_open"));
      }, prompt ? 90000 : 12000);
      const terminar = (fn) => (v) => { clearTimeout(timer); if (pendiente?.id === id) pendiente = null; fn(v); };
      pendiente = {
        id,
        ok: terminar((r) => {
          if (r?.error) return reject(new Error(r.error));
          if (!r?.access_token) return reject(new Error("NO_SE_OBTUVO_TOKEN"));
          accessToken = r.access_token;
          tokenExpiresAt = Date.now() + ((r.expires_in || 3600) * 1000);
          guardarTokenSesion();
          recordarCuenta(accessToken);
          resolve(accessToken);
        }),
        err: terminar(reject)
      };
      const opciones = { prompt };
      const hint = emailGuardado();
      if (hint && prompt !== "select_account") opciones.hint = hint;
      try { cliente.requestAccessToken(opciones); } catch (e) { clearTimeout(timer); if (pendiente?.id === id) pendiente = null; reject(e); }
    });
  }

  function esErrorDeVentana(e) {
    const m = String(e?.message || e);
    return m.includes("popup_failed_to_open") || m.includes("popup_closed");
  }

  // interactive=true: si hace falta, abre el selector de cuentas de Google.
  // forzar=true: renueva aunque el token actual aún sea válido.
  function ensureToken(interactive = true, forzar = false) {
    if (!forzar && accessToken && Date.now() < tokenExpiresAt - 60000) return Promise.resolve(accessToken);
    if (tokenEnCurso) return tokenEnCurso;
    tokenEnCurso = (async () => {
      const clientId = obtenerClientId();
      if (!clientId) throw new Error("CONFIGURA_CLIENT_ID_WEB");
      await esperarGIS();
      try {
        if (emailGuardado()) {
          try { return await pedirToken(clientId, ""); }
          catch (e) { if (esErrorDeVentana(e) || !interactive) throw e; }
        }
        if (!interactive) throw new Error("popup_failed_to_open");
        return await pedirToken(clientId, "select_account");
      } catch (e) {
        if (esErrorDeVentana(e)) throw new Error("NECESITA_INICIO_SESION");
        throw e;
      }
    })().finally(() => { tokenEnCurso = null; });
    return tokenEnCurso;
  }

  // Mientras usas la app, con el primer toque cuando al token le quedan
  // menos de 10 minutos (o ya caducó) se renueva en silencio, con la cuenta
  // recordada. Así casi nunca caduca a mitad de uso.
  let ultimoRefrescoAuto = 0;
  document.addEventListener("pointerdown", () => {
    if (!emailGuardado() || !window.google?.accounts?.oauth2) return;
    try { const t = JSON.parse(localStorage.getItem("config") || "null")?.tipo; if (t === "local" || t === "nube") return; } catch (e) {} // lista local o de la nube: sin Google Sheets
    if (accessToken && Date.now() < tokenExpiresAt - 10 * 60 * 1000) return;
    if (tokenEnCurso || Date.now() - ultimoRefrescoAuto < 60000) return;
    ultimoRefrescoAuto = Date.now();
    ensureToken(false, true).catch(() => {});
  }, { capture: true, passive: true });

  // Botón explícito "Cambiar de cuenta": olvida la cuenta y abre el selector.
  async function cambiarCuenta() {
    accessToken = null; tokenExpiresAt = 0; guardarEmail("");
    guardarTokenSesion();
    const clientId = obtenerClientId();
    if (!clientId) throw new Error("CONFIGURA_CLIENT_ID_WEB");
    await esperarGIS();
    try { await pedirToken(clientId, "select_account"); }
    catch (e) { throw esErrorDeVentana(e) ? new Error("NECESITA_INICIO_SESION") : e; }
    resetConfig();
    return { cambiada: true };
  }

  async function sheetsFetch(path, options = {}) {
    const token = await ensureToken(true);
    await cargarConfig();
    // Tiempo máximo: una petición colgada no debe dejar la app en «Cargando…»
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    let res;
    try {
      res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}${path}`, {
        ...options,
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          ...(options.headers || {})
        }
      });
    } catch (e) {
      throw new Error(e?.name === "AbortError" ? "SIN_CONEXION_SHEETS" : String(e?.message || e));
    } finally { clearTimeout(timer); }
    if (res.status === 401) {
      accessToken = null; tokenExpiresAt = 0; guardarTokenSesion();
      throw new Error("TOKEN_INVALIDO");
    }
    if (res.status === 404) throw new Error("HOJA_NO_ENCONTRADA");
    if (res.status === 403) throw new Error("SIN_PERMISO");
    if (!res.ok) throw new Error(`Error de Sheets API (${res.status}): ${await res.text()}`);
    return res.json();
  }

  async function cargarConfig() {
    if (spreadsheetId) return;
    const estado = configTemporal ? { config: configTemporal, corrupto: false } : leerConfigGuardada();
    if (estado.corrupto) throw new Error("DATOS_CORRUPTOS:config");
    const config = estado.config;
    if ((config?.tipo === "local" || config?.tipo === "nube") && config.listaId) {
      // Lista local: sin hoja. spreadsheetId/gid reciben valores propios para que las claves que
      // dependen de ellos (vínculos de temporadas) sigan siendo únicas.
      listaLocalId = config.listaId; spreadsheetId = `${config.tipo}:${config.listaId}`; gidConfig = 0; gid = 0;
      return;
    }
    if (!config?.spreadsheetId) throw new Error("SIN_CONFIG");
    spreadsheetId = config.spreadsheetId;
    gidConfig = config.gid ?? null;
  }

  function resetConfig() {
    spreadsheetId = null; gidConfig = null; cachedSheetName = null; listaLocalId = null; gridFilas = null; gridColumnas = null;
  }
  function rango(nombre, celdas) { return `'${nombre.replace(/'/g, "''")}'!${celdas}`; }

  async function getSheetName() {
    if (await esListaLocal()) return "";
    if (cachedSheetName) return cachedSheetName;
    const data = await sheetsFetch("?fields=sheets.properties");
    const hojas = (data.sheets || []).map(s => s.properties);
    const hoja = (gidConfig !== null && hojas.find(h => h.sheetId === gidConfig)) || hojas[0];
    if (!hoja) throw new Error("El documento no tiene ninguna pestaña");
    gid = hoja.sheetId; gridFilas = hoja.gridProperties?.rowCount ?? null; gridColumnas = hoja.gridProperties?.columnCount ?? null; cachedSheetName = hoja.title;
    return cachedSheetName;
  }

  async function guardarConfig(enlace, clientId) {
    const p = parsearEnlaceSheet(enlace);
    if (!p) throw new Error("ENLACE_INVALIDO");
    if (estadoListasGuardadas().corrupto) throw new Error("DATOS_CORRUPTOS:listas");
    if (clientId !== undefined) {
      const limpio = String(clientId || "").trim();
      if (limpio && limpio !== obtenerClientIdGuardado()) {
        guardarClientIdLocal(limpio);
        accessToken = null; tokenExpiresAt = 0; borrarTokenSesion();
      }
    }
    if (!obtenerClientId()) throw new Error("CONFIGURA_CLIENT_ID_WEB");
    const token = await ensureToken(true);
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${p.spreadsheetId}?fields=properties.title,sheets.properties`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 401) throw new Error("TOKEN_INVALIDO");
    if (res.status === 404) throw new Error("HOJA_NO_ENCONTRADA");
    if (res.status === 403) throw new Error("SIN_PERMISO");
    if (!res.ok) throw new Error(`Error de Sheets API (${res.status})`);
    const data = await res.json();
    const hojas = (data.sheets || []).map(s => s.properties);
    const hoja = (p.gid !== null && hojas.find(h => h.sheetId === p.gid)) || hojas[0];
    if (!hoja) throw new Error("El documento no tiene ninguna pestaña");
    const titulo = data.properties?.title || "";
    const gidEfectivo = p.gid ?? hoja.sheetId;
    const configNueva = {
      spreadsheetId: p.spreadsheetId, gid: gidEfectivo, url: String(enlace).trim(),
      titulo, hoja: hoja.title
    };
    // Encabezados antes de comprometer la configuración local: si Sheets
    // falla, la lista activa anterior sigue intacta.
    let encabezadosCreados = false;
    {
      const previo = { spreadsheetId, gidConfig, gid, gridFilas, gridColumnas, cachedSheetName, listaLocalId, configTemporal };
      try {
        configTemporal = configNueva; resetConfig(); configTemporal = configNueva;
        encabezadosCreados = await asegurarEncabezados();
      } finally {
        ({ spreadsheetId, gidConfig, gid, gridFilas, gridColumnas, cachedSheetName, listaLocalId, configTemporal } = previo);
      }
    }
    // Crear/reutilizar la entrada de la hoja y marcarla activa como una
    // sola operación local: si una escritura falla, se restauran las tres
    // claves (listas/config/listaActivaId) a su valor anterior.
    obtenerListasParaUI();
    const listas = obtenerListasArr();
    let entrada = listas.find((l) => !l.tipo && l.spreadsheetId === p.spreadsheetId
      && ((l.gid ?? null) === gidEfectivo || l.gid === null || l.gid === undefined));
    if (entrada) {
      entrada.url = configNueva.url; entrada.gid = gidEfectivo;
      entrada.titulo = titulo; entrada.hoja = hoja.title;
      if (!entrada.name) entrada.name = titulo || "Mi lista";
    } else {
      entrada = {
        id: nuevoIdLista(), name: titulo || "Mi lista", url: configNueva.url,
        spreadsheetId: p.spreadsheetId, gid: gidEfectivo, titulo, hoja: hoja.title
      };
      listas.push(entrada);
    }
    const crudosPrevios = {
      listas: localStorage.getItem("listas"),
      config: localStorage.getItem("config"),
      listaActivaId: localStorage.getItem("listaActivaId"),
    };
    try {
      guardarListasArr(listas);
      guardarConfigLocal(configNueva);
      marcarListaActiva(entrada.id);
    } catch (e) {
      for (const [clave, valor] of Object.entries(crudosPrevios)) {
        try { if (valor === null) localStorage.removeItem(clave); else localStorage.setItem(clave, valor); avisarCambioLocal(clave); } catch (_) {}
      }
      throw e;
    }
    resetConfig();
    return { id: entrada.id, name: entrada.name, titulo, hoja: hoja.title, encabezadosCreados };
  }

  // --- Varias listas guardadas (por ejemplo, la de un amigo) -------------------

  function obtenerListasArr() {
    const estado = estadoListasGuardadas();
    if (estado.corrupto) {
      avisarErrorGuardado("listas (datos corruptos, copia en «listasCorruptas»)", new Error(estado.error || "corrupto"));
      return [];
    }
    return estado.listas;
  }
  function guardarListasArr(arr, { recuperacion = false } = {}) {
    const v = validarListasArray(arr);
    if (!v.ok) throw new Error("DATOS_CORRUPTOS:listas");
    if (!recuperacion && estadoListasGuardadas().corrupto) throw new Error("DATOS_CORRUPTOS:listas");
    guardarLocal("listas", JSON.stringify(v.listas));
  }
  function idListaActiva() {
    try { return localStorage.getItem("listaActivaId") || null; } catch (e) { return null; }
  }
  function marcarListaActiva(id) {
    if (id) guardarLocal("listaActivaId", id);
    else borrarLocal("listaActivaId");
  }
  function nuevoIdLista() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // La primera vez que se abre el gestor de listas, convierte la hoja que ya
  // tenías configurada en la primera entrada de la lista, para que también
  // aparezca en el selector.
  function obtenerListasParaUI() {
    const estado = estadoListasGuardadas();
    if (estado.corrupto) return [];
    let listas = estado.listas;
    const { config, corrupto: configCorrupta } = leerConfigGuardada();
    if (listas.length === 0 && !configCorrupta && config?.spreadsheetId) {
      const migrada = {
        id: nuevoIdLista(), name: "Mi lista", url: config.url,
        spreadsheetId: config.spreadsheetId, gid: config.gid,
        titulo: config.titulo, hoja: config.hoja
      };
      listas = [migrada];
      try { guardarListasArr(listas); marcarListaActiva(migrada.id); } catch (e) { /* ya avisado; la lista se enseña igual */ }
    }
    const activaId = idListaActiva();
    return listas.map((l) => {
      const extra = { activa: l.id === activaId };
      if (l.tipo === "local" || l.tipo === "nube") {
        try {
          const d = leerDatosLocal(l.id);
          extra.corrupto = !!d.corrupto;
          if (l.tipo === "nube" && !d.corrupto) {
            extra.pendientesNube = pendientesNubeDeDatos(d);
            const n = metaNube(d);
            extra.conflictosNube = Object.keys(n.conflictos || {}).length + Object.keys(n.remotosSaltados || {}).length;
          }
        } catch (e) { extra.corrupto = true; }
      }
      return { ...l, ...extra };
    });
  }

  async function verificarAccesoHoja(p) {
    if (!obtenerClientId()) throw new Error("CONFIGURA_CLIENT_ID_WEB");
    const token = await ensureToken(true);
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${p.spreadsheetId}?fields=properties.title,sheets.properties`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 401) throw new Error("TOKEN_INVALIDO");
    if (res.status === 404) throw new Error("HOJA_NO_ENCONTRADA");
    if (res.status === 403) throw new Error("SIN_PERMISO");
    if (!res.ok) throw new Error(`Error de Sheets API (${res.status})`);
    const data = await res.json();
    const hojas = (data.sheets || []).map(s => s.properties);
    const hoja = (p.gid !== null && hojas.find(h => h.sheetId === p.gid)) || hojas[0];
    if (!hoja) throw new Error("El documento no tiene ninguna pestaña");
    return { titulo: data.properties?.title || "", hoja: hoja.title };
  }

  async function agregarListaGuardada(nombre, enlace) {
    const nombreLimpio = String(nombre || "").trim();
    if (!nombreLimpio) throw new Error("FALTA_NOMBRE");
    const p = parsearEnlaceSheet(enlace);
    if (!p) throw new Error("ENLACE_INVALIDO");
    const { titulo, hoja } = await verificarAccesoHoja(p);
    obtenerListasParaUI(); // asegura la migración de "Mi lista" si hacía falta
    const listas = obtenerListasArr();
    const existente = listas.find((l) => !l.tipo && l.spreadsheetId === p.spreadsheetId
      && ((l.gid ?? null) === (p.gid ?? null) || l.gid === null || l.gid === undefined || p.gid === null));
    if (existente) return { id: existente.id, name: existente.name, titulo: existente.titulo || titulo, hoja: existente.hoja || hoja, yaExistia: true };
    const nueva = {
      id: nuevoIdLista(), name: nombreLimpio, url: String(enlace).trim(),
      spreadsheetId: p.spreadsheetId, gid: p.gid, titulo, hoja
    };
    listas.push(nueva);
    guardarListasArr(listas);
    return { id: nueva.id, name: nueva.name, titulo, hoja };
  }

  async function renombrarLista(id, nombre) {
    const name = String(nombre ?? "").trim().slice(0, 60);
    if (!name) throw new Error("FALTA_NOMBRE");
    const listas = obtenerListasArr();
    const l = listas.find((x) => x.id === id);
    if (!l) throw new Error("LISTA_NO_ENCONTRADA");
    const anterior = l.name;
    const esPropietarioNube = l.tipo === "nube" && l.rol === "propietario";
    if (esPropietarioNube) await nubeFetch(`/api/listas/${encodeURIComponent(id)}`, { method: "PATCH", body: { nombre: name } });
    try {
      l.name = name;
      if (l.tipo === "local" || l.tipo === "nube") l.titulo = name;
      guardarListasArr(listas);
      if (idListaActiva() === id && (l.tipo === "local" || l.tipo === "nube")) {
        const { config } = leerConfigGuardada();
        if (config) guardarConfigLocal({ ...config, titulo: name });
      }
    } catch (e) {
      if (esPropietarioNube) nubeFetch(`/api/listas/${encodeURIComponent(id)}`, { method: "PATCH", body: { nombre: anterior } }).catch(() => {});
      throw e;
    }
  }

  async function eliminarListaGuardada(id, { forzarPendientes = false } = {}) {
    const listas = obtenerListasArr();
    const restantes = listas.filter((l) => l.id !== id);
    if (restantes.length === listas.length) throw new Error("LISTA_NO_ENCONTRADA");
    const quitada = listas.find((l) => l.id === id);
    // Pendientes de nube sin enviar: no se borra nada (ni datosLista) hasta
    // sincronizar o confirmar explícitamente que se pierden.
    if (quitada?.tipo === "nube" && !forzarPendientes) {
      const d = leerDatosLocal(id);
      if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
      const pendientes = pendientesNubeDeDatos(d);
      if (pendientes > 0) throw new Error("NUBE_PENDIENTES:" + pendientes);
    }
    const eraActiva = idListaActiva() === id;
    const siguiente = eraActiva ? (restantes[0] || null) : null;
    if (quitada?.vinculo) { // la otra lista del vínculo queda suelta
      const par = restantes.find((l) => l.id === quitada.vinculo.con);
      if (par) delete par.vinculo;
    }
    const crudosPrevios = {
      listas: localStorage.getItem("listas"),
      config: localStorage.getItem("config"),
      listaActivaId: localStorage.getItem("listaActivaId"),
    };
    try {
      guardarListasArr(restantes);
      if (eraActiva) {
        if (siguiente) guardarConfigLocal(configDeLista(siguiente));
        else borrarLocal("config");
        marcarListaActiva(siguiente?.id || null);
      }
    } catch (e) {
      for (const [clave, valor] of Object.entries(crudosPrevios)) {
        try { if (valor === null) localStorage.removeItem(clave); else localStorage.setItem(clave, valor); avisarCambioLocal(clave); } catch (_) {}
      }
      throw e;
    }
    // Solo al final, con listas/config ya coherentes, se sueltan los datos.
    if (quitada?.vinculo) { borrarLocal(claveBaseVinculo(id, quitada.vinculo.con)); borrarLocal(claveBaseVinculo(quitada.vinculo.con, id)); }
    if (quitada?.tipo === "local" || quitada?.tipo === "nube") borrarLocal(claveDatosLocal(id));
    if (eraActiva) resetConfig();
    return { removed: true, eraActiva, activaId: eraActiva ? (siguiente?.id || null) : idListaActiva(), siguienteNombre: siguiente?.name || null };
  }

  // Configuración activa que corresponde a una lista guardada (hoja de Google o lista local)
  function configDeLista(l) {
    if (l.tipo === "local" || l.tipo === "nube") return { tipo: l.tipo, listaId: l.id, url: l.url, titulo: l.titulo, hoja: "" };
    return { spreadsheetId: l.spreadsheetId, gid: l.gid, url: l.url, titulo: l.titulo, hoja: l.hoja };
  }

  async function cambiarListaActiva(id) {
    const listas = obtenerListasArr();
    const lista = listas.find((l) => l.id === id);
    if (!lista) throw new Error("LISTA_NO_ENCONTRADA");
    const previos = { config: localStorage.getItem("config"), listaActivaId: localStorage.getItem("listaActivaId") };
    try {
      guardarConfigLocal(configDeLista(lista));
      marcarListaActiva(id);
    } catch (e) {
      for (const [clave, valor] of Object.entries(previos)) {
        try { if (valor === null) localStorage.removeItem(clave); else localStorage.setItem(clave, valor); avisarCambioLocal(clave); } catch (_) {}
      }
      throw e;
    }
    resetConfig();
    return { id: lista.id, titulo: lista.titulo, hoja: lista.hoja, name: lista.name };
  }

  async function asegurarEncabezados() {
    const nombre = await getSheetName();
    const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(nombre, "A1:L1"))}&fields=sheets.data.rowData.values(formattedValue)`);
    const fila = data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values || [];
    if (fila.some(c => (c.formattedValue || "").trim())) {
      if (!(fila[11]?.formattedValue || "").trim()) {
        await sheetsFetch(":batchUpdate", { method:"POST", body:JSON.stringify({ requests:[{ updateCells:{
          range:{sheetId:gid,startRowIndex:0,endRowIndex:1,startColumnIndex:11,endColumnIndex:12},
          rows:[{values:[{userEnteredValue:{stringValue:"Grupo"},userEnteredFormat:{textFormat:{bold:true}}}]}],
          fields:"userEnteredValue,userEnteredFormat.textFormat"
        }}] }) });
      }
      return false;
    }
    const encabezados = ["Género", "", "Nota", "Título", "Descripción", "Estado", "", "", "", "Portada", "Último capítulo", "Grupo"];
    const requests = [{ updateCells: {
      range: { sheetId: gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: encabezados.length },
      rows: [{ values: encabezados.map(t => ({ userEnteredValue: { stringValue: t }, userEnteredFormat: { textFormat: { bold: true } } })) }],
      fields: "userEnteredValue,userEnteredFormat.textFormat"
    }}];
    await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
    return true;
  }

  async function getFilasDaK(sheetName) {
    const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, "D:L"))}&fields=sheets.data.rowData.values(formattedValue,hyperlink)`);
    return data.sheets?.[0]?.data?.[0]?.rowData || [];
  }

  function extraerUrlImagen(celda) {
    if (!celda) return "";
    const formula = celda.userEnteredValue?.formulaValue || "";
    const match = formula.match(/IMAGE\(\s*"([^"]+)"/i);
    if (match) return match[1];
    const texto = celda.formattedValue || "";
    return /^https?:\/\//i.test(texto) ? texto : "";
  }

  async function obtenerListaCompleta(opciones = {}) {
    estadoNube = null;
    if (await esListaLocal()) {
      if (!opciones.sinSync && listaNube(listaLocalId)) { // se sincroniza en segundo plano; la lista no espera
        lanzarSyncAlAbrir(listaLocalId);
        estadoNube = { id: listaLocalId, ok: true, pendiente: true };
      }
      const datos = leerDatosLocal();
      if (datos.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
      return datos.items;
    }
    // Al abrir la app no se abre el selector de cuentas de Google sin un toque:
    // primero se intenta en silencio (con tiempo máximo en pedirToken) y, si no
    // hay sesión, se devuelve NECESITA_INICIO_SESION para que la pantalla enseñe
    // el botón «Iniciar sesión» o la última lista guardada, en vez de quedarse
    // en «Cargando tu lista…» esperando una ventana que quizá nunca aparece.
    try { await ensureToken(false); }
    catch (e) {
      const m = String(e?.message || e);
      if (/GOOGLE_GIS_NO_CARGA|CONFIGURA_CLIENT_ID_WEB/.test(m)) throw e;
      throw new Error("NECESITA_INICIO_SESION");
    }
    const sheetName = await getSheetName();
    const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, "A:L"))}&fields=sheets.data.rowData.values(formattedValue,hyperlink,userEnteredValue)`);
    const rows = data.sheets?.[0]?.data?.[0]?.rowData || [];
    const lista = [];
    rows.forEach((r, i) => {
      if (i === 0) return;
      const v = r.values || [];
      const title = v[3]?.formattedValue || "";
      if (!title) return;
      lista.push({ row:i+1, genre:v[0]?.formattedValue || "", score:v[2]?.formattedValue || "", title,
        url:v[3]?.hyperlink || "", status:(v[5]?.formattedValue || "").trim(), cover:extraerUrlImagen(v[9]),
        lastEpisodeUrl:v[10]?.formattedValue || v[10]?.hyperlink || "", group:v[11]?.formattedValue || "", isGroup:String(v[3]?.hyperlink || "").startsWith("group:") || (!!v[11]?.formattedValue && String(v[11].formattedValue).trim() === title.trim() && !v[3]?.hyperlink && !v[10]?.formattedValue),
        ...(extraerAnilistId({ url: v[3]?.hyperlink || "" }) ? { anilistId: extraerAnilistId({ url: v[3]?.hyperlink || "" }) } : {}) });
    });
    return lista;
  }

  const COLUMNAS_EDITABLES = { score:2, status:5, genre:0, cover:9, lastEpisodeUrl:10, group:11 };
  // Antes de escribir por número de fila se comprueba que la fila sigue teniendo
  // título (existe y no está vacía): si la hoja se reordenó o se borraron filas
  // desde otro sitio, se avisa en vez de escribir en otra serie o en el vacío.
  // PENDIENTE (documentado en README/CAMBIOS): identidad fuerte con un ID estable
  // por serie en una columna oculta; hoy el protocolo de mensajes solo trae la
  // fila, sin título/URL esperados, así que no se puede comparar contra ellos.
  async function verificarFilaHoja(sheetName, row, esperado = null) {
    const n = Number(row);
    if (!Number.isInteger(n) || n < 2) throw new Error("FILA_NO_ENCONTRADA");
    let celda;
    try {
      const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, `D${n}:D${n}`))}&fields=sheets.data.rowData.values(formattedValue,hyperlink)`);
      celda = data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0] || {};
    } catch (e) {
      // Sin poder verificar no se escribe a ciegas por número de fila.
      throw new Error(/SIN_CONEXION|TOKEN|SIN_PERMISO|HOJA_NO/.test(String(e?.message || e)) ? String(e.message || e) : "SIN_CONEXION_SHEETS");
    }
    const titulo = String(celda.formattedValue || "").trim();
    if (!titulo) throw new Error("FILA_CAMBIADA");
    if (esperado?.title && normalizarTituloComparable(titulo) !== normalizarTituloComparable(esperado.title)) throw new Error("FILA_CAMBIADA");
    if (esperado?.url) {
      const esperada = normalizarUrlComparable(esperado.url);
      const actual = normalizarUrlComparable(celda.hyperlink || "");
      const idEsperado = extraerAnilistId({ url: esperado.url });
      const idActual = extraerAnilistId({ url: celda.hyperlink || "" });
      if (esperada && actual && esperada !== actual && !(idEsperado && idEsperado === idActual)) throw new Error("FILA_CAMBIADA");
      if (esperada && !actual && !String(esperado.url).startsWith("group:")) throw new Error("FILA_CAMBIADA");
    }
    return { title: titulo, url: celda.hyperlink || "" };
  }
  // Verifica varias filas en una sola lectura (géneros en lote, grupos).
  async function verificarFilasHoja(sheetName, esperados) {
    const lista = (esperados || []).filter((x) => Number.isInteger(Number(x?.row)) && Number(x.row) >= 2);
    if (!lista.length) return;
    const min = Math.min(...lista.map((x) => Number(x.row)));
    const max = Math.max(...lista.map((x) => Number(x.row)));
    let filas;
    try {
      const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, `D${min}:D${max}`))}&fields=sheets.data.rowData.values(formattedValue,hyperlink)`);
      filas = data.sheets?.[0]?.data?.[0]?.rowData || [];
    } catch (e) { throw new Error("SIN_CONEXION_SHEETS"); }
    for (const esp of lista) {
      const celda = filas[Number(esp.row) - min]?.values?.[0] || {};
      const titulo = String(celda.formattedValue || "").trim();
      if (!titulo) throw new Error("FILA_CAMBIADA");
      if (esp.title && normalizarTituloComparable(titulo) !== normalizarTituloComparable(esp.title)) throw new Error("FILA_CAMBIADA");
      if (esp.url) {
        const esperada = normalizarUrlComparable(esp.url), actual = normalizarUrlComparable(celda.hyperlink || "");
        if (esperada && esperada !== actual) throw new Error("FILA_CAMBIADA");
      }
    }
  }
  async function actualizarCampo(row, campo, valor, esperado = null) {
    if (await esListaLocal()) return actualizarCampoLocal(row, campo, valor, esperado);
    if (["cover", "lastEpisodeUrl"].includes(campo) && String(valor ?? "").trim() && urlHttpSeguraApi(valor) === null) throw new Error("URL_INVALIDA:" + campo);
    if (String(valor ?? "").length > 5000) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
    const sheetName = await getSheetName();
    await verificarFilaHoja(sheetName, row, esperado);
    const colIndex = COLUMNAS_EDITABLES[campo];
    if (colIndex === undefined) throw new Error("Campo desconocido: " + campo);
    const celda = { userEnteredValue: null };
    const fields = ["userEnteredValue"];
    if (campo === "score") {
      // El 0 significa "sin valorar", no una nota cero: se guarda como celda vacía.
      // Así el 0 nunca aparece en la hoja y la columna C solo contiene notas reales.
      const num = parseFloat(String(valor).replace(",", "."));
      celda.userEnteredValue = !Number.isFinite(num) || num <= 0 ? { stringValue:"" } : { numberValue:num };
      celda.userEnteredFormat = { numberFormat:{ type:"NUMBER", pattern:"0.0" } };
      fields.push("userEnteredFormat.numberFormat");
    } else if (campo === "cover") {
      celda.userEnteredValue = valor ? { formulaValue:formulaImagen(valor) } : { stringValue:"" };
    } else celda.userEnteredValue = { stringValue:String(valor ?? "") };
    await sheetsFetch(":batchUpdate", { method:"POST", body:JSON.stringify({ requests:[{ updateCells:{
      range:{sheetId:gid,startRowIndex:row-1,endRowIndex:row,startColumnIndex:colIndex,endColumnIndex:colIndex+1},
      rows:[{values:[celda]}], fields:fields.join(",")
    }}] }) });
  }

  // Cambia la columna A de varias filas en una sola petición (renombrar/quitar géneros)
  async function actualizarGenerosLote(cambios, esperados = null) {
    if (await esListaLocal()) return actualizarGenerosLoteLocal(cambios, esperados);
    const sheetName = await getSheetName();
    if (!cambios?.length) return;
    const limpios = cambios.filter((c) => Number.isInteger(Number(c?.row)) && Number(c.row) >= 2);
    if (limpios.length !== cambios.length) throw new Error("FILA_NO_ENCONTRADA");
    await verificarFilasHoja(sheetName, esperados?.length ? esperados : limpios.map((c) => ({ row: c.row, title: c.title, url: c.url })));
    for (let i = 0; i < limpios.length; i += 200) {
      const trozo = limpios.slice(i, i + 200);
      await sheetsFetch(":batchUpdate", { method:"POST", body:JSON.stringify({ requests:trozo.map(c => ({ updateCells:{
        range:{sheetId:gid,startRowIndex:c.row-1,endRowIndex:c.row,startColumnIndex:0,endColumnIndex:1},
        rows:[{values:[{userEnteredValue:{stringValue:String(c.valor ?? "")}}]}], fields:"userEnteredValue"
      }})) }) });
    }
  }

  async function actualizarTituloUrl(row, title, url, esperado = null) {
    const titulo = String(title ?? "").trim();
    if (!titulo) throw new Error("FALTA_TITULO");
    const enlace = String(url ?? "").trim();
    if (enlace && urlHttpSeguraApi(enlace, true) === null) throw new Error("URL_INVALIDA:url");
    if (await esListaLocal()) return actualizarTituloUrlLocal(row, titulo, enlace, esperado);
    const sheetName = await getSheetName();
    await verificarFilaHoja(sheetName, row, esperado);
    const celda = enlace && !enlace.startsWith("group:")
      ? { userEnteredValue:{stringValue:titulo}, textFormatRuns:[{startIndex:0,format:{link:{uri:enlace}}}] }
      : { userEnteredValue:{stringValue:titulo}, textFormatRuns:[] };
    await sheetsFetch(":batchUpdate", { method:"POST", body:JSON.stringify({ requests:[{ updateCells:{
      range:{sheetId:gid,startRowIndex:row-1,endRowIndex:row,startColumnIndex:3,endColumnIndex:4},
      rows:[{values:[celda]}],
      fields:"userEnteredValue,textFormatRuns"
    }}] }) });
  }

  async function siguienteFilaLibre(sheetName) {
    const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, "D:D"))}&fields=sheets.data.rowData.values(formattedValue)`);
    const filas = data.sheets?.[0]?.data?.[0]?.rowData || [];
    let ultimaConTitulo = 1; // la fila 1 es la cabecera
    filas.forEach((r, i) => {
      if ((r?.values?.[0]?.formattedValue || "").trim()) ultimaConTitulo = i + 1;
    });
    return ultimaConTitulo + 1;
  }

  // Reconoce enlaces de AnimeAV1 a la ficha de una serie o a un episodio concreto:
  //   https://animeav1.com/media/black-clover-2nd-season      -> serie
  //   https://animeav1.com/media/black-clover-2nd-season/1    -> episodio 1 de esa serie
  // Devuelve { slug, url (ficha de la serie), episodeUrl ("" si no es un episodio) }.
  // Otros sitios se aceptan como antes (sin slug ni episodio). null si no es un enlace válido.
  function parsearEnlaceAnime(texto) {
    let t = String(texto || "").trim();
    if (!t) return null;
    if (!/^https?:\/\//i.test(t) && /^(www\.)?animeav1\.com\//i.test(t)) t = "https://" + t;
    let u;
    try { u = new URL(t); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (host !== "animeav1.com") return { slug: "", url: u.href, episodeUrl: "" };
    const m = u.pathname.match(/^\/media\/([^/]+)(?:\/(\d+))?\/?$/);
    if (!m) return null;
    const slug = m[1].toLowerCase();
    const url = `https://animeav1.com/media/${slug}`;
    return { slug, url, episodeUrl: m[2] ? `${url}/${m[2]}` : "" };
  }

  // --- Series relacionadas (temporadas, partes, arcos…) ---------------------------
  // Reduce un título (o un slug) a su "núcleo": quita marcadores de temporada/parte
  // en inglés y castellano ("3rd Season", "Season 3", "Segunda Temporada", "Part 2",
  // "Cour 2", "Final Season", "II", "2"…) y subtítulos tras ": " o " - ".
  const ORDEN = "(?:\\d{1,2}(?:st|nd|rd|th|a|o|er|ra|da)?|first|second|third|fourth|fifth|sixth|primera|segunda|tercera|cuarta|quinta|sexta|final|last|ultima|ultimate)";
  const PARTE = "(?:season|temporada|saison|cour|part|parte|pt)";
  const RE_ORDEN_PARTE = new RegExp(`\\b(?:the )?${ORDEN} ${PARTE}\\b`, "g");
  const RE_PARTE_ORDEN = new RegExp(`\\b${PARTE} ?${ORDEN}\\b`, "g");

  function nucleoTitulo(texto) {
    let t = String(texto || "").trim();
    t = t.split(/:\s|\s[-–—]\s/)[0]; // "Re:Zero" no se parte: no lleva espacio tras ":"
    t = normalizarTitulo(t);
    t = t.replace(RE_ORDEN_PARTE, " ").replace(RE_PARTE_ORDEN, " ");
    t = t.replace(/\b(tv|ova|oav|ona|movie|pelicula|special|especial|recap)\b/g, " ");
    t = t.replace(/\s+(ii|iii|iv|vi|vii|viii|ix)\s*$/, "");
    t = t.replace(/\s+\d{1,2}\s*$/, "");
    return t.replace(/\s+/g, " ").trim();
  }

  function nucleosRelacionados(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    // Uno es el comienzo del otro ("Dr Stone" ↔ "Dr Stone New World"), si es lo bastante específico
    const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
    return corto.length >= 8 && corto.includes(" ") && largo.startsWith(corto + " ");
  }

  function slugDeUrl(u) {
    const m = String(u || "").match(/\/media\/([^/?#]+)/i);
    return m ? m[1].toLowerCase() : "";
  }

  function sonSeriesRelacionadas(nueva, existente) {
    const nuevos = [nucleoTitulo(nueva.title), nucleoTitulo(String(nueva.slug || "").replace(/-/g, " "))];
    const slugExistente = slugDeUrl(existente.url);
    const existentes = [nucleoTitulo(existente.title), slugExistente ? nucleoTitulo(slugExistente.replace(/-/g, " ")) : ""];
    return nuevos.some((n) => existentes.some((e) => nucleosRelacionados(n, e)));
  }

  // Series que el usuario ya confirmó como "la misma" (por hoja): slug -> serie existente
  function claveVinculo(slug) { return `${spreadsheetId}#${gid}|${slug}`; }
  function leerVinculos() {
    try { return JSON.parse(localStorage.getItem("seriesVinculadas") || "{}") || {}; } catch (e) { return {}; }
  }
  function guardarVinculos(v) { guardarLocal("seriesVinculadas", JSON.stringify(v), false); }

  function filaExistente(lista, url, titulo) {
    const slug = slugDeUrl(url);
    const tit = String(titulo || "").trim().toLowerCase();
    return (slug && lista.find((a) => slugDeUrl(a.url) === slug))
      || (tit && lista.find((a) => (a.title || "").trim().toLowerCase() === tit))
      || null;
  }

  // Pone la serie existente como "viendo" y, si se pegó un episodio, lo guarda como último capítulo.
  // Último capítulo que se guarda al marcar una serie como «viendo». Sin enlace de episodio (se añadió la
  // ficha de una temporada nueva y se dijo «es la misma serie») se guarda la ficha de esa temporada, que
  // equivale a «aún no has visto ninguno» (el siguiente es el 1). Si ya vas por esa temporada, no se toca.
  function ultimoParaSerie(anime, episodeUrl, url) {
    if (episodeUrl) return episodeUrl;
    return url && slugDeUrl(anime.lastEpisodeUrl) !== slugDeUrl(url) ? url : "";
  }

  async function marcarViendo(anime, episodeUrl) {
    if (anime.status !== ESTADO_VIENDO) await actualizarCampo(anime.row, "status", ESTADO_VIENDO, anime);
    if (episodeUrl) await actualizarCampo(anime.row, "lastEpisodeUrl", String(episodeUrl).trim(), anime);
  }

  async function escribirAnimeNuevo({ title, url, cover, episodeUrl }) {
    validarSerieEntrada({ title, url, cover, lastEpisodeUrl: episodeUrl });
    if (await esListaLocal()) return escribirAnimeNuevoLocal({ title, url, cover, episodeUrl });
    const existentes = await obtenerListaCompleta();
    if (buscarDuplicadoEnItems(existentes, { title, url })) throw new Error("YA_EXISTE");
    const sheetName = await getSheetName();
    const fila = await siguienteFilaLibre(sheetName);

    const valores = new Array(12).fill(null).map(() => ({}));
    valores[3] = { userEnteredValue: { stringValue: title }, textFormatRuns: [{ startIndex: 0, format: { link: { uri: url } } }] };
    valores[5] = { userEnteredValue: { stringValue: ESTADO_VIENDO } };
    if (cover) valores[9] = { userEnteredValue: { formulaValue: formulaImagen(cover) } };
    if (episodeUrl) valores[10] = { userEnteredValue: { stringValue: episodeUrl } };

    await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ updateCells: {
      range: { sheetId: gid, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: 0, endColumnIndex: 12 },
      rows: [{ values: valores }],
      fields: "userEnteredValue,textFormatRuns"
    }}] }) });

    if (cover) precachearImagen(cover);
    return { row: fila, title, url, cover: cover || "", status: ESTADO_VIENDO, group: "", isGroup: false };
  }

  // El usuario contestó a "¿Es la misma serie?"
  // --- Listas locales (sin Google Sheets) --------------------------------------------
  // Una lista local vive en localStorage ("datosLista:<id>") con las mismas filas que
  // devolvería la hoja: { row, genre, score, title, url, status, cover, lastEpisodeUrl }.
  // El popup se encarga de exportarla a / importarla desde un archivo .json.
  // Todo es síncrono (localStorage), así que no hace falta ninguna cola de escrituras.
  function claveDatosLocal(id) { return `datosLista:${id}`; }

  async function esListaLocal() {
    try { await cargarConfig(); } catch (e) {
      if (/DATOS_CORRUPTOS/.test(String(e?.message || e))) throw e;
      return false;
    }
    return listaLocalId !== null;
  }
  function validarDatosLocalObjeto(d) {
    if (!esObjetoPlano(d) || !Array.isArray(d.items)) return { ok: false, error: "items no es una lista" };
    if (d.items.length > 20000) return { ok: false, error: "demasiadas series" };
    if (d.nube !== undefined && !esObjetoPlano(d.nube)) return { ok: false, error: "metadatos de nube no válidos" };
    for (const k of ["ids", "rec", "borradas", "conflictos", "remotosSaltados"]) {
      if (d.nube?.[k] !== undefined && !esObjetoPlano(d.nube[k])) return { ok: false, error: "metadatos de nube no válidos: " + k };
    }
    const tieneNube = !!d.nube && (Object.keys(d.nube.ids || {}).length || Object.keys(d.nube.rec || {}).length);
    const filas = new Set(); let maxFila = 1; let filasMal = false;
    for (const it of d.items) {
      if (!esObjetoPlano(it) || typeof it.title !== "string" || !it.title.trim()) return { ok: false, error: "serie sin título" };
      for (const campo of ["genre", "url", "status", "cover", "lastEpisodeUrl", "group"]) {
        if (it[campo] !== undefined && typeof it[campo] !== "string") return { ok: false, error: "campo no textual: " + campo };
      }
      const row = Number(it.row);
      if (!Number.isInteger(row) || row < 2 || filas.has(row)) filasMal = true;
      else { filas.add(row); maxFila = Math.max(maxFila, row); }
    }
    if (filasMal) {
      // Sin metadatos de nube, renumerar en orden es inequívoco. Con nube,
      // la fila liga cada serie con su id remoto: adivinar perdería datos.
      if (tieneNube) return { ok: false, error: "filas duplicadas o no válidas en lista de nube" };
      d.items.forEach((it, i) => { it.row = i + 2; });
      maxFila = d.items.length + 1;
    }
    const siguiente = Number(d.siguiente);
    if (!Number.isInteger(siguiente) || siguiente <= maxFila) d.siguiente = maxFila + 1;
    return { ok: true, datos: d };
  }

  function leerDatosLocal(id = listaLocalId) {
    const crudo = localStorage.getItem(claveDatosLocal(id));
    if (!crudo) return { items: [], siguiente: 2 };
    try {
      const d = JSON.parse(crudo);
      const v = validarDatosLocalObjeto(d);
      if (!v.ok) throw new Error(v.error);
      return v.datos;
    } catch (e) {
      // Modo recuperación: copia cruda conservada y corrupto:true. Ningún
      // guardado posterior sobrescribe el original (ver guardarDatosCrudo).
      const respaldo = `datosListaCorrupta:${id}`;
      guardarRespaldoCorrupto(respaldo, crudo, (x) => { try { return validarDatosLocalObjeto(JSON.parse(x)).ok; } catch (_) { return false; } });
      avisarErrorGuardado(claveDatosLocal(id) + " (datos corruptos, copia en «" + respaldo + "»)", e);
      return { items: [], siguiente: 2, corrupto: true, error: String(e?.message || e) };
    }
  }
  function guardarDatosCrudo(d, id = listaLocalId, { recuperacion = false } = {}) {
    if (!d || d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    const v = validarDatosLocalObjeto(d);
    if (!v.ok) throw new Error("DATOS_CORRUPTOS:" + id);
    if (!recuperacion) {
      const crudo = localStorage.getItem(claveDatosLocal(id));
      if (crudo) {
        let actualOk = false;
        try { actualOk = validarDatosLocalObjeto(JSON.parse(crudo)).ok; } catch (e) {}
        if (!actualOk) throw new Error("DATOS_CORRUPTOS:" + id);
      }
    }
    const { corrupto, error, ...limpio } = d;
    guardarLocal(claveDatosLocal(id), JSON.stringify(limpio));
  }
  function guardarDatosLocal(d, id = listaLocalId) {
    const nube = listaNube(id);
    if (!nube) { guardarDatosCrudo(d, id); return; }
    if (nube.rol === "lectura") throw new Error("SOLO_LECTURA");
    registrarCambiosNube(d);
    // Solo se validan los cambios pendientes: un dato antiguo no
    // representable no bloquea guardar cambios ajenos, pero ningún cambio
    // nuevo se guarda en local para luego truncarse al sincronizar.
    const n = metaNube(d);
    for (const it of d.items) {
      const sid = n.ids[it.row]; const rec = sid && n.rec[sid];
      if (rec && rec.l !== rec.h) {
        const campo = campoNoRepresentableNube(it);
        if (campo) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
      }
    }
    guardarDatosCrudo(d, id);
    programarEnvioNube(id);
  }

  // Mismo criterio que la hoja: vacío o ≤ 0 = sin valorar; una décima; máximo 10.
  function notaLocal(valor) {
    const n = parseFloat(String(valor ?? "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? (Math.min(10, Math.round(n * 10) / 10)).toFixed(1) : "";
  }

  function itemLocal(entrada, row) {
    const x = aplicarEstadoCapituloEntrada(entrada) || {};
    const title = String(x?.title ?? "").trim();
    if (!title) return null;
    const anilistId = extraerAnilistId(x);
    const url = String(x.url ?? x.siteUrl ?? "").trim() || (anilistId ? `https://anilist.co/anime/${anilistId}` : "");
    return {
      row, genre: String(x.genre ?? "").trim(), score: notaLocal(x.score), title,
      url, status: String(x.status ?? "").trim(),
      cover: String(x.cover ?? "").trim(), lastEpisodeUrl: String(x.lastEpisodeUrl ?? "").trim(), group: String(x.group ?? "").trim(), isGroup: !!x.isGroup,
      ...(anilistId ? { anilistId } : {}),
      ...(x.groupId ? { groupId: String(x.groupId) } : {}),
      // Último capítulo numérico sin enlace construible (v1.9): aditivo.
      ...(Number.isFinite(Number(x.capitulo)) && Number(x.capitulo) > 0 && !String(x.lastEpisodeUrl || "").trim()
        ? { capitulo: Number(x.capitulo) } : {}),
      // Tipo/formato de la obra (v1.8): Descubrir ya no tiene que adivinarlo
      // por género o URL. Solo valores conocidos; el resto no se guarda.
      ...(["ANIME", "MANGA"].includes(String(x.tipo || "").toUpperCase()) ? { tipo: String(x.tipo).toUpperCase() } : {}),
      ...(["TV", "TV_SHORT", "MOVIE", "OVA", "ONA", "SPECIAL", "MANGA", "NOVEL", "ONE_SHOT"].includes(String(x.format || x.formato || "").toUpperCase()) ? { format: String(x.format || x.formato).toUpperCase() } : {}),
    };
  }


  // Total visible de una lista: una colección cuenta como un elemento, no
  // como el grupo más cada miembro (mismo criterio que elementosPrincipales).
  function contarElementosLista(items) {
    const norm = (v) => String(v || "").trim();
    const vistos = new Set();
    const grupos = (items || []).filter((a) => a?.isGroup).filter((g) => {
      const k = norm(g.title).toLowerCase();
      if (vistos.has(k)) return false;
      vistos.add(k); return true;
    });
    const nombres = new Set(grupos.map((g) => norm(g.title)));
    const sueltos = (items || []).filter((a) => a && !a.isGroup && (!norm(a.group) || !nombres.has(norm(a.group))));
    return grupos.length + sueltos.length;
  }

  function agregarListaLocal(nombre, series) {
    const nombreLimpio = String(nombre || "").trim().slice(0, 60);
    if (!nombreLimpio) throw new Error("FALTA_NOMBRE");
    if (series !== undefined && !Array.isArray(series)) throw new Error("JSON_INVALIDO");
    if ((series || []).length > 5000) throw new Error("JSON_DEMASIADO_GRANDE");
    const items = [];
    let fila = 2, duplicadas = 0, invalidas = 0, grupos = 0;
    // Grupos primero: así un miembro nunca queda apuntando a un grupo que
    // aún no se ha importado, y los duplicados se detectan contra todo.
    const ordenadas = [...(series || [])].sort((a, b) => Number(!!b?.isGroup) - Number(!!a?.isGroup));
    for (const x of ordenadas) {
      let it = null;
      try {
        if (!esObjetoPlano(x)) throw new Error("inválida");
        validarSerieEntrada(x);
        it = itemLocal(x, fila);
      } catch (e) { invalidas++; continue; }
      if (!it) { invalidas++; continue; }
      if (buscarDuplicadoEnItems(items, it)) { duplicadas++; continue; }
      if (it.isGroup) { grupos++; if (!it.group) it.group = it.title; }
      items.push(it); fila++;
    }
    if ((series || []).length && !items.length) throw new Error("JSON_INVALIDO");
    obtenerListasParaUI();
    const id = nuevoIdLista();
    guardarDatosCrudo({ items, siguiente: fila }, id);
    try {
      const listas = obtenerListasArr();
      listas.push({ id, name: nombreLimpio, tipo: "local", url: `local:${id}`, spreadsheetId: "", gid: null, titulo: nombreLimpio, hoja: "" });
      guardarListasArr(listas);
    } catch (e) { borrarLocal(claveDatosLocal(id)); throw e; }
    return { id, name: nombreLimpio, total: contarElementosLista(items), series: items.filter((i) => !i.isGroup).length, grupos, duplicadas, invalidas };
  }

  function exportarListaLocal(id) {
    const lista = obtenerListasArr().find((l) => l.id === id && (l.tipo === "local" || l.tipo === "nube"));
    if (!lista) throw new Error("LISTA_NO_ENCONTRADA");
    const d = leerDatosLocal(id);
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    return { nombre: lista.name, series: d.items.map(({ row, ...resto }) => resto) };
  }

  // Exporta cualquier lista guardada sin abrirla: local/nube como
  // EXPORT_LISTA_LOCAL; una hoja (activa o no) se lee con conLista, sin row.
  // Incluye grupos (isGroup/group) también si es la hoja activa.
  async function exportarLista(id) {
    const lista = obtenerListasArr().find((l) => l.id === id);
    if (!lista) throw new Error("LISTA_NO_ENCONTRADA");
    if (lista.tipo === "local" || lista.tipo === "nube") return exportarListaLocal(id);
    const series = await conLista(id, () => obtenerListaCompleta());
    return { nombre: lista.name, series: series.map(({ row, ...resto }) => resto) };
  }

  // Opera contra la lista indicada SIN tocar localStorage: la configuración
  // temporal vive en memoria y se restaura al salir. Debe llamarse dentro
  // de la cola global (handle/background), que es quien serializa.
  // Contenido mínimo de todas las listas para Descubrir (nombres como los
  // tiene el usuario, duplicados y selector de destino). Local/nube sale
  // del dispositivo; Sheets se lee sin cambiar la lista activa.
  async function listasConContenido() {
    const listas = obtenerListasParaUI();
    const salida = [];
    for (const l of listas) {
      let series = [], error = false;
      try {
        if (l.tipo === "local" || l.tipo === "nube") {
          const d = leerDatosLocal(l.id);
          if (d.corrupto) error = true; else series = d.items;
        } else {
          series = await conLista(l.id, () => obtenerListaCompleta({ sinSync: true }));
        }
      } catch (e) { series = []; error = true; }
      const limpias = (series || []).filter((a) => a && typeof a.title === "string").map((a) => ({
        title: a.title, url: a.url || "", status: a.status || "", genre: a.genre || "",
        score: a.score || "", isGroup: a.isGroup === true, group: a.group || "",
        lastEpisodeUrl: a.lastEpisodeUrl || "",
        ...(Number.isFinite(Number(a.capitulo)) && Number(a.capitulo) > 0 ? { capitulo: Number(a.capitulo) } : {}),
        ...(Number.isInteger(a.anilistId) ? { anilistId: a.anilistId } : {}),
        ...(a.tipo ? { tipo: a.tipo } : {}), ...(a.format ? { format: a.format } : {}),
      }));
      salida.push({
        id: l.id, name: l.name || "Mi lista", tipo: l.tipo || "hoja",
        activa: !!l.activa, origen: l.tipo === "nube" ? "nube" : l.tipo === "local" ? "local" : "hoja", total: limpias.filter((a) => !a.isGroup).length, series: limpias,
        ...(error ? { error: true } : {}),
      });
    }
    return salida;
  }

  async function conLista(listaId, fn) {
    if (!listaId || listaId === idListaActiva()) return fn();
    const lista = obtenerListasArr().find((l) => l.id === listaId);
    if (!lista) throw new Error("LISTA_NO_ENCONTRADA");
    const previo = { spreadsheetId, gidConfig, gid, gridFilas, gridColumnas, cachedSheetName, listaLocalId, configTemporal };
    try {
      configTemporal = configDeLista(lista);
      resetConfig();
      configTemporal = configDeLista(lista);
      return await fn();
    } finally {
      ({ spreadsheetId, gidConfig, gid, gridFilas, gridColumnas, cachedSheetName, listaLocalId, configTemporal } = previo);
    }
  }

  // Alta completa (mover/importar/Descubrir/deshacer). Deduplica por AniList
  // ID, URL normalizada y título normalizado. El id va en url/siteUrl si no
  // hay otra URL; en local/nube además se guarda como anilistId (aditivo).
  // En Sheets, si la URL es de otro sitio, el id no cabe sin romper el
  // formato A:L: se avisa en la respuesta (avisos) en vez de perderlo en silencio.
  // Columnas que gestiona la app en la hoja: A género, C nota, D título,
  // F estado, J portada, K último capítulo, L grupo. B, E, G, H, I y M en
  // adelante son del usuario: ni el alta ni el borrado las tocan (antes el
  // alta escribía A:L entero y el borrado de mover eliminaba la fila
  // completa con deleteDimension, columnas ajenas incluidas).
  const COLUMNAS_GESTIONADAS = [0, 2, 3, 5, 9, 10, 11];
  async function escribirCeldasGestionadas(fila, celdas) {
    const requests = COLUMNAS_GESTIONADAS.map((col) => {
      const celda = celdas[col] || { userEnteredValue: { stringValue: "" } };
      const fields = ["userEnteredValue"];
      if (col === 3) fields.push("textFormatRuns");
      if (celda.userEnteredFormat?.numberFormat) fields.push("userEnteredFormat.numberFormat");
      return { updateCells: {
        range: { sheetId: gid, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: col, endColumnIndex: col + 1 },
        rows: [{ values: [celda] }], fields: fields.join(","),
      } };
    });
    await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
  }

  async function agregarSerieCompleta(s) {
    const title = String(s?.title ?? "").trim();
    if (!title) throw new Error("FALTA_TITULO");
    const anilistId = extraerAnilistId(s);
    const serie = aplicarEstadoCapituloEntrada({
      ...s, title,
      url: String(s.url ?? s.siteUrl ?? "").trim() || (anilistId ? `https://anilist.co/anime/${anilistId}` : ""),
      ...(anilistId ? { anilistId } : {}),
    });
    const esLocal = await esListaLocal();
    if (!esLocal) {
      const estadoCfg = configTemporal ? { config: configTemporal } : leerConfigGuardada();
      if (!estadoCfg.config?.spreadsheetId) throw new Error("SIN_LISTA: configura primero tu lista en Anime");
    }
    validarSerieEntrada(serie, { nube: esLocal && !!listaNube(listaLocalId) });
    if (esLocal) return agregarSerieLocal(serie);
    const existentes = await obtenerListaCompleta();
    if (buscarDuplicadoEnItems(existentes, serie)) throw new Error("YA_EXISTE");
    const sheetName = await getSheetName();
    // Deshacer: la fila original solo se reutiliza si su título sigue vacío
    // (nadie la ocupó entre medias); si no, alta normal al final.
    let fila = null;
    const pos = posicionEntradaSerie(serie);
    if (pos?.fila && !existentes.some((a) => Number(a.row) === pos.fila)) {
      try {
        const data = await sheetsFetch(`?ranges=${encodeURIComponent(rango(sheetName, `D${pos.fila}:D${pos.fila}`))}&fields=sheets.data.rowData.values(formattedValue)`);
        if (!(data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.formattedValue || "").trim()) fila = pos.fila;
      } catch (e) { fila = null; } // sin poder comprobar, no se escribe sobre una fila ajena
    }
    if (!fila) fila = await siguienteFilaLibre(sheetName);
    const num = parseFloat(String(serie.score ?? "").replace(",", "."));
    const grupo = String(serie.group ?? "").trim() || (serie.isGroup ? title : "");
    await escribirCeldasGestionadas(fila, {
      0: { userEnteredValue: { stringValue: String(serie.genre ?? "") } },
      2: Number.isFinite(num) && num > 0
        ? { userEnteredValue: { numberValue: num }, userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.0" } } }
        : { userEnteredValue: { stringValue: "" } },
      3: serie.url && !String(serie.url).startsWith("group:")
        ? { userEnteredValue: { stringValue: title }, textFormatRuns: [{ startIndex: 0, format: { link: { uri: String(serie.url) } } }] }
        : { userEnteredValue: { stringValue: title }, textFormatRuns: [] },
      5: { userEnteredValue: { stringValue: String(serie.status ?? "") } },
      9: serie.cover ? { userEnteredValue: { formulaValue: formulaImagen(serie.cover) } } : { userEnteredValue: { stringValue: "" } },
      10: { userEnteredValue: { stringValue: String(serie.lastEpisodeUrl ?? "") } },
      11: { userEnteredValue: { stringValue: grupo } },
    });
    if (serie.cover) precachearImagen(serie.cover);
    const avisos = [];
    if (anilistId && extraerAnilistId({ url: serie.url }) !== anilistId) avisos.push("ANILIST_ID_NO_GUARDADO_EN_SHEETS");
    if (serie.groupId && !serie.isGroup) avisos.push("GROUP_ID_NO_GUARDADO_EN_SHEETS");
    if (Number(serie.capitulo) > 0 && !String(serie.lastEpisodeUrl || "").trim()) avisos.push("CAPITULO_NO_GUARDADO_EN_SHEETS");
    return avisos.length ? { row: fila, avisos } : fila;
  }

  // Borrar una serie (local/nube/Sheets). En Sheets NO se elimina la fila:
  // se verifica la identidad (título y, si viene, URL de esa fila exacta) y
  // se limpian solo las columnas gestionadas. Así no se pisan columnas
  // ajenas (B, E, G, H, I, M+), las filas de debajo no cambian de número y
  // deshacer puede restaurar la serie en su fila original. Sin título que
  // verificar no se borra nada en la hoja.
  async function eliminarSerie(row, title, url = "") {
    if (await esListaLocal()) return eliminarSerieLocal(row, { title, url });
    const n = Number(row);
    if (!Number.isInteger(n) || n < 2) throw new Error("FILA_NO_ENCONTRADA");
    if (!String(title || "").trim()) throw new Error("FILA_CAMBIADA");
    const sheetName = await getSheetName();
    await verificarFilaHoja(sheetName, n, { title, url });
    await escribirCeldasGestionadas(n, {
      3: { userEnteredValue: { stringValue: "" }, textFormatRuns: [] },
    });
  }

  function idGrupoNuevo() {
    return "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  // Nombre de grupo ocupado: otro grupo con ese título O cualquier serie
  // cuyo campo grupo ya sea ese nombre (grupo huérfano/duplicado).
  function nombreGrupoOcupado(items, nombre, filaPropia = null) {
    const n = normalizarTituloComparable(nombre);
    return (items || []).some((a) => Number(a.row) !== Number(filaPropia)
      && ((a.isGroup && normalizarTituloComparable(a.title) === n)
        || (!a.isGroup && normalizarTituloComparable(a.group) === n && Number(a.row) !== Number(filaPropia))));
  }

  async function crearGrupo(nombre, filas, datos = {}) {
    const n = String(nombre || "").trim();
    const rows = [...new Set((filas || []).map(Number).filter(x => Number.isInteger(x) && x >= 2))];
    if (!n) throw new Error("FALTA_NOMBRE_GRUPO");
    if (rows.length < 2) throw new Error("GRUPO_REQUIERE_DOS");
    if (await esListaLocal()) {
      const d = leerDatosLocal();
      const miembros = d.items.filter(it => rows.includes(Number(it.row)));
      if (miembros.length !== rows.length) throw new Error("FILA_NO_ENCONTRADA");
      if (miembros.some(it => it.isGroup)) throw new Error("NO_SE_PUEDE_AGRUPAR_GRUPO");
      if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
      if (nombreGrupoOcupado(d.items, n)) throw new Error("NOMBRE_GRUPO_EXISTE");
      const gid = idGrupoNuevo();
      const grupo = {
        row: d.siguiente++, genre: String(datos.genre || miembros.flatMap(x => String(x.genre || "").split(",").map(s => s.trim()).filter(Boolean)).filter(Boolean).join(", ")).trim(),
        score: notaLocal(datos.score), title: n, url: `group:${gid}`, status: "", cover: String(datos.cover || miembros.find(x => x.cover)?.cover || "").trim(),
        lastEpisodeUrl: "", group: n, isGroup: true, groupId: gid
      };
      miembros.forEach(it => { it.group = n; });
      d.items.push(grupo);
      guardarDatosLocal(d);
      return grupo;
    }

    const sheetName = await getSheetName();
    const lista = await obtenerListaCompleta();
    const miembros = lista.filter(it => rows.includes(Number(it.row)));
    if (miembros.length !== rows.length) throw new Error("FILA_NO_ENCONTRADA");
    if (miembros.some(it => it.isGroup)) throw new Error("NO_SE_PUEDE_AGRUPAR_GRUPO");
    if (nombreGrupoOcupado(lista, n)) throw new Error("NOMBRE_GRUPO_EXISTE");
    const fila = await siguienteFilaLibre(sheetName);
    const groupId = idGrupoNuevo();
    const num = parseFloat(String(datos.score ?? "").replace(",", "."));
    const genero = String(datos.genre || miembros.flatMap(x => String(x.genre || "").split(",").map(s => s.trim()).filter(Boolean)).filter(Boolean).join(", ")).trim();
    const cover = String(datos.cover || miembros.find(x => x.cover)?.cover || "").trim();
    const valores = new Array(12).fill(null).map(() => ({}));
    valores[0] = genero ? { userEnteredValue: { stringValue: genero } } : {};
    valores[2] = Number.isFinite(num) && num > 0 ? { userEnteredValue: { numberValue: num }, userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.0" } } } : {};
    valores[3] = { userEnteredValue: { stringValue: n } };
    valores[5] = { userEnteredValue: { stringValue: "" } };
    if (cover) valores[9] = { userEnteredValue: { formulaValue: formulaImagen(cover) } };
    valores[11] = { userEnteredValue: { stringValue: n } };
    if (gridColumnas !== null && gridColumnas < 12) {
      await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ appendDimension: {
        sheetId: gid, dimension: "COLUMNS", length: 12 - gridColumnas
      }}] }) });
      gridColumnas = 12;
    }
    const requests = [{
      updateCells: {
        range: { sheetId: gid, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: 0, endColumnIndex: 12 },
        rows: [{ values: valores }],
        fields: "userEnteredValue,textFormatRuns,userEnteredFormat.numberFormat"
      }
    }];
    for (const row of rows) {
      requests.push({ updateCells: {
        range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 11, endColumnIndex: 12 },
        rows: [{ values: [{ userEnteredValue: { stringValue: n } }] }],
        fields: "userEnteredValue"
      }});
    }
    await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
    if (cover) precachearImagen(cover);
    return { row: fila, title: n, url: `group:${groupId}`, status: "", genre: genero, score: Number.isFinite(num) && num > 0 ? num.toFixed(1) : "", cover, lastEpisodeUrl: "", group: n, isGroup: true, groupId: gid };
  }

  async function actualizarGrupo(row, cambios = {}) {
    const lista = await obtenerListaCompleta();
    const grupo = lista.find(a => Number(a.row) === Number(row) && a.isGroup);
    if (!grupo) throw new Error("GRUPO_NO_ENCONTRADO");
    const nombreAnterior = grupo.title;
    const nombreNuevo = cambios.title !== undefined ? String(cambios.title || "").trim() : nombreAnterior;
    if (!nombreNuevo) throw new Error("FALTA_NOMBRE_GRUPO");
    if (normalizarTituloComparable(nombreNuevo) !== normalizarTituloComparable(nombreAnterior)
      && nombreGrupoOcupado(lista, nombreNuevo, row)) {
      throw new Error("NOMBRE_GRUPO_EXISTE");
    }
    if (cambios.cover !== undefined && String(cambios.cover || "").trim() && urlHttpSeguraApi(cambios.cover) === null) throw new Error("URL_INVALIDA:cover");
    if (await esListaLocal()) {
      const d = leerDatosLocal();
      const g = d.items.find(a => Number(a.row) === Number(row) && a.isGroup);
      if (!g) throw new Error("GRUPO_NO_ENCONTRADO");
      if (cambios.title !== undefined) g.title = g.group = nombreNuevo;
      if (cambios.score !== undefined) g.score = notaLocal(cambios.score);
      if (cambios.genre !== undefined) g.genre = String(cambios.genre || "").trim();
      if (cambios.cover !== undefined) { g.cover = String(cambios.cover || "").trim(); if (g.cover) precachearImagen(g.cover); }
      d.items.filter(a => !a.isGroup && String(a.group || "") === nombreAnterior).forEach(a => { a.group = nombreNuevo; });
      guardarDatosLocal(d);
      return true;
    }
    await getSheetName();
    const miembros = lista.filter(a => !a.isGroup && String(a.group || "") === nombreAnterior);
    const requests = [];
    if (cambios.title !== undefined) requests.push({ updateCells: {
      range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 3, endColumnIndex: 4 },
      rows: [{ values: [{ userEnteredValue: { stringValue: nombreNuevo } }] }], fields: "userEnteredValue"
    }});
    if (cambios.score !== undefined) {
      const num = parseFloat(String(cambios.score ?? "").replace(",", "."));
      const scoreCell = Number.isFinite(num) && num > 0
        ? { userEnteredValue: { numberValue: num }, userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.0" } } }
        : { userEnteredValue: { stringValue: "" }, userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.0" } } };
      requests.push({
        updateCells: {
          range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 2, endColumnIndex: 3 },
          rows: [{ values: [scoreCell] }],
          fields: "userEnteredValue,userEnteredFormat.numberFormat"
        }
      });
    }
    if (cambios.genre !== undefined) {
      requests.push({
        updateCells: {
          range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 0, endColumnIndex: 1 },
          rows: [{ values: [{ userEnteredValue: { stringValue: String(cambios.genre || "") } }] }],
          fields: "userEnteredValue"
        }
      });
    }
    if (cambios.cover !== undefined) {
      const cover = String(cambios.cover || "");
      const coverCell = cover
        ? { userEnteredValue: { formulaValue: formulaImagen(cover) } }
        : { userEnteredValue: { stringValue: "" } };
      requests.push({
        updateCells: {
          range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 9, endColumnIndex: 10 },
          rows: [{ values: [coverCell] }],
          fields: "userEnteredValue"
        }
      });
    }
    if (cambios.title !== undefined) {
      // La fila del grupo lleva su propio nombre también en L: sin esto, al
      // recargar dejaba de reconocerse como grupo (título != L).
      requests.push({ updateCells: {
        range: { sheetId: gid, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 11, endColumnIndex: 12 },
        rows: [{ values: [{ userEnteredValue: { stringValue: nombreNuevo } }] }],
        fields: "userEnteredValue"
      }});
    }
    if (cambios.title !== undefined || miembros.length) {
      const val = nombreNuevo;
      for (const m of miembros) requests.push({ updateCells: {
        range: { sheetId: gid, startRowIndex: m.row - 1, endRowIndex: m.row, startColumnIndex: 11, endColumnIndex: 12 },
        rows: [{ values: [{ userEnteredValue: { stringValue: val } }] }],
        fields: "userEnteredValue"
      }});
    }
    const sheetNameGrupo = await getSheetName();
    await verificarFilasHoja(sheetNameGrupo, [grupo, ...miembros]);
    for (let i = 0; i < requests.length; i += 200) {
      await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: requests.slice(i, i + 200) }) });
    }
    if (cambios.cover) precachearImagen(cambios.cover);
    return true;
  }

  async function establecerMiembrosGrupo(row, filas) {
    const lista = await obtenerListaCompleta();
    const grupo = lista.find(a => Number(a.row) === Number(row) && a.isGroup);
    if (!grupo) throw new Error("GRUPO_NO_ENCONTRADO");
    const rows = new Set((filas || []).map(Number).filter(x => Number.isInteger(x) && x >= 2));
    for (const r of rows) {
      const it = lista.find((a) => Number(a.row) === r);
      if (!it) throw new Error("FILA_NO_ENCONTRADA");
      if (it.isGroup) throw new Error("NO_SE_PUEDE_AGRUPAR_GRUPO");
    }
    const miembrosActuales = lista.filter(a => !a.isGroup && String(a.group || "") === String(grupo.title || ""));
    if (await esListaLocal()) {
      const d = leerDatosLocal();
      const g = d.items.find(a => Number(a.row) === Number(row) && a.isGroup);
      if (!g) throw new Error("GRUPO_NO_ENCONTRADO");
      d.items.forEach(a => {
        if (a.isGroup) return;
        if (Number(a.row) === Number(row)) return;
        if (rows.has(Number(a.row))) a.group = g.title;
        else if (String(a.group || "") === String(g.title || "")) a.group = "";
      });
      if (!d.items.some(a => !a.isGroup && String(a.group || "") === String(g.title || ""))) {
        d.items = d.items.filter(a => Number(a.row) !== Number(row));
      }
      guardarDatosLocal(d);
      return true;
    }
    await getSheetName();
    const afectados = new Map();
    miembrosActuales.forEach(a => afectados.set(Number(a.row), ""));
    rows.forEach(r => afectados.set(r, grupo.title));
    const requests = [];
    for (const [r, value] of afectados) {
      if (r === Number(row)) continue;
      requests.push({ updateCells: {
        range: { sheetId: gid, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 11, endColumnIndex: 12 },
        rows: [{ values: [{ userEnteredValue: { stringValue: value } }] }],
        fields: "userEnteredValue"
      }});
    }
    if (!rows.size) {
      requests.push({ deleteDimension: { range: { sheetId: gid, dimension: "ROWS", startIndex: Number(row) - 1, endIndex: Number(row) } } });
    }
    const sheetNameMiembros = await getSheetName();
    await verificarFilasHoja(sheetNameMiembros, lista.filter((a) => Number(a.row) === Number(row) || rows.has(Number(a.row)) || miembrosActuales.includes(a)));
    for (let i = 0; i < requests.length; i += 200) {
      await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: requests.slice(i, i + 200) }) });
    }
    return true;
  }

  async function desagruparGrupo(row) {
    const lista = await obtenerListaCompleta();
    const grupo = lista.find(a => Number(a.row) === Number(row) && a.isGroup);
    if (!grupo) throw new Error("GRUPO_NO_ENCONTRADO");
    const miembros = lista.filter(a => !a.isGroup && String(a.group || "") === String(grupo.title || ""));
    if (await esListaLocal()) {
      const d = leerDatosLocal();
      d.items.filter(a => !a.isGroup && String(a.group || "") === String(grupo.title || "")).forEach(a => { a.group = ""; });
      d.items = d.items.filter(a => Number(a.row) !== Number(row));
      guardarDatosLocal(d);
      return true;
    }
    await getSheetName();
    const requests = miembros.map(m => ({ updateCells: {
      range: { sheetId: gid, startRowIndex: m.row - 1, endRowIndex: m.row, startColumnIndex: 11, endColumnIndex: 12 },
      rows: [{ values: [{ userEnteredValue: { stringValue: "" } }] }],
      fields: "userEnteredValue"
    }}));
    requests.push({ deleteDimension: { range: { sheetId: gid, dimension: "ROWS", startIndex: Number(row) - 1, endIndex: Number(row) } } });
    const sheetNameDes = await getSheetName();
    await verificarFilasHoja(sheetNameDes, [grupo, ...miembros]);
    for (let i = 0; i < requests.length; i += 200) {
      await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: requests.slice(i, i + 200) }) });
    }
    return true;
  }

  function verificarEsperadoLocal(it, esperado) {
    if (!esperado) return;
    if (esperado.title && normalizarTituloComparable(it.title) !== normalizarTituloComparable(esperado.title)) throw new Error("FILA_CAMBIADA");
    if (esperado.url && normalizarUrlComparable(it.url) !== normalizarUrlComparable(esperado.url)) throw new Error("FILA_CAMBIADA");
  }
  function buscarItemLocal(items, url, titulo) {
    return buscarDuplicadoEnItems(items, { url, title: titulo });
  }

  function anadirItemLocal(d, { title, url, score, cover, episodeUrl, status, group, isGroup, anilistId, groupId }) {
    const it = { row: d.siguiente++, genre: "", score: notaLocal(score), title: String(title || "").trim(), url: url || "",
      status: status ?? ESTADO_VIENDO, cover: cover || "", lastEpisodeUrl: episodeUrl || "", group: String(group || "").trim(), isGroup: !!isGroup,
      ...(anilistId ? { anilistId } : {}), ...(groupId ? { groupId } : {}) };
    d.items.push(it);
    return it;
  }

  function actualizarCampoLocal(row, campo, valor, esperado = null) {
    if (COLUMNAS_EDITABLES[campo] === undefined) throw new Error("Campo desconocido: " + campo);
    if (["cover", "lastEpisodeUrl"].includes(campo) && String(valor ?? "").trim() && urlHttpSeguraApi(valor) === null) throw new Error("URL_INVALIDA:" + campo);
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    const it = d.items.find((i) => i.row === Number(row));
    if (!it) throw new Error("FILA_NO_ENCONTRADA");
    verificarEsperadoLocal(it, esperado);
    if (campo === "score") it.score = notaLocal(valor);
    else if (campo === "cover") { it.cover = String(valor || ""); if (it.cover) precachearImagen(it.cover); }
    else if (campo === "group" && it.isGroup) { it.group = String(valor ?? ""); }
    else it[campo] = String(valor ?? "");
    guardarDatosLocal(d);
  }

  function actualizarGenerosLoteLocal(cambios, esperados = null) {
    if (!Array.isArray(cambios) || !cambios.length) return;
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    const porFila = new Map(d.items.map((i) => [i.row, i]));
    for (const c of cambios) {
      const it = porFila.get(Number(c.row));
      if (!it) throw new Error("FILA_NO_ENCONTRADA");
      verificarEsperadoLocal(it, esperados?.find((e) => Number(e.row) === Number(c.row)) || c);
    }
    for (const c of cambios) porFila.get(Number(c.row)).genre = String(c.valor ?? "");
    guardarDatosLocal(d);
  }

  function actualizarTituloUrlLocal(row, title, url, esperado = null) {
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    const it = d.items.find((i) => i.row === Number(row));
    if (!it) throw new Error("FILA_NO_ENCONTRADA");
    verificarEsperadoLocal(it, esperado);
    it.title = String(title || "").trim() || it.title;
    it.url = String(url || "").trim();
    const anilistId = extraerAnilistId(it);
    if (anilistId) it.anilistId = anilistId; else delete it.anilistId;
    guardarDatosLocal(d);
  }

  async function agregarSerieLocal(datos) {
    if (!(await esListaLocal())) throw new Error("NO_ES_LISTA_LOCAL");
    const title = String(datos?.title ?? "").trim();
    if (!title) throw new Error("FALTA_TITULO");
    const anilistId = extraerAnilistId(datos);
    const serie = aplicarEstadoCapituloEntrada({ ...datos, title, url: String(datos.url ?? datos.siteUrl ?? "").trim() || (anilistId ? `https://anilist.co/anime/${anilistId}` : ""), ...(anilistId ? { anilistId } : {}) });
    validarSerieEntrada(serie, { nube: !!listaNube(listaLocalId) });
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    if (buscarDuplicadoEnItems(d.items, serie)) throw new Error("YA_EXISTE");
    // Deshacer: vuelve a su índice (vecinos mandan) y a su fila si está
    // libre; sin posición, al final con fila nueva, como siempre.
    const pos = posicionEntradaSerie(serie);
    const fila = pos?.fila && !d.items.some((i) => i.row === pos.fila) ? pos.fila : d.siguiente;
    const it = itemLocal(serie, fila);
    d.siguiente = Math.max(d.siguiente, fila + 1);
    d.items.splice(indiceInsercionLocal(d.items, pos), 0, it);
    guardarDatosLocal(d);
    if (it.cover) precachearImagen(it.cover);
    return it.row;
  }

  async function eliminarSerieLocal(row, esperado = null) {
    if (!(await esListaLocal())) throw new Error("NO_ES_LISTA_LOCAL");
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    const it = d.items.find((i) => i.row === Number(row));
    if (!it) throw new Error("FILA_NO_ENCONTRADA");
    verificarEsperadoLocal(it, esperado);
    d.items = d.items.filter((i) => i.row !== Number(row));
    guardarDatosLocal(d);
  }

  // Serie nueva desde un enlace de AnimeAV1 (equivale a escribirAnimeNuevo, contra la lista local)
  function escribirAnimeNuevoLocal({ title, url, cover, episodeUrl }) {
    const d = leerDatosLocal();
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
    if (buscarDuplicadoEnItems(d.items, { title, url })) throw new Error("YA_EXISTE");
    const it = anadirItemLocal(d, { title, url, cover, episodeUrl });
    guardarDatosLocal(d);
    if (cover) precachearImagen(cover);
    return { row: it.row, title, url, cover: cover || "", status: ESTADO_VIENDO };
  }

  async function rellenarPortadasLocal() {
    const hallazgos = []; let sinImagen = 0;
    for (const it of leerDatosLocal().items) {
      if (it.cover || !it.url) continue;
      try {
        const img = extraerPortadaDesdeHtml(await (await fetch(it.url)).text());
        if (!img) { sinImagen++; continue; }
        hallazgos.push([it.row, img, it.title, it.url]); precachearImagen(img);
      } catch (e) { sinImagen++; }
    }
    if (hallazgos.length) { // se vuelve a leer: durante las descargas la lista pudo cambiar
      const d = leerDatosLocal();
      if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
      for (const [row, img, title, url] of hallazgos) { const it = d.items.find((i) => i.row === row); if (it && !it.cover && it.title === title && it.url === url) it.cover = img; }
      guardarDatosLocal(d);
    }
    return { encontradas: hallazgos.length, sinImagen };
  }

  async function migrarAnimeFlvLocal() {
    const cambios = []; let migradas = 0, portadasFlv = 0, sinCambios = 0;
    for (const it of leerDatosLocal().items) {
      if (!it.url.includes("animeflv")) continue;
      const encontrado = await buscarEnAnimeAV1(it.title);
      if (encontrado) {
        const c = { row: it.row, url: encontrado.url, title: it.title, urlAnterior: it.url };
        if (!it.cover) { const img = extraerPortadaDesdeHtml(encontrado.html); if (img) { c.cover = img; precachearImagen(img); } }
        cambios.push(c); migradas++;
      } else if (!it.cover) {
        try {
          const img = extraerPortadaAnimeFlv(await (await fetch(it.url)).text());
          if (img) { cambios.push({ row: it.row, cover: img, title: it.title, urlAnterior: it.url }); precachearImagen(img); portadasFlv++; } else sinCambios++;
        } catch (e) { sinCambios++; }
      } else sinCambios++;
    }
    if (cambios.length) {
      const d = leerDatosLocal();
      if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + listaLocalId);
      for (const c of cambios) { const it = d.items.find((i) => i.row === c.row); if (!it || it.title !== c.title || it.url !== c.urlAnterior) continue; if (c.url) it.url = c.url; if (c.cover && !it.cover) it.cover = c.cover; }
      guardarDatosLocal(d);
    }
    return { migradas, portadasFlv, sinCambios };
  }

  // Mayor número de capítulo que aparece en la ficha de la serie (enlaces .../media/<slug>/<n>) y si la serie está en
  // emisión o terminada. null = no se pudo saber (sin conexión, o la ficha no lista capítulos): el popup actúa como si existiera.
  // ¿La serie está en emisión o ya ha terminado? Se lee de la ficha (texto visible). Solo se aceptan líneas que
  // sean exactamente una insignia («Finalizado», «En emisión»…) o «Estado: …», para no confundir una palabra suelta
  // de una sinopsis o de un menú de filtros. null = no se sabe (entonces no se propone nada).
  const RE_SERIE_FIN = /^(finalizad[oa]s?|terminad[oa]s?|completad[oa]s?|concluid[oa]s?|finished(?: airing)?|completed|ended)$/i;
  const RE_SERIE_EMISION = /^(en emisi[oó]n|emiti[eé]ndose|emitiendo|en curso|en publicaci[oó]n|currently airing|airing|ongoing|releasing|pr[oó]ximamente|upcoming|not yet aired|por estrenar)$/i;
  function clasificarEmision(t) {
    t = String(t || "").replace(/^[^\p{L}]+/u, "").replace(/[.:!]+$/, "").trim(); // sin iconos/símbolos delante ni puntuación al final
    if (RE_SERIE_FIN.test(t)) return "terminada";
    if (RE_SERIE_EMISION.test(t)) return "emision";
    return null;
  }
  function estadoEmisionDeHtml(html) {
    const limpio = String(html || "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|select|nav|footer|noscript|template)\b[\s\S]*?<\/\1>/gi, "");
    const lineas = limpio.replace(/<[^>]*>/g, "\n").replace(/&nbsp;/g, " ").split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      const m = l.match(/^(?:estado|status|emisi[oó]n)\s*:\s*(.+)$/i);
      if (m) { const c = clasificarEmision(m[1]); if (c) return c; }
      if (/^(?:estado|status)\s*:?$/i.test(l) && lineas[i + 1]) { const c = clasificarEmision(lineas[i + 1]); if (c) return c; }
      if (l.length <= 24) { const c = clasificarEmision(l); if (c) return c; } // insignia suelta
    }
    // Respaldo: datos incrustados en la página (status:"Finalizado"…). Solo vale si todos coinciden.
    const claves = new Set();
    for (const m of String(html || "").matchAll(/["']?\b(?:status|estado)["']?\s*:\s*["']([^"']{3,24})["']/gi)) { const c = clasificarEmision(m[1]); if (c) claves.add(c); }
    return claves.size === 1 ? [...claves][0] : null;
  }

  // error: null = ficha leída con capítulos; "sin-capitulos" = la ficha carga pero no lista ninguno (max null,
  // no se inventa); "http" = el proxy/AnimeAV1 respondió con error; "red" = sin conexión o timeout (8 s).
  async function infoCapitulos(slug) {
    if (!/^[a-z0-9-]+$/i.test(slug || "")) return { max: null, emision: null, error: "sin-capitulos" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const r = await fetch(`${WORKER_URL}/leer?url=${encodeURIComponent("https://animeav1.com/media/" + slug)}`, { signal: ctl.signal });
      const upstream = Number(r.headers.get("X-Proxy-Upstream-Status") || 0);
      if (!r.ok || (upstream && upstream >= 400)) return { max: null, emision: null, error: "http" };
      const html = await r.text();
      let max = 0;
      for (const m of html.matchAll(new RegExp(`/media/${slug}/(\\d+)(?!\\d)`, "gi"))) max = Math.max(max, parseInt(m[1], 10));
      return { max: max > 0 ? max : null, emision: estadoEmisionDeHtml(html), error: max > 0 ? null : "sin-capitulos" };
    } catch (e) { return { max: null, emision: null, error: "red" }; }
    finally { clearTimeout(timer); }
  }
  async function capituloMaximo(slug) { return (await infoCapitulos(slug))?.max ?? null; }

  async function resolverSecuela({ decision, slug, existingUrl, existingTitle, nuevaFila }) {
    if (decision === "misma") {
      const lista = await obtenerListaCompleta();
      const anime = filaExistente(lista, existingUrl, existingTitle);
      if (!anime) throw new Error("FILA_NO_ENCONTRADA");
      await marcarViendo(anime, ultimoParaSerie(anime, nuevaFila?.episodeUrl, nuevaFila?.url));
      if (slug) {
        await getSheetName(); // asegura spreadsheetId/gid para la clave
        const vinculos = leerVinculos();
        vinculos[claveVinculo(slug)] = { url: existingUrl, title: existingTitle };
        guardarVinculos(vinculos);
      }
      return { title: anime.title, vinculada: true };
    }
    return await escribirAnimeNuevo(nuevaFila);
  }

  // Añade un anime nuevo a partir de su enlace: descarga la página, saca el
  // título y la portada, y crea la fila. Sustituye a la detección automática
  // que hacía la extensión de Chrome al abrir un episodio (no disponible en
  // una PWA normal).
  // --- Otras páginas fuente (BETA) --------------------------------------------------------
  // Las recetas se crean en la extensión y se pegan aquí (IMPORTAR_FUENTES). La PWA no puede abrir las webs ni
  // ejecutar su JavaScript: lee el HTML de la página a través del Worker y aplica los selectores de la receta.
  function leerFuentes() {
    const crudo = localStorage.getItem("fuentes");
    if (!crudo) return [];
    try { const f = JSON.parse(crudo); if (Array.isArray(f)) return f; throw new Error("FUENTES_INVALIDAS"); }
    catch (e) { guardarRespaldoCorrupto("fuentesCorruptas", crudo); return []; }
  }
  function guardarFuentes(f) {
    const crudo = localStorage.getItem("fuentes");
    if (crudo) {
      try { if (!Array.isArray(JSON.parse(crudo))) throw new Error("FUENTES_INVALIDAS"); }
      catch (e) { guardarRespaldoCorrupto("fuentesCorruptas", crudo); throw new Error("DATOS_CORRUPTOS:fuentes"); }
    }
    guardarLocal("fuentes", JSON.stringify(f), false);
  }
  // Capítulos ya confirmados por origen y último escaneo, mismo formato que la extensión:
  // capsConocidos {origen:[rutas]} y capsEscaneos {origen:{total,ultimoEscaneo}}.
  function leerObjetoLocal(clave) {
    try { const v = JSON.parse(localStorage.getItem(clave) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
    catch (e) { return {}; }
  }
  function leerCapsConocidos() { return leerObjetoLocal("capsConocidos"); }
  function leerCapsEscaneos() { return leerObjetoLocal("capsEscaneos"); }
  function diagnosticoDeFuente(f, capsConocidos, capsEscaneos) {
    const rutas = capsConocidos?.[f?.origen];
    const escaneo = capsEscaneos?.[f?.origen];
    return {
      capsConocidos: Array.isArray(rutas) ? rutas.length : 0,
      ultimoEscaneo: escaneo && typeof escaneo === "object" ? (escaneo.ultimoEscaneo ?? null) : null,
    };
  }
  // GET_FUENTES: cada fuente lleva su diagnostico {capsConocidos, ultimoEscaneo} para
  // enseñarlo en Opciones; las recetas guardadas no se tocan.
  function leerFuentesConDiagnostico() {
    const capsConocidos = leerCapsConocidos(), capsEscaneos = leerCapsEscaneos();
    return leerFuentes().map((f) => ({ ...f, diagnostico: diagnosticoDeFuente(f, capsConocidos, capsEscaneos) }));
  }
  function fuenteDeUrl(u) { return leerFuentes().find((f) => f.activa !== false && String(u || "").startsWith(f.origen + "/")) || null; }
  function importarFuentes(texto) {
    let d;
    try { d = JSON.parse(String(texto || "").trim()); } catch (e) { throw new Error("FUENTES_INVALIDAS"); }
    if (!d || d.tipo !== "fuentes" || !Array.isArray(d.fuentes)) throw new Error("FUENTES_INVALIDAS");
    const listas = obtenerListasArr();
    const actuales = leerFuentes();
    let n = 0;
    for (const r of d.fuentes) {
      let origen;
      try { const u = new URL(r.origen); if (!/^https?:$/.test(u.protocol) || /(^|\.)animeav1\.com$/i.test(u.hostname)) continue; origen = u.origin; } catch (e) { continue; }
      if (!r.selectores || typeof r.selectores.titulo !== "string" || !r.selectores.titulo) continue;
      try { new RegExp(r.patron); } catch (e) { continue; }
      const previa = actuales.find((f) => f.origen === origen);
      const porNombre = r.listaNombre ? listas.find((l) => l.name === r.listaNombre) : null;
      const s = r.selectores;
      const receta = {
        id: "fuente-" + origen.replace(/[^a-z0-9]/gi, "_"), nombre: String(r.nombre || origen).slice(0, 60), origen, activa: previa ? previa.activa !== false : true,
        patron: String(r.patron), capitulo: r.capitulo || null, listaId: previa?.listaId || porNombre?.id || "",
        selectores: { titulo: s.titulo, portada: String(s.portada || ""), portadaSerie: String(s.portadaSerie || ""), serie: String(s.serie || "") },
      };
      const i = actuales.findIndex((f) => f.origen === origen);
      if (i >= 0) actuales[i] = receta; else actuales.push(receta);
      n++;
    }
    if (!n) throw new Error("FUENTES_INVALIDAS");
    guardarFuentes(actuales);
    return n;
  }
  function actualizarFuente(id, cambios) {
    const fs = leerFuentes(), f = fs.find((x) => x.id === id);
    if (!f) throw new Error("FUENTE_NO_ENCONTRADA");
    if (cambios.activa !== undefined) f.activa = !!cambios.activa;
    if (cambios.lista !== undefined) f.listaId = String(cambios.lista || "");
    guardarFuentes(fs);
  }
  function borrarFuente(id) { guardarFuentes(leerFuentes().filter((x) => x.id !== id)); }

  async function leerPaginaWorker(url) {
    const r = await fetch(`${WORKER_URL}/leer?url=${encodeURIComponent(url)}`);
    const upstream = Number(r.headers.get("X-Proxy-Upstream-Status") || 0);
    if (!r.ok || (upstream && upstream >= 400)) throw new Error("NO_SE_PUDO_LEER_LA_PAGINA");
    return r.text();
  }
  function datosDePagina(f, url, html, selPortada) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const sel = f.selectores || {};
    const q = (s) => { try { return s ? doc.querySelector(s) : null; } catch (e) { return null; } };
    const abs = (u) => { try { return new URL(u, url).href; } catch (e) { return ""; } };
    const https = (u) => (u && /^http:\/\//i.test(u) ? "https://" + u.slice(7) : u); // una PWA https bloquea imágenes http
    const imagen = (el) => {
      if (!el) return "";
      const im = el.tagName === "IMG" ? el : (el.querySelector && el.querySelector("img"));
      if (!im) return "";
      let s = im.getAttribute("src") || im.getAttribute("data-src") || im.getAttribute("data-lazy-src") || "";
      if (!s || s.startsWith("data:")) s = (im.getAttribute("srcset") || "").split(",")[0].trim().split(" ")[0];
      return s ? https(abs(s)) : "";
    };
    const titulo = (q(sel.titulo)?.textContent || "").replace(/\s+/g, " ").trim();
    const a = q(sel.serie)?.closest?.("a");
    let serieUrl = a && a.getAttribute("href") ? abs(a.getAttribute("href")) : "";
    if (!serieUrl) {
      const u = new URL(url), segs = u.pathname.split("/").filter(Boolean);
      serieUrl = segs.length >= 2 && /^\d+$/.test(segs[segs.length - 1]) ? `${u.origin}/${segs.slice(0, -1).join("/")}/` : url;
    }
    const og = doc.querySelector('meta[property="og:image"]')?.content || "";
    return { titulo, serieUrl: serieUrl.split("#")[0], cover: imagen(q(selPortada ?? sel.portada)), og: og ? https(abs(og)) : "" };
  }
  const slugTitulo = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

  // ¿El HTML descargado del capítulo siguiente es de verdad ese capítulo? true / false / null (no se sabe).
  // Función pura y solo con regex (sin DOMParser), para que la extensión pueda usar exactamente el mismo
  // código. Hace falta porque hay webs (manhwas) que dibujan la lista de capítulos con JavaScript: la ficha
  // no enlaza el siguiente en el HTML, pero el capítulo existe y su página responde 200.
  // Señales fuertes: soft-404 en <title>/H1/og:title -> false; canonical u og:url igual al objetivo -> true,
  // apuntando a la serie, a la home o a otro capítulo del mismo patrón -> false; el número del capítulo en
  // el título/H1/og:title (con palabra de capítulo, o como token suelto en título/H1) -> true.
  // Señales medias (hacen falta dos): texto en el selector de título de la receta, >=3 imágenes de lectura,
  // enlace prev/next (o a n-1/n+1 según el patrón) y enlace a la ficha de la serie. Una sola -> null.
  function analizarHtmlCapituloSiguiente(html, { url, serie, patron, capitulo, selectorTitulo } = {}) {
    const texto = String(html || "");
    const decodificar = (s) => String(s || "")
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return " "; } })
      .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return " "; } })
      .replace(/&nbsp;/gi, " ").replace(/&quot;/gi, '"').replace(/&apos;/gi, "'")
      .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&amp;/gi, "&");
    const sinEtiquetas = (s) => decodificar(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
    const normalizarTexto = (s) => sinEtiquetas(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    // Valor de un atributo dentro de la parte de atributos de una etiqueta (comillas dobles, simples o sin comillas).
    // El (?:^|\s) evita que "src" case dentro de "data-src".
    const atributo = (attrs, nombre) => {
      const m = String(attrs || "").match(new RegExp("(?:^|\\s)" + nombre + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
      return m ? decodificar(m[1] ?? m[2] ?? m[3] ?? "") : "";
    };
    let objetivoUrl = null;
    try { objetivoUrl = new URL(url); } catch (e) {}
    // Clave comparable de una URL: pathname+search, sin barra final (el host y el hash no cuentan).
    const claveUrl = (valor, base) => {
      try {
        const x = new URL(valor, base || url);
        let p = x.pathname;
        try { p = decodeURIComponent(p); } catch (e) {}
        return (p.replace(/\/+$/, "") || "/") + x.search;
      } catch (e) { return ""; }
    };
    const claveObjetivo = objetivoUrl ? claveUrl(objetivoUrl.href) : "";
    const claveSerie = serie ? claveUrl(serie, url) : "";
    // Número de capítulo de una URL: con la ref de la receta ({seg,num} o {q,num}, num cuenta desde el
    // final: -1 = último número de esa parte); sin ref, el último número de la ruta o, si no hay, de la query.
    const numeroDeTexto = (s, ref) => {
      const textoNums = String(s || "");
      const nums = [...textoNums.matchAll(/\d+/g)].map((m, i, arr) => ({
        texto: m[0], inicio: m.index, fin: m.index + m[0].length, indice: i, total: arr.length,
      }));
      if (!nums.length) return null;
      const plausibles = nums.filter((n) => n.texto.length < 9);
      const esParte = (n) => plausibles.length > 1 && n.indice === n.total - 1 && n.fin === textoNums.length &&
        /^0\d$/.test(n.texto) && /[_-]/.test(textoNums[n.inicio - 1] || "");
      if (ref && Number.isFinite(ref.num)) {
        const elegido = nums[nums.length + ref.num];
        // Marca guardada razonable se respeta; si apunta al id largo o a la parte _01, se corrige.
        if (elegido && elegido.texto.length < 9 && !esParte(elegido)) return parseInt(elegido.texto, 10);
      }
      const sinParte = plausibles.filter((n) => !esParte(n));
      const elegido = (sinParte.length ? sinParte : plausibles).at(-1);
      return elegido ? parseInt(elegido.texto, 10) : null;
    };
    const numeroDeUrl = (valor) => {
      let x;
      try { x = new URL(valor, url); } catch (e) { return null; }
      if (capitulo && capitulo.q !== undefined) {
        const v = x.searchParams.get(capitulo.q);
        const n = v === null ? null : numeroDeTexto(v, capitulo);
        if (n !== null) return n;
      } else if (capitulo && capitulo.seg !== undefined) {
        const seg = x.pathname.split("/")[capitulo.seg];
        const n = seg === undefined ? null : numeroDeTexto(seg, capitulo);
        if (n !== null) return n;
      }
      return numeroDeTexto(x.pathname, null) ?? numeroDeTexto(x.search, null);
    };
    const numero = objetivoUrl ? numeroDeUrl(objetivoUrl.href) : null;

    const tituloDoc = sinEtiquetas(texto.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || "");
    const h1s = [...texto.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map((m) => sinEtiquetas(m[1])).filter(Boolean);
    let ogTitulo = "", ogUrl = "", canonical = "";
    for (const m of texto.matchAll(/<link\b([^>]*)>/gi)) {
      if (!canonical && atributo(m[1], "rel").toLowerCase().split(/\s+/).includes("canonical")) canonical = atributo(m[1], "href");
    }
    for (const m of texto.matchAll(/<meta\b([^>]*)>/gi)) {
      const prop = (atributo(m[1], "property") || atributo(m[1], "name")).toLowerCase();
      if (prop === "og:title" && !ogTitulo) ogTitulo = sinEtiquetas(atributo(m[1], "content"));
      if (prop === "og:url" && !ogUrl) ogUrl = atributo(m[1], "content").trim();
    }

    // 1) Soft-404: manda sobre cualquier otra señal. («página no encontrada» entra por «no encontrada».)
    const reSoft404 = /\b404\b|\bnot found\b|\bno encontrad[oa]\b|\bdoes(?: not|n't) exist\b|\bno existe\b/;
    for (const t of [tituloDoc, ...h1s, ogTitulo]) {
      let n = normalizarTexto(t);
      // El capítulo 404 de verdad («Capítulo 404») no es un soft-404.
      if (numero === 404) n = n.replace(/\b(?:capitulo|chapter|episodio|episode|cap|ch)\.?\s*#?\s*404\b/g, " ").replace(/#\s*404\b/g, " ");
      if (reSoft404.test(n)) return false;
    }

    // 2) Canonical (primero) u og:url: igual al objetivo -> existe; a la serie, la home u otro capítulo
    // del mismo patrón (distinto número) -> no existe. A otra cosa (p. ej. una variante AMP) no decide.
    let rePatron = null;
    try { if (patron) rePatron = new RegExp(patron); } catch (e) {}
    for (const candidata of [canonical, ogUrl]) {
      if (!candidata || !claveObjetivo) continue;
      const clave = claveUrl(candidata, url);
      if (!clave) continue;
      if (clave === claveObjetivo) return true;
      const ruta = clave.split("?")[0];
      if (claveSerie && (clave === claveSerie || (!claveSerie.includes("?") && ruta === claveSerie.split("?")[0]))) return false;
      if (ruta === "/") return false; // home
      if (rePatron && numero !== null) {
        let x;
        try { x = new URL(candidata, url); } catch (e) { continue; }
        if (rePatron.test(x.pathname)) {
          const n = numeroDeUrl(x.href);
          if (n !== null && n !== numero) return false;
        }
      }
    }

    // 3) El número del capítulo en el título: con palabra de capítulo (título/H1/og:title) o como token
    // independiente (solo título/H1). Se admiten ceros a la izquierda; un decimal (5.5) no es el 5.
    if (numero !== null) {
      const numRe = "0*" + numero + "(?!\\d)(?![.,]\\d)";
      const rePalabra = new RegExp("\\b(?:capitulo|chapter|episodio|episode|cap|ch)\\.?\\s*[:#\\-]?\\s*" + numRe);
      const reAlmohadilla = new RegExp("#\\s*" + numRe);
      for (const t of [tituloDoc, ...h1s, ogTitulo]) {
        const n = normalizarTexto(t);
        if (rePalabra.test(n) || reAlmohadilla.test(n)) return true;
      }
      const reToken = new RegExp("(?<![\\p{L}\\d.,])" + numRe + "(?![\\p{L}\\d])", "u");
      for (const t of [tituloDoc, ...h1s]) if (reToken.test(normalizarTexto(t))) return true;
    }

    // 3b) Cáscara SPA: el HTML crudo/JSON embebido puede nombrar el capítulo aunque
    // el DOM aún diga «Cargando contenido...». Frase de capítulo con el número
    // objetivo en el crudo confirma, salvo que su contexto sea de error (soft-404
    // de título/H1 ya descartó antes). URL objetivo escapada e imágenes en JSON
    // cuentan como señales medias.
    let senalesCrudas = 0, imagenesCrudas = false;
    {
      const crudo = decodificar(texto)
        .replace(/\\\//g, "/").replace(/\\u002[fF]/g, "/").replace(/\\u00([0-9a-f]{2})/gi,
          (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return " "; } })
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (numero !== null) {
        const reFrase = new RegExp("\\b(?:capitulo|chapter|episodio|episode|cap|ch)\\.?\\s*[:#\\-]?\\s*0*" + numero + "(?!\\d)(?![.,]\\d)", "g");
        for (const m of crudo.matchAll(reFrase)) {
          const contexto = crudo.slice(Math.max(0, m.index - 100), m.index + m[0].length + 100);
          if (!/\b404\b|not found|no encontrad[oa]|no existe|does not exist/.test(contexto)) return true;
        }
      }
      const rutaObjetivo = objetivoUrl ? objetivoUrl.pathname.toLowerCase() : "";
      if (rutaObjetivo && rutaObjetivo !== "/" && crudo.includes(rutaObjetivo)) senalesCrudas++;
      const imgsJson = new Set([...crudo.matchAll(/[^\s"'<>]+\.(?:jpe?g|png|webp|gif|avif)(?:\?[^\s"'<>]*)?/gi)]
        .map((m) => m[0]).filter((x) => !/logo|icon|avatar|placeholder|sprite/.test(x)));
      if (imgsJson.size >= 3) { senalesCrudas++; imagenesCrudas = true; }
    }

    // 4) Señales medias: hacen falta dos.
    let medias = senalesCrudas;

    // 4a) Selector de título de la receta, solo si es simple (.clase, #id, etiqueta o etiqueta.clase):
    // con regex no se puede resolver un selector complejo de forma fiable, así que esos no cuentan.
    const mSel = String(selectorTitulo || "").trim().match(/^(?:([a-z][\w-]*))?(?:\.([\w-]+)|#([\w-]+))?$/i);
    if (mSel && (mSel[1] || mSel[2] || mSel[3]) && !(mSel[1] && mSel[3])) {
      const etiqueta = mSel[1]
        ? mSel[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        : "(?!(?:img|br|hr|input|meta|link|source|wbr|col|area|base|embed|track|param)\\b)[a-z][\\w-]*";
      const reElemento = new RegExp("<(" + etiqueta + ")\\b([^>]*)>([\\s\\S]*?)</\\1\\s*>", "gi");
      for (const m of texto.matchAll(reElemento)) {
        if (mSel[2] && !atributo(m[2], "class").split(/\s+/).includes(mSel[2])) continue;
        if (mSel[3] && atributo(m[2], "id") !== mSel[3]) continue;
        if (sinEtiquetas(m[3])) { medias++; break; }
      }
    }

    // 4b) Imágenes de lectura: >=3 <img> con src/data-src de imagen (fuera logos, iconos y avatares).
    let imagenes = 0;
    for (const m of texto.matchAll(/<img\b([^>]*)>/gi)) {
      const attrs = m[1];
      const contexto = (atributo(attrs, "class") + " " + atributo(attrs, "id") + " " + atributo(attrs, "alt")).toLowerCase();
      if (/logo|icon|avatar/.test(contexto)) continue;
      // Con carga perezosa el src suele ser un marcador y la imagen real va en data-src: se prueba ese primero.
      const valida = [atributo(attrs, "data-src"), atributo(attrs, "src")].some((srcCrudo) => {
        const src = srcCrudo.trim();
        if (!src || /^(?:data:|javascript:|about:)/i.test(src)) return false;
        if (/logo|icon|avatar|placeholder|blank|spacer|sprite/.test(src.toLowerCase())) return false;
        if (/\.svg(?:[?#]|$)/i.test(src)) return false;
        // Extensión de imagen, o una ruta/URL de CDN sin extensión; un nombre suelto no cuenta.
        return /\.(?:jpe?g|png|webp|gif|avif|bmp)(?:[?#]|$)/i.test(src) || src.includes("/");
      });
      if (valida && ++imagenes >= 3) break;
    }
    if (imagenes >= 3 && !imagenesCrudas) medias++;

    // 4c) Enlace prev/next (rel en <a> o <link>, o href del patrón con número n-1/n+1) y
    // 4d) enlace (<a>) a la ficha de la serie.
    let prevNext = false, enlaceSerie = false;
    for (const m of texto.matchAll(/<(a|link)\b([^>]*)>/gi)) {
      const rel = atributo(m[2], "rel").toLowerCase().split(/\s+/);
      if (rel.includes("prev") || rel.includes("previous") || rel.includes("next")) prevNext = true;
      const href = atributo(m[2], "href").trim();
      if (!href || href.startsWith("#") || /^(?:javascript:|mailto:|tel:)/i.test(href)) continue;
      let x;
      try { x = new URL(href, url); } catch (e) { continue; }
      if (objetivoUrl && x.origin !== objetivoUrl.origin) continue;
      if (m[1].toLowerCase() === "a" && claveSerie && claveUrl(x.href) === claveSerie) enlaceSerie = true;
      if (!prevNext && rePatron && numero !== null && rePatron.test(x.pathname)) {
        const n = numeroDeUrl(x.href);
        if (n === numero - 1 || n === numero + 1) prevNext = true;
      }
    }
    if (prevNext) medias++;
    if (enlaceSerie) medias++;

    return medias >= 2 ? true : null;
  }

  // Registra una serie desde un enlace de una web fuente (en la lista asignada a esa web). Devuelve lo mismo que registrarAnime.
  // ¿Existe ya el capítulo siguiente? true / false / null (no se sabe). Mismo criterio que la extensión: 0) ya consta en
  // capsConocidos[origen] -> existe, sin red; 1) la página de la serie lo enlaza -> existe; 2) el servidor de esa web
  // responde 404/410 -> no existe; 3) la petición directa redirige a otra dirección (home, ficha…) -> no existe; 4) el
  // HTML del capítulo lo confirma o lo descarta (analizarHtmlCapituloSiguiente: soft-404, canonical, número en el título,
  // imágenes de lectura…) -> lo que diga; 5) la página de la serie lista capítulos y no incluye ese -> no existe. Sin
  // poder confirmarlo -> null y no se muestra ⏭. Cada comprobación actualiza capsEscaneos[origen].ultimoEscaneo y, si
  // confirma que existe por cualquier vía, registra la ruta en capsConocidos[origen] (unión, tope 2000).
  // Manhwaweb (integrado, sin receta): su frontend confirma el siguiente con
  // GET api.manhwaweb.com/chapters/seeprevpost/<id-del-capítulo-actual>, que
  // devuelve { chapterSiguiente: "<url exacta>" } o "no_hay" (comprobado
  // contra la API real el 23-12-2026: 239 -> ...-240_01, 353 -> no_hay,
  // id inexistente -> 404). El HTML de /leer/... es una cáscara SPA que
  // responde 200 igual exista o no el capítulo, así que por esa vía nunca
  // se confirmaba y el ⏭ no salía. Devuelve { existe, url? }.
  function interpretarSiguienteManhwaweb(datos, actualUrl) {
    const sig = datos && typeof datos === "object" ? datos.chapterSiguiente : null;
    if (sig === "no_hay") return { existe: false };
    if (typeof sig !== "string" || !sig) return { existe: null };
    try {
      const x = new URL(sig);
      if (!/^(?:www\.)?manhwaweb\.com$/i.test(x.hostname)) return { existe: null };
      if (!/^\/leer(?:_18)?\/[^/]+\/?$/.test(x.pathname)) return { existe: null };
      if (actualUrl && x.href.replace(/\/+$/, "") === String(actualUrl).replace(/\/+$/, "")) return { existe: null };
      return { existe: true, url: x.href };
    } catch (e) { return { existe: null }; }
  }
  async function siguienteManhwaweb(actualUrl) {
    let a;
    try { a = new URL(actualUrl); } catch (e) { return { existe: null }; }
    const m = a.pathname.match(/^\/leer(?:_18)?\/([^/]+)\/?$/);
    if (!/^(?:www\.)?manhwaweb\.com$/i.test(a.hostname) || !m) return { existe: null };
    let id = m[1];
    try { id = decodeURIComponent(id); } catch (e) {}
    try {
      const api = "https://api.manhwaweb.com/chapters/seeprevpost/" + encodeURIComponent(id);
      const r = await fetch(`${WORKER_URL}/leer?url=${encodeURIComponent(api)}`);
      const up = Number(r.headers.get("X-Proxy-Upstream-Status") || 0);
      if (!r.ok || up >= 500 || up === 429) return { existe: null }; // no comprobable: ↻, sin cachear como definitivo
      if (up === 404 || up === 410) return { existe: false }; // el capítulo actual ya no consta: sin siguiente que ofrecer
      if (up >= 400) return { existe: null };
      return interpretarSiguienteManhwaweb(await r.json().catch(() => null), a.href);
    } catch (e) { return { existe: null }; }
  }

  async function capituloSiguienteExiste({ url, serie, patron, actual }) {
    let u;
    try { u = new URL(url); } catch (e) { return { existe: null }; }
    // Manhwaweb integrado: no exige receta importada ni pasa por el HTML SPA.
    if (/^(?:www\.)?manhwaweb\.com$/i.test(u.hostname)) {
      const r = await siguienteManhwaweb(actual || url);
      // Sin «actual» solo se sabe si ese capítulo concreto existe; un 404 ahí
      // no descarta un especial decimal intermedio, así que no se da por
      // no publicado (queda sin comprobar, con ↻).
      if (!actual && r.existe === false) return { existe: null };
      return r;
    }
    const f = leerFuentes().find((x) => x.origen === u.origin && x.activa !== false);
    if (!f) return { existe: null };
    let re = null;
    try { re = new RegExp(patron || f.patron); } catch (e) {}
    const decodificarSeguro = (p) => { try { return decodeURIComponent(p); } catch (e) { return p; } };
    const norm = (p) => decodificarSeguro(p).replace(/\/+$/, "") || "/";
    // Clave objetivo: pathname+search normalizados (sin barra final), para capítulos que van por query.
    const clave = (x) => norm(x.pathname) + decodificarSeguro(x.search || "");
    const objetivo = clave(u);
    const objetivoRuta = norm(u.pathname);
    // capsConocidos guarda rutas: si la ruta trae search se compara la clave entera;
    // si no, solo el pathname (rutas guardadas antes de mirar la query).
    const coincideRutaConocida = (r) => {
      if (typeof r !== "string") return false;
      const ruta = r.split("#")[0], i = ruta.indexOf("?");
      return i >= 0 ? norm(ruta.slice(0, i)) + decodificarSeguro(ruta.slice(i)) === objetivo : norm(ruta) === objetivoRuta;
    };
    const registrarComprobacion = (existe) => {
      try {
        const capsConocidos = leerCapsConocidos(), capsEscaneos = leerCapsEscaneos();
        let rutas = Array.isArray(capsConocidos[u.origin]) ? capsConocidos[u.origin].filter((r) => typeof r === "string") : [];
        if (existe === true) {
          if (!rutas.some(coincideRutaConocida)) rutas.push(objetivo);
          rutas = [...new Set(rutas)];
          if (rutas.length > 2000) rutas = [...rutas.filter((r) => !coincideRutaConocida(r)).slice(-1999), objetivo];
        }
        capsConocidos[u.origin] = rutas;
        const previo = capsEscaneos[u.origin];
        capsEscaneos[u.origin] = {
          ...(previo && typeof previo === "object" && !Array.isArray(previo) ? previo : {}),
          total: rutas.length, ultimoEscaneo: Date.now(),
        };
        try { localStorage.setItem("capsConocidos", JSON.stringify(capsConocidos)); } catch (e) {}
        try { localStorage.setItem("capsEscaneos", JSON.stringify(capsEscaneos)); } catch (e) {}
      } catch (e) {}
    };
    const rutasConocidas = leerCapsConocidos()[u.origin];
    if (Array.isArray(rutasConocidas) && rutasConocidas.some(coincideRutaConocida)) {
      registrarComprobacion(true);
      return { existe: true }; // ya confirmado antes: sin red
    }
    let hayLista = false, resultado = null;
    try {
      const s = new URL(serie);
      if (s.origin === u.origin) {
        const html = await leerPaginaWorker(s.href);
        for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)/gi)) {
          let h;
          try { h = new URL(m[1].replace(/&amp;/g, "&"), s.href); } catch (e) { continue; }
          if (h.origin !== u.origin) continue;
          if (clave(h) === objetivo) { resultado = true; break; }
          if (re && re.test(h.pathname)) hayLista = true;
        }
      }
    } catch (e) {}
    if (resultado === null) {
      try {
        const r = await fetch(`${WORKER_URL}/leer?url=${encodeURIComponent(u.href)}`);
        const up = Number(r.headers.get("X-Proxy-Upstream-Status") || 0);
        if (up === 404 || up === 410) resultado = false;
        else if (!r.ok || up >= 400) resultado = null;
        else {
          // URL final tras redirecciones (la anuncia el Worker): si no es el capítulo pedido (salvo barra
          // final), la web ha mandado a la home o a la ficha porque ese capítulo aún no existe.
          const final = r.headers.get("X-Proxy-Upstream-Url");
          if (final) {
            try { if (clave(new URL(final, u.href)) !== objetivo) resultado = false; } catch (e) {}
          }
          if (resultado === null) {
            // 200: se analiza el HTML. Un true del análisis manda aunque la ficha liste capítulos sin este
            // (lista dibujada con JavaScript o paginada); un false descarta; sin señal, el criterio de siempre.
            const analisis = analizarHtmlCapituloSiguiente(await r.text(), {
              url: u.href, serie, patron: patron || f.patron, capitulo: f.capitulo, selectorTitulo: f.selectores?.titulo,
            });
            resultado = analisis !== null ? analisis : (hayLista ? false : null);
          }
        }
      } catch (e) { resultado = null; }
    }
    registrarComprobacion(resultado);
    return { existe: resultado };
  }

  async function registrarDesdeFuente(url, f) {
    const u = new URL(url);
    let esCap = false;
    try { esCap = new RegExp(f.patron).test(u.pathname); } catch (e) {}
    let datos;
    try { datos = datosDePagina(f, url, await leerPaginaWorker(url)); } catch (e) { throw new Error("NO_SE_PUDO_LEER_LA_PAGINA"); }
    if (!datos.titulo) throw new Error("SIN_TITULO_FUENTE");
    let cover = datos.cover;
    if (!cover && datos.serieUrl && datos.serieUrl !== url) {
      try { const d2 = datosDePagina(f, datos.serieUrl, await leerPaginaWorker(datos.serieUrl), f.selectores?.portadaSerie || ""); cover = d2.cover || d2.og; } catch (e) {}
    }
    if (!cover) cover = datos.og;
    const episodeUrl = esCap ? url.split("#")[0] : "";
    const slug = slugTitulo(datos.titulo);
    const nuevaFila = { title: datos.titulo, url: datos.serieUrl, cover: cover || "", episodeUrl };
    const listaNombre = f.listaId ? (obtenerListasArr().find((l) => l.id === f.listaId)?.name || "") : "";
    return conLista(f.listaId, async () => {
      await getSheetName();
      const existentes = await obtenerListaCompleta();
      const canon = (x) => String(x || "").replace(/\/+$/, "");
      const tit = datos.titulo.trim().toLowerCase();
      const existente = existentes.find((x) => (x.url && canon(x.url) === canon(datos.serieUrl)) || (x.title || "").trim().toLowerCase() === tit);
      if (existente) {
        if (!episodeUrl) throw new Error("YA_EXISTE");
        await marcarViendo(existente, episodeUrl);
        return { title: existente.title, url: existente.url, vinculada: true, listaNombre };
      }
      const vinculo = leerVinculos()[claveVinculo(slug)];
      if (vinculo) {
        const anime = filaExistente(existentes, vinculo.url, vinculo.title);
        if (anime) { await marcarViendo(anime, ultimoParaSerie(anime, episodeUrl, datos.serieUrl)); return { title: anime.title, vinculada: true, listaNombre }; }
      }
      const candidatos = [];
      for (let k = existentes.length - 1; k >= 0; k--) {
        const x = existentes[k];
        if (sonSeriesRelacionadas({ title: datos.titulo, slug }, { title: x.title, url: x.url })) candidatos.push({ row: x.row, title: x.title, url: x.url, cover: x.cover });
      }
      if (candidatos.length) return { pregunta: { nuevaFila, slug, candidatos: candidatos.slice(0, 4), listaId: f.listaId || "" }, listaNombre };
      return { ...(await escribirAnimeNuevo(nuevaFila)), listaNombre };
    });
  }

  async function registrarAnime(enlace) {
    const fuente = fuenteDeUrl(enlace);
    if (fuente) return registrarDesdeFuente(String(enlace).trim(), fuente);
    const p = parsearEnlaceAnime(enlace);
    if (!p) throw new Error("ENLACE_ANIME_INVALIDO");
    const { slug, url, episodeUrl } = p;

    // ¿Ya está registrada? Se compara por enlace (también si el guardado es de un episodio) y por slug.
    const existentes = await obtenerListaCompleta();
    const canon = (x) => String(x || "").replace(/\/+$/, "");
    const existente = existentes.find((a) => a.url && (canon(a.url) === canon(url) || (slug && slugDeUrl(a.url) === slug)));
    if (existente) {
      // Con un enlace de episodio se aprovecha para dejarla "viendo" y guardar ese último capítulo.
      if (!episodeUrl) throw new Error("YA_EXISTE");
      await marcarViendo(existente, episodeUrl);
      return { title: existente.title, url: existente.url, vinculada: true };
    }

    // Si ya dijiste antes que esta temporada es una serie que tienes registrada, se actualiza sin preguntar.
    await getSheetName();
    const vinculo = slug ? leerVinculos()[claveVinculo(slug)] : null;
    if (vinculo) {
      const anime = filaExistente(existentes, vinculo.url, vinculo.title);
      if (anime) {
        await marcarViendo(anime, ultimoParaSerie(anime, episodeUrl, url));
        return { title: anime.title, vinculada: true };
      }
      const vinculos = leerVinculos();
      delete vinculos[claveVinculo(slug)]; // la fila ya no existe
      guardarVinculos(vinculos);
    }

    let html;
    try {
      const r = await fetch(`${WORKER_URL}/leer?url=${encodeURIComponent(url)}`);
      // Este Worker siempre responde 200 y mete el status real de la
      // página de origen en X-Proxy-Upstream-Status (para poder leer el
      // cuerpo del error en vez de que fetch() lo trate como fallo).
      const upstream = Number(r.headers.get("X-Proxy-Upstream-Status") || 0);
      if (!r.ok || (upstream && upstream >= 400)) throw new Error();
      html = await r.text();
    } catch (e) { throw new Error("NO_SE_PUDO_LEER_LA_PAGINA"); }

    const m = html.match(/<h1[^>]*>([^<]+)<\/h1>/i);
    const titulo = m ? m[1].trim() : "";
    if (!titulo) throw new Error("SIN_TITULO");
    const cover = extraerPortadaDesdeHtml(html);
    const nuevaFila = { title: titulo, url, cover: cover || "", episodeUrl };

    // ¿Parece otra temporada/parte de una serie ya registrada? -> se pregunta (las más recientes primero)
    const candidatos = [];
    for (let k = existentes.length - 1; k >= 0; k--) {
      const a = existentes[k];
      if (sonSeriesRelacionadas({ title: titulo, slug }, { title: a.title, url: a.url })) {
        candidatos.push({ row: a.row, title: a.title, url: a.url, cover: a.cover });
      }
    }
    if (candidatos.length) return { pregunta: { nuevaFila, slug, candidatos: candidatos.slice(0, 4) } };

    return await escribirAnimeNuevo(nuevaFila);
  }

  function guardarPortadasActivado() {
    try { return localStorage.getItem("guardarPortadas") !== "false"; } catch (e) { return true; }
  }

  async function precachearImagen(url) {
    if (!url || !guardarPortadasActivado()) return;
    try {
      const cache = await caches.open(COVER_CACHE);
      if (await cache.match(url)) return;
      const pol = /(^|\.)(animeav1\.com|animeflv\.net)$/i.test(new URL(url).hostname) ? "no-referrer" : "strict-origin-when-cross-origin";
      const r = await fetch(url, { mode: "no-cors", credentials: "omit", referrerPolicy: pol });
      if (r && (r.ok || r.type === "opaque")) {
        await cache.put(url, r.clone());
        // Una respuesta opaca puede ser un error: se comprueba que carga como imagen o se descarta.
        const valida = await new Promise((res) => {
          const im = new Image(); const t = setTimeout(() => res(false), 10000);
          im.referrerPolicy = pol;
          im.onload = () => { clearTimeout(t); res(true); }; im.onerror = () => { clearTimeout(t); res(false); };
          im.src = url;
        });
        if (!valida) await cache.delete(url);
      }
    } catch(e) {}
  }

  function extraerPortadaDesdeHtml(html) {
    const m = html.match(/cdn\.animeav1\.com\/covers\/\d+\.jpg/i);
    return m ? `https://${m[0]}` : null;
  }

  async function rellenarPortadas() {
    if (await esListaLocal()) return rellenarPortadasLocal();
    const sheetName = await getSheetName();
    const filas = await getFilasDaK(sheetName);
    const requests=[]; let encontradas=0, sinImagen=0;
    for(let i=0;i<filas.length;i++) {
      const v=filas[i].values||[]; const url=v[0]?.hyperlink; const ya= (v[6]?.formattedValue||"").trim()!=="";
      if(!url||ya) continue;
      try { const r=await fetch(url); const html=await r.text(); const img=extraerPortadaDesdeHtml(html); if(!img){sinImagen++;continue;}
        requests.push({updateCells:{range:{sheetId:gid,startRowIndex:i,endRowIndex:i+1,startColumnIndex:9,endColumnIndex:10},rows:[{values:[{userEnteredValue:{formulaValue:formulaImagen(img)}}]}],fields:"userEnteredValue"}}); encontradas++; precachearImagen(img);
      } catch(e){sinImagen++;}
    }
    if(requests.length) await sheetsFetch(":batchUpdate",{method:"POST",body:JSON.stringify({requests})});
    return {encontradas,sinImagen};
  }

  function normalizarTitulo(t){return (t||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();}
  function slugify(t){return normalizarTitulo(t).replace(/\s+/g,"-");}
  async function buscarEnAnimeAV1(titulo){const slug=slugify(titulo);if(!slug)return null;const url=`https://animeav1.com/media/${slug}`;try{const r=await fetch(url);if(!r.ok)return null;const html=await r.text();const m=html.match(/<h1[^>]*>([^<]+)<\/h1>/i);const h=m?m[1].trim():"";return h&&normalizarTitulo(h)===normalizarTitulo(titulo)?{url,html}:null;}catch(e){return null;}}
  function extraerPortadaAnimeFlv(html){const a=html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);if(a)return a[1];const b=html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);return b?b[1]:null;}
  async function migrarAnimeFlv(){
    if (await esListaLocal()) return migrarAnimeFlvLocal();
    const sheetName=await getSheetName(); const filas=await getFilasDaK(sheetName); const requests=[]; let migradas=0,portadasFlv=0,sinCambios=0;
    for(let i=0;i<filas.length;i++){const v=filas[i].values||[];const enlace=v[0]?.hyperlink||"";if(!enlace.includes("animeflv"))continue;const titulo=v[0]?.formattedValue||"";const ya=(v[6]?.formattedValue||"").trim()!=="";const encontrado=await buscarEnAnimeAV1(titulo);
      if(encontrado){requests.push({updateCells:{range:{sheetId:gid,startRowIndex:i,endRowIndex:i+1,startColumnIndex:3,endColumnIndex:4},rows:[{values:[{userEnteredValue:{stringValue:titulo},textFormatRuns:[{startIndex:0,format:{link:{uri:encontrado.url}}}]}]}],fields:"userEnteredValue,textFormatRuns"}});migradas++;if(!ya){const img=extraerPortadaDesdeHtml(encontrado.html);if(img){requests.push({updateCells:{range:{sheetId:gid,startRowIndex:i,endRowIndex:i+1,startColumnIndex:9,endColumnIndex:10},rows:[{values:[{userEnteredValue:{formulaValue:formulaImagen(img)}}]}],fields:"userEnteredValue"}});precachearImagen(img);}}}
      else if(!ya){try{const r=await fetch(enlace);const html=await r.text();const img=extraerPortadaAnimeFlv(html);if(img){requests.push({updateCells:{range:{sheetId:gid,startRowIndex:i,endRowIndex:i+1,startColumnIndex:9,endColumnIndex:10},rows:[{values:[{userEnteredValue:{formulaValue:formulaImagen(img)}}]}],fields:"userEnteredValue"}});precachearImagen(img);portadasFlv++;}else sinCambios++;}catch(e){sinCambios++;}}
      else sinCambios++;
    }
    if(requests.length)await sheetsFetch(":batchUpdate",{method:"POST",body:JSON.stringify({requests})});return{migradas,portadasFlv,sinCambios};
  }

  // --- Listas en la nube (Cloudflare D1) ----------------------------------------------
  // Una lista "nube" es una lista local (mismos datos en localStorage, mismas funciones, funciona
  // sin conexión) con una capa de sincronización contra el Worker:
  //   · cada serie recibe un id estable (d.nube.ids: fila → id) y se recuerda qué versión se
  //     envió por última vez (d.nube.rec[id].h) frente a la actual (.l); si difieren, está pendiente;
  //   · tras cada cambio se envía lo pendiente (con un pequeño retraso) y al abrir la lista se
  //     descarga lo nuevo; si dos dispositivos tocan la misma serie gana el cambio más reciente;
  //   · los borrados se envían como "lápidas" para que lleguen a los demás dispositivos.
  // El login usa un id_token de Google que el Worker canjea por su propia sesión (dura meses).
  const NUBE_SESION = "nubeSesion";
  const NUBE_LOTE = 200;
  const NUBE_TIMEOUT_MS = 15000; // tiempo máximo de una petición al Worker

  function leerSesionNube() {
    try {
      const s = JSON.parse(localStorage.getItem(NUBE_SESION) || "null");
      if (s?.token && s.exp * 1000 > Date.now() + 60000) return s;
    } catch (e) {}
    return null;
  }
  function guardarSesionNube(s) {
    try { if (s) localStorage.setItem(NUBE_SESION, JSON.stringify(s)); else localStorage.removeItem(NUBE_SESION); } catch (e) {}
  }

  async function nubeFetch(ruta, { method = "GET", body, sinSesion = false } = {}) {
    const headers = {};
    if (!sinSesion) {
      const s = leerSesionNube();
      if (!s) throw new Error("NUBE_SESION_CADUCADA");
      headers.Authorization = "Bearer " + s.token;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    // Con tiempo máximo: una petición colgada (red mala) no debe bloquear para siempre la cola de sincronización
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NUBE_TIMEOUT_MS);
    try { res = await fetch(WORKER_URL + ruta, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctrl.signal }); }
    catch (e) { throw new Error("NUBE_SIN_CONEXION"); }
    finally { clearTimeout(timer); }
    let json = null;
    try { json = await res.json(); } catch (e) {}
    if (res.status === 401 && !sinSesion) { guardarSesionNube(null); throw new Error("NUBE_SESION_CADUCADA"); }
    // La lista ya no existe en la nube (la borraron desde otro dispositivo, o dejó de estar compartida contigo)
    if (res.status === 404 && /^Lista no encontrada/i.test(String(json?.error || ""))) throw new Error("NUBE_LISTA_NO_EXISTE");
    if (!res.ok) throw new Error(json?.error || `Error de la nube (${res.status})`);
    return json;
  }

  async function nubeLoginConIdToken(idToken) {
    const r = await nubeFetch("/api/login", { method: "POST", body: { id_token: idToken }, sinSesion: true });
    guardarSesionNube({ token: r.token, exp: r.exp, email: r.usuario.email, name: r.usuario.name });
    return r.usuario;
  }

  // Botón de "Continuar con Google" con el estilo de la app. Debajo va un botón propio (solo
  // visual) y encima, casi transparente, el botón oficial de Google que recibe el clic: así el
  // login sigue siendo el de Google (id_token) pero se ve como el resto de la PWA.
  const LOGO_GOOGLE = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';

  async function nubeRenderBoton(contenedor, alOk, alError) {
    const clientId = obtenerClientId();
    if (!clientId) return alError(new Error("CONFIGURA_CLIENT_ID_WEB"));
    try { await esperarGIS(); } catch (e) { return alError(e); }
    google.accounts.id.initialize({
      client_id: clientId,
      callback: async (r) => { try { alOk(await nubeLoginConIdToken(r.credential)); } catch (e) { alError(e); } },
    });
    contenedor.innerHTML = "";
    const caja = document.createElement("div");
    caja.className = "btn-google";
    const vista = document.createElement("div");
    vista.className = "btn-google-vista";
    vista.innerHTML = LOGO_GOOGLE + "<span>Continuar con Google</span>";
    const real = document.createElement("div");
    real.className = "btn-google-real";
    caja.append(vista, real);
    contenedor.append(caja);
    const ancho = Math.max(200, Math.min(400, Math.round(caja.clientWidth) || 300));
    google.accounts.id.renderButton(real, { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", width: ancho, locale: "es" });
  }

  window.PWA_NUBE = {
    estado: () => { const s = leerSesionNube(); return s ? { email: s.email, name: s.name, exp: s.exp } : null; },
    renderBoton: nubeRenderBoton,
    loginConIdToken: nubeLoginConIdToken,
    cerrarSesion: () => guardarSesionNube(null),
  };

  function listaNube(id) { return obtenerListasArr().find((l) => l.id === id && l.tipo === "nube") || null; }
  const idSerieNube = () => "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const hashItem = (it) => JSON.stringify([it.genre, it.score, it.title, it.url, it.status, it.cover, it.lastEpisodeUrl, it.group || "", !!it.isGroup]);

  function metaNube(d) {
    if (!d.nube || typeof d.nube !== "object") d.nube = {};
    const n = d.nube;
    if (!n.ids) n.ids = {};
    if (!n.rec) n.rec = {};
    if (!n.borradas) n.borradas = {};
    if (!n.desde) n.desde = 0;
    // Aditivos (compatibles con metadatos antiguos): versiones perdedoras de un
    // conflicto al enviar y cambios remotos saltados al traer, para no perderlos.
    if (!n.conflictos || typeof n.conflictos !== "object") n.conflictos = {};
    if (!n.remotosSaltados || typeof n.remotosSaltados !== "object") n.remotosSaltados = {};
    return n;
  }

  // Compara los datos con lo último sincronizado: asigna ids a series nuevas, anota la hora de
  // cada cambio local y convierte las series quitadas en lápidas pendientes de enviar.
  function registrarCambiosNube(d, ahora = Date.now()) {
    const n = metaNube(d);
    const vivas = new Set();
    for (const it of d.items) {
      let sid = n.ids[it.row];
      if (!sid) { sid = idSerieNube(); n.ids[it.row] = sid; }
      vivas.add(sid);
      const h = hashItem(it);
      const rec = n.rec[sid];
      if (!rec) n.rec[sid] = { h: "", l: h, loc: ahora };
      // La hora de un cambio local siempre supera a la última conocida: un reloj atrasado no pierde frente a otro dispositivo
      else if (rec.l !== h) { rec.l = h; rec.loc = Math.max(ahora, rec.loc + 1); }
      delete n.borradas[sid];
    }
    for (const [row, sid] of Object.entries(n.ids)) {
      if (vivas.has(sid)) continue;
      const rec = n.rec[sid];
      delete n.ids[row]; delete n.rec[sid];
      if (rec && rec.h !== "") n.borradas[sid] = Math.max(ahora, rec.loc + 1); // ya estaba en la nube: hay que avisar
    }
  }

  function pendientesNubeDeDatos(d) {
    if (!d || d.corrupto) return 0;
    const n = metaNube(d);
    let total = Object.keys(n.borradas || {}).length;
    for (const rec of Object.values(n.rec || {})) if (rec && rec.l !== rec.h) total++;
    return total;
  }
  function cambioDeItem(sid, it, loc) {
    const anilistId = extraerAnilistId(it);
    return {
      id: sid, titulo: it.title, url: it.url, nota: it.score === "" ? null : Number(it.score), estado: it.status,
      genero: it.genre, portada: it.cover, ultimo_cap_url: it.lastEpisodeUrl,
      extra: { group: it.group || "", isGroup: !!it.isGroup, ...(anilistId ? { anilistId } : {}), ...(it.groupId ? { groupId: it.groupId } : {}), ...(it.tipo ? { tipo: it.tipo } : {}), ...(it.format ? { format: it.format } : {}), ...(Number(it.capitulo) > 0 ? { capitulo: Number(it.capitulo) } : {}) },
      actualizado: loc,
    };
  }
  function conflictosNube(id) {
    const lista = listaNube(id);
    if (!lista) throw new Error("LISTA_NO_ENCONTRADA");
    const d = leerDatosLocal(id);
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    const n = metaNube(d);
    return {
      nombre: lista.name,
      conflictos: Object.entries(n.conflictos || {}).map(([sid, c]) => ({ id: sid, ...c })),
      remotosSaltados: Object.values(n.remotosSaltados || {}),
      pendientes: pendientesNubeDeDatos(d),
    };
  }

  // Todas las operaciones de sincronización de una lista van en fila, de una en una
  const colaNube = {};
  function enColaNube(id, fn) {
    const p = (colaNube[id] || Promise.resolve()).catch(() => {}).then(fn);
    colaNube[id] = p;
    return p;
  }

  async function _enviarNube(id) {
    const lista = listaNube(id);
    if (!lista || lista.rol === "lectura") return { enviados: 0, conflictos: [] };
    let enviados = 0;
    const conflictos = [];
    // Guardia anti-bucle: si una ronda no hace progreso (mismo lote pendiente
    // tras el ack) o se superan 50 rondas, se para y se avisa; los cambios
    // quedan pendientes en el dispositivo, no se pierde nada ni se bloquea
    // la cola de sincronización para siempre.
    let firmaPrevia = "";
    for (let ronda = 0; ; ronda++) {
      if (ronda >= 50) throw new Error("NUBE_SIN_PROGRESO");
      const d = leerDatosLocal(id);
      if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
      const n = metaNube(d);
      const lote = [];
      for (const it of d.items) {
        if (lote.length >= NUBE_LOTE) break;
        const sid = n.ids[it.row];
        const rec = sid && n.rec[sid];
        if (rec && rec.l !== rec.h) {
          const campo = campoNoRepresentableNube(it);
          if (campo) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
          lote.push({ sid, hash: rec.l, cambio: cambioDeItem(sid, it, rec.loc) });
        }
      }
      for (const [sid, ts] of Object.entries(n.borradas)) {
        if (lote.length >= NUBE_LOTE) break;
        lote.push({ sid, hash: null, cambio: { id: sid, borrada: true, actualizado: ts } });
      }
      if (!lote.length) break;
      const firma = lote.map((x) => x.sid + ":" + (x.hash || x.cambio.actualizado)).join("|");
      if (firma === firmaPrevia) throw new Error("NUBE_SIN_PROGRESO");
      firmaPrevia = firma;
      const resp = await nubeFetch(`/api/listas/${id}/series`, { method: "POST", body: { cambios: lote.map((x) => x.cambio) } });
      // Ack por cambio (Worker nuevo): resultados:[{id, aplicado}] y conflictos.
      // Con un Worker viejo no viene resultados: se asume aplicado, como hasta ahora.
      const resultados = Array.isArray(resp?.resultados) ? new Map(resp.resultados.map((r) => [r.id, r.aplicado !== false])) : null;
      const enConflicto = new Set((Array.isArray(resp?.conflictos) ? resp.conflictos : []).map((c) => (c && typeof c === "object" ? c.id : c)));
      // Se vuelve a leer: mientras se enviaba pudo haber cambios locales nuevos (esos siguen pendientes)
      const d2 = leerDatosLocal(id);
      if (d2.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
      const n2 = metaNube(d2);
      let sinAck = false;
      for (const x of lote) {
        if (resultados && !resultados.has(x.sid)) { sinAck = true; continue; } // sin ack no se marca enviado
        const aplicado = (!resultados || resultados.get(x.sid) !== false) && !enConflicto.has(x.sid);
        if (!aplicado) {
          // Perdió contra una versión más reciente de otro dispositivo: se guarda
          // la versión perdedora, se marca como resuelta (no reintentar en bucle)
          // y se fuerza traer la ganadora en la próxima sincronización.
          n2.conflictos[x.sid] = { cambio: x.cambio, detectado: Date.now() };
          conflictos.push(x.sid);
          n2.desde = 0;
          if (x.hash === null) { if (n2.borradas[x.sid] === x.cambio.actualizado) delete n2.borradas[x.sid]; }
          else if (n2.rec[x.sid] && n2.rec[x.sid].l === x.hash) n2.rec[x.sid].h = x.hash;
          continue;
        }
        enviados++;
        if (x.hash === null) { if (n2.borradas[x.sid] === x.cambio.actualizado) delete n2.borradas[x.sid]; }
        else if (n2.rec[x.sid]) n2.rec[x.sid].h = x.hash;
      }
      guardarDatosCrudo(d2, id);
      if (sinAck) return { enviados, conflictos, sinAck: true };
    }
    return { enviados, conflictos };
  }

  async function _traerNube(id) {
    const previos = leerDatosLocal(id);
    if (previos.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    // Se pide con 2 s de margen: aplicar dos veces el mismo cambio es inofensivo, perderlo no
    const desde = Math.max(0, (metaNube(previos).desde || 0) - 2000);
    const r = await nubeFetch(`/api/listas/${id}/series?since=${desde}`);
    const d = leerDatosLocal(id);
    if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    const n = metaNube(d);
    const filaDe = new Map(Object.entries(n.ids).map(([row, sid]) => [sid, Number(row)]));
    // Si la lista es (o pasa a ser) de solo lectura, los cambios remotos que se
    // saltaron por un cambio local más reciente se aplican ahora: en lectura ese
    // cambio local ya no se puede enviar y seguir saltándolos los perdería.
    const esLectura = listaNube(id)?.rol === "lectura" || r.rol === "lectura";
    const entrantes = [];
    if (esLectura) for (const s of Object.values(n.remotosSaltados)) if (s && s.id) entrantes.push(s);
    {
      const porId = new Map();
      for (const s of (r.series || [])) {
        if (!s?.id) continue;
        const previa = porId.get(s.id);
        if (!previa || Number(s.actualizado || 0) >= Number(previa.actualizado || 0)) porId.set(s.id, s);
      }
      entrantes.push(...porId.values());
    }
    let cambios = 0, saltados = 0;
    for (const s of entrantes) {
      const rec = n.rec[s.id];
      const tumba = n.borradas[s.id];
      if (!esLectura && tumba !== undefined && tumba > s.actualizado) { n.remotosSaltados[s.id] = { ...s }; saltados++; continue; }       // la quité yo después
      if (!esLectura && rec && rec.l !== rec.h && rec.loc > s.actualizado) { n.remotosSaltados[s.id] = { ...s }; saltados++; continue; }  // mi cambio es más reciente (pendiente de enviar)
      const row = filaDe.get(s.id);
      const idx = row === undefined ? -1 : d.items.findIndex((i) => i.row === row);
      if (s.borrada) {
        delete n.remotosSaltados[s.id]; // ya se aplica: deja de estar saltado
        if (idx >= 0) { d.items.splice(idx, 1); cambios++; }
        if (row !== undefined) { delete n.ids[row]; filaDe.delete(s.id); }
        delete n.rec[s.id]; delete n.borradas[s.id];
        continue;
      }
      if (!s.titulo) { n.remotosSaltados[s.id] = { ...s }; saltados++; continue; } // no se aplica ni se pierde
      delete n.remotosSaltados[s.id];
      const campos = {
        genre: s.genero || "", score: notaLocal(s.nota ?? ""), title: s.titulo, url: s.url || "",
        status: s.estado || "", cover: s.portada || "", lastEpisodeUrl: s.ultimo_cap_url || "", group: String(s.extra?.group || "").trim(), isGroup: !!s.extra?.isGroup,
        ...(extraerAnilistId({ anilistId: s.extra?.anilistId, url: s.url }) ? { anilistId: extraerAnilistId({ anilistId: s.extra?.anilistId, url: s.url }) } : {}),
        ...(s.extra?.groupId ? { groupId: String(s.extra.groupId) } : {}),
        ...(Number(s.extra?.capitulo) > 0 ? { capitulo: Number(s.extra.capitulo) } : {}),
      };
      let it;
      if (idx >= 0) { it = d.items[idx]; if (hashItem({ ...it, ...campos }) !== hashItem(it)) cambios++; Object.assign(it, campos); if (!campos.capitulo) delete it.capitulo; }
      else { it = { row: d.siguiente++, ...campos }; d.items.push(it); n.ids[it.row] = s.id; filaDe.set(s.id, it.row); cambios++; }
      const h = hashItem(it);
      // «servidor» (Worker nuevo) es la marca del servidor para esa serie, si viene.
      n.rec[s.id] = { h, l: h, loc: s.actualizado, ...(s.servidor !== undefined ? { srv: s.servidor } : {}) };
      delete n.borradas[s.id];
    }
    n.desde = Math.max(n.desde || 0, r.hasta || 0);
    guardarDatosCrudo(d, id);
    // Si el propietario cambió tus permisos (lectura ↔ edición), se refleja aquí
    if (r.rol) {
      const listas = obtenerListasArr();
      const l = listas.find((x) => x.id === id);
      if (l && l.rol !== r.rol) { l.rol = r.rol; try { guardarListasArr(listas); } catch (e) { /* ya avisado; las series sí se guardaron */ } }
    }
    return { recibidas: (r.series || []).length, cambios, saltados };
  }

  const enviarCambiosNube = (id) => enColaNube(id, () => _enviarNube(id));
  const ultimaSincNube = {}; // id → cuándo terminó la última sincronización completa
  const sincronizarNube = (id) => enColaNube(id, async () => {
    const t = await _traerNube(id);
    const e = await _enviarNube(id);
    ultimaSincNube[id] = Date.now();
    return { ...t, ...e }; // { recibidas, cambios, saltados, enviados, conflictos }
  });

  const temporizadoresNube = {};
  function programarEnvioNube(id) {
    clearTimeout(temporizadoresNube[id]);
    temporizadoresNube[id] = setTimeout(() => { enColaGlobal(() => enviarCambiosNube(id)).catch(() => {}); }, 500);
  }
  // Al salir de la app (o ocultarla) se envía ya lo pendiente: un temporizador no sobreviviría
  const enviarPendientesYa = () => {
    for (const l of obtenerListasArr()) {
      if (l.tipo !== "nube" || l.rol === "lectura") continue;
      clearTimeout(temporizadoresNube[l.id]);
      enColaGlobal(() => enviarCambiosNube(l.id)).catch(() => {});
    }
  };
  try {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") enviarPendientesYa(); });
    window.addEventListener("pagehide", enviarPendientesYa);
  } catch (e) {}
  try {
    window.addEventListener("online", () => {
      const id = idListaActiva();
      if (id && listaNube(id)) enColaGlobal(() => enviarCambiosNube(id)).catch(() => {});
    });
  } catch (e) {}

  // --- Sincronizar al abrir una lista de la nube ------------------------------------------------
  // La lista se enseña AL INSTANTE con lo guardado en el dispositivo; la sincronización con la nube corre en segundo
  // plano y la interfaz se entera después (NUBE_ESPERAR_SYNC): solo repinta si llegó algo nuevo. Sin conexión, la lista
  // no espera nada.
  let estadoNube = null;
  const syncAlAbrir = {};      // id → promesa mientras dura la sincronización
  const resultadoAlAbrir = {}; // id → resultado de la última, hasta que la interfaz lo recoge
  function lanzarSyncAlAbrir(id) {
    if (syncAlAbrir[id]) return syncAlAbrir[id];
    const p = (async () => {
      let timer;
      try {
        const r = await Promise.race([
          enColaGlobal(() => sincronizarNube(id)),
          new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("NUBE_SIN_CONEXION")), 10000); }),
        ]);
        return { id, ok: true, cambios: r?.cambios || 0, conflictos: r?.conflictos?.length || 0 };
      } catch (e) {
        return { id, ok: false, error: String(e?.message || e).replace(/^Error:\s*/, "") };
      } finally { clearTimeout(timer); }
    })().then((r) => { resultadoAlAbrir[id] = { ...r, ts: Date.now() }; delete syncAlAbrir[id]; return r; });
    syncAlAbrir[id] = p;
    return p;
  }
  // La nube al día para quien la necesite ya: si se está sincronizando se espera a esa; si acaba de sincronizarse
  // (menos de maxEdadMs) solo se envía lo pendiente, sin volver a pedir nada.
  function nubeAlDia(id, maxEdadMs = 8000) {
    // No se espera a syncAlAbrir: puede estar encolada detrás de la
    // operación actual (vínculo) y esperar sería un interbloqueo. La cola
    // por lista serializa ambas sincronizaciones de todos modos.
    if (Date.now() - (ultimaSincNube[id] || 0) < maxEdadMs) return enviarCambiosNube(id);
    return sincronizarNube(id);
  }

  function anadirEntradaNube(id, nombre, rol) {
    obtenerListasParaUI(); // asegura la migración de "Mi lista" si hacía falta
    const listas = obtenerListasArr();
    if (listas.some((l) => l.id === id)) throw new Error("LISTA_YA_EN_DISPOSITIVO");
    listas.push({ id, name: nombre, tipo: "nube", url: `nube:${id}`, spreadsheetId: "", gid: null, titulo: nombre, hoja: "", rol });
    guardarListasArr(listas);
  }
  const nombreListaNube = (n) => {
    const name = String(n ?? "").trim().slice(0, 60);
    if (!name) throw new Error("FALTA_NOMBRE");
    return name;
  };

  async function nubeListar() {
    const r = await nubeFetch("/api/listas");
    const locales = new Set(obtenerListasArr().map((l) => l.id));
    return r.listas.map((l) => ({ id: l.id, nombre: l.nombre, rol: l.rol, enDispositivo: locales.has(l.id) }));
  }

  async function nubeCrearLista(nombre) {
    const name = nombreListaNube(nombre);
    const id = nuevoIdLista();
    await nubeFetch("/api/listas", { method: "POST", body: { id, nombre: name } });
    try {
      guardarDatosCrudo({ items: [], siguiente: 2 }, id);
      anadirEntradaNube(id, name, "propietario");
    } catch (e) {
      await nubeFetch(`/api/listas/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
      borrarLocal(claveDatosLocal(id));
      throw e;
    }
    return { id, name };
  }

  // Añade a este dispositivo una lista que ya existe en la nube (tuya en otro dispositivo, o compartida contigo)
  async function nubeAnadirLista(id) {
    if (obtenerListasArr().some((l) => l.id === id)) throw new Error("LISTA_YA_EN_DISPOSITIVO");
    const r = await nubeFetch(`/api/listas/${encodeURIComponent(id)}`);
    const previos = leerDatosLocal(id);
    if (previos.corrupto) throw new Error("DATOS_CORRUPTOS:" + id);
    // Si quedaban datos huérfanos de esta lista en el dispositivo, no se
    // pisan con un vacío: la sincronización los fusiona con la nube.
    if (!localStorage.getItem(claveDatosLocal(id))) guardarDatosCrudo({ items: [], siguiente: 2 }, id);
    anadirEntradaNube(id, r.lista.nombre, r.lista.rol);
    let total = 0;
    try { await sincronizarNube(id); total = contarElementosLista(leerDatosLocal(id).items); } catch (e) { /* se completará al abrirla */ }
    return { id, name: r.lista.nombre, total };
  }

  // Sube una COPIA de una lista (local o de Google Sheets) a la nube; la original no se toca
  async function nubeSubirCopia(origenId, nombre) {
    const origen = obtenerListasArr().find((l) => l.id === origenId);
    if (!origen) throw new Error("LISTA_NO_ENCONTRADA");
    if (origen.tipo === "nube") throw new Error("YA_ESTA_EN_LA_NUBE");
    const name = nombreListaNube(nombre || origen.name);
    let filas;
    if (origen.tipo === "local") {
      const datosOrigen = leerDatosLocal(origenId);
      if (datosOrigen.corrupto) throw new Error("DATOS_CORRUPTOS:" + origenId);
      filas = datosOrigen.items;
    } else filas = await conLista(origenId, () => obtenerListaCompleta());
    const items = [];
    let fila = 2;
    for (const x of [...filas].sort((a, b) => Number(!!b.isGroup) - Number(!!a.isGroup))) {
      const it = itemLocal(x, fila);
      if (!it || buscarDuplicadoEnItems(items, it)) continue;
      const campo = campoNoRepresentableNube(it);
      if (campo) throw new Error("CAMPO_NO_REPRESENTABLE:" + campo);
      items.push(it); fila++;
    }
    const id = nuevoIdLista();
    await nubeFetch("/api/listas", { method: "POST", body: { id, nombre: name } }); // si falla aquí, no queda nada a medias
    const d = { items, siguiente: fila };
    registrarCambiosNube(d);
    try {
      guardarDatosCrudo(d, id);
      anadirEntradaNube(id, name, "propietario");
    } catch (e) {
      await nubeFetch(`/api/listas/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
      borrarLocal(claveDatosLocal(id));
      throw e;
    }
    let error = "";
    try { await sincronizarNube(id); } catch (e) { error = String(e?.message || e).replace(/^Error:\s*/, ""); }
    return { id, name, total: contarElementosLista(items), error };
  }

  async function nubeMiembros(id) { return (await nubeFetch(`/api/listas/${encodeURIComponent(id)}`)).miembros || []; }
  async function nubeCompartir(id, email, rol) {
    return nubeFetch(`/api/listas/${encodeURIComponent(id)}/miembros`, { method: "POST", body: { email, rol } });
  }
  async function nubeQuitarMiembro(id, email) {
    return nubeFetch(`/api/listas/${encodeURIComponent(id)}/miembros?email=${encodeURIComponent(email)}`, { method: "DELETE" });
  }
  // Enlace público de solo lectura (solo el propietario): ver, crear/renovar y revocar
  async function nubeEnlace(id) { return (await nubeFetch(`/api/listas/${encodeURIComponent(id)}/enlace`)).enlace || null; }
  async function nubeEnlaceCrear(id, renovar) {
    return (await nubeFetch(`/api/listas/${encodeURIComponent(id)}/enlace`, { method: "POST", body: { renovar: !!renovar } })).enlace;
  }
  async function nubeEnlaceQuitar(id) { await nubeFetch(`/api/listas/${encodeURIComponent(id)}/enlace`, { method: "DELETE" }); }

  // --- Avisos push de capítulos nuevos con la app cerrada --------------------------------------------------
  // La suscripción vive en el navegador (service worker); el Worker guarda qué series sigues y, con una tarea
  // programada, envía la notificación. Ver «Notificaciones push» en worker-completo.js.
  const PUSH_DISPONIBLE = () => typeof navigator !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const pushBytes = (b64u) => {
    const bin = atob(b64u.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(b64u.length / 4) * 4, "="));
    const o = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
    return o;
  };
  // Secreto aleatorio por dispositivo: liga la suscripción push a este aparato
  // (suscribir/baja/prueba lo envían; el Worker nuevo lo exige para la baja y la
  // prueba). Se genera una vez y se guarda solo en este dispositivo.
  function secretoDispositivo() {
    const clave = "pushSecretoDispositivo";
    try {
      let s = localStorage.getItem(clave) || "";
      if (s.length < 32) {
        const b = new Uint8Array(32);
        crypto.getRandomValues(b);
        s = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
        localStorage.setItem(clave, s);
      }
      return s;
    } catch (e) { return ""; }
  }
  // Registro local de la última confirmación del Worker: sin él, «activo» solo decía que el navegador tiene
  // suscripción, no que el Worker la conozca (p. ej. si se redesplegó con otra base de datos). Se guarda una
  // huella del endpoint (hash no reversible), nunca el endpoint ni las claves.
  const PUSH_REGISTRO_CLAVE = "pushRegistro";
  function huellaEndpoint(endpoint) {
    const s = String(endpoint || "");
    let fnv = 0x811c9dc5, djb = 5381;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      fnv = Math.imul(fnv ^ c, 0x01000193);
      djb = Math.imul(djb, 33) ^ c;
    }
    return (fnv >>> 0).toString(16).padStart(8, "0") + (djb >>> 0).toString(16).padStart(8, "0");
  }
  // null = no hay registro; { ilegible:true } = hay algo guardado pero no se puede leer (estado desconocido)
  function leerPushRegistro() {
    let crudo = null;
    try { crudo = localStorage.getItem(PUSH_REGISTRO_CLAVE); } catch (e) { return { ilegible: true }; }
    if (!crudo) return null;
    try {
      const r = JSON.parse(crudo);
      if (!r || typeof r !== "object") return { ilegible: true };
      return {
        huella: typeof r.huella === "string" && r.huella ? r.huella : null,
        confirmado: !!r.confirmado,
        ts: Number.isFinite(r.ts) ? r.ts : null,
        series: Number.isFinite(r.series) ? r.series : null,
        error: typeof r.error === "string" && r.error ? r.error.slice(0, 160) : null,
        caducado: !!r.caducado,
      };
    } catch (e) { return { ilegible: true }; }
  }
  function guardarPushRegistro(reg) {
    try {
      if (reg) localStorage.setItem(PUSH_REGISTRO_CLAVE, JSON.stringify(reg));
      else localStorage.removeItem(PUSH_REGISTRO_CLAVE);
    } catch (e) {} // si no se puede guardar, el estado dirá «no confirmado»: nunca romper la operación push por esto
  }
  // Texto corto y seguro para guardar/mostrar: sin URLs (el endpoint va en una) ni cadenas largas tipo clave.
  function textoErrorPush(e) {
    let t = String(e?.message || e || "").replace(/https?:\/\/\S+/gi, " ").replace(/[A-Za-z0-9+/=_-]{40,}/g, "…").replace(/\s+/g, " ").trim();
    if (/failed to fetch|networkerror|load failed/i.test(t)) t = "Sin conexión con el Worker";
    if (!t) t = e?.status ? `PUSH_HTTP_${e.status}` : "Sin conexión con el Worker";
    return t.slice(0, 160);
  }
  const esCaducadoPush = (e) => e?.status === 404 || e?.status === 410;
  // /push/suscribir confirmó: esta suscripción (huella) queda registrada en el Worker con estas series.
  function registrarPushConfirmado(endpoint, series) {
    const reg = { huella: huellaEndpoint(endpoint), confirmado: true, ts: Date.now(), series: Number.isFinite(series) ? series : null, error: null, caducado: false };
    guardarPushRegistro(reg);
    return reg;
  }
  // Fallo hablando con el Worker: se anota el error sin perder la última confirmación si era de esta misma
  // suscripción; si era de otra, ya no vale para la actual. marcaCaducado: el Worker dijo 404/410 en
  // prueba/suscribir, o sea que esa suscripción ya no existe para él.
  function registrarPushFallo(e, endpoint, marcaCaducado) {
    const previo = leerPushRegistro();
    const huella = endpoint ? huellaEndpoint(endpoint) : (previo && !previo.ilegible ? previo.huella : null);
    const misma = !!(previo && !previo.ilegible && huella && previo.huella === huella);
    guardarPushRegistro({
      huella,
      confirmado: misma ? previo.confirmado : false,
      ts: misma ? previo.ts : null,
      series: misma ? previo.series : null,
      error: textoErrorPush(e),
      caducado: marcaCaducado ? true : (misma ? previo.caducado : false),
    });
  }
  // La prueba llegó: el Worker conoce esta suscripción (aunque no conste una sincronización de series).
  function registrarPushPruebaOk(endpoint) {
    const previo = leerPushRegistro();
    const huella = huellaEndpoint(endpoint);
    const misma = !!(previo && !previo.ilegible && previo.huella === huella);
    guardarPushRegistro({ huella, confirmado: true, ts: misma ? previo.ts : null, series: misma ? previo.series : null, error: null, caducado: false });
  }
  async function pushPeticion(ruta, cuerpo, keepalive) {
    let r;
    try {
      r = await fetch(WORKER_URL + ruta, cuerpo === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo), keepalive: !!keepalive });
    } catch (e) { // sin conexión: se conserva el mensaje original (la interfaz lo traduce) y status null
      const err = new Error(String(e?.message || e));
      err.status = null;
      throw err;
    }
    let datos = null;
    try { datos = await r.json(); } catch (e) {}
    if (!r.ok) {
      const err = new Error(datos?.error || `PUSH_HTTP_${r.status}`);
      err.status = r.status; // para distinguir 404/410 (suscripción muerta) sin mirar el texto
      throw err;
    }
    return datos || {};
  }
  async function pushSuscripcion() {
    if (!PUSH_DISPONIBLE()) return null;
    try { return await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch (e) { return null; }
  }
  async function pushEstado() {
    const reg = leerPushRegistro();
    const legible = reg && !reg.ilegible ? reg : null;
    const estado = {
      registradoWorker: null,
      ultimaSync: legible?.ts ?? null,
      series: legible?.series ?? null,
      errorWorker: legible?.error ?? null,
      caducado: !!legible?.caducado,
    };
    if (!PUSH_DISPONIBLE()) return { soportado: false, permiso: null, activo: false, ...estado };
    const permiso = Notification.permission;
    let sub = null, lecturaOk = true;
    try { sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch (e) { lecturaOk = false; }
    const misma = !!(legible && sub && legible.huella === huellaEndpoint(sub.endpoint));
    if (sub && !misma) { // confirmó otra suscripción: para la actual no hay confirmación ni caducidad que valga
      estado.ultimaSync = null;
      estado.series = null;
      estado.caducado = false;
    }
    // Permiso denegado con suscripción (local o registrada antes): no llegará nada aunque el Worker la tenga.
    if (permiso === "denied" && (sub || legible?.huella)) estado.caducado = true;
    estado.registradoWorker = !lecturaOk ? null // no se pudo leer la suscripción local: no se sabe
      : !sub ? false
      : reg?.ilegible ? null
      : !!(misma && legible.confirmado && !legible.caducado);
    return { soportado: true, permiso, activo: !!sub && permiso === "granted", ...estado };
  }
  async function pushActivar(series) {
    if (!PUSH_DISPONIBLE()) throw new Error("PUSH_NO_SOPORTADO");
    const permiso = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permiso !== "granted") throw new Error("PUSH_PERMISO_DENEGADO");
    const reg = await navigator.serviceWorker.ready;
    let clave;
    try { ({ clave } = await pushPeticion("/push/clave")); }
    catch (e) { registrarPushFallo(e, null, false); throw e; }
    const claveBytes = pushBytes(clave);
    let sub = await reg.pushManager.getSubscription();
    if (sub) { // si el Worker cambió de claves (p. ej. base de datos nueva), la suscripción antigua ya no sirve
      const vieja = sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (!vieja || vieja.length !== claveBytes.length || vieja.some((v, i) => v !== claveBytes[i])) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveBytes });
    let resp;
    try { resp = await pushPeticion("/push/suscribir", { subscription: sub.toJSON(), series: series || [], secretoDispositivo: secretoDispositivo() }); }
    catch (e) { registrarPushFallo(e, sub.endpoint, esCaducadoPush(e)); throw e; }
    const registro = registrarPushConfirmado(sub.endpoint, resp?.series);
    return { series: registro.series, ts: registro.ts };
  }
  async function pushDesactivar() {
    const sub = await pushSuscripcion();
    if (!sub) {
      const previo = leerPushRegistro();
      const habiaRegistro = !!(previo && (previo.ilegible || previo.huella));
      guardarPushRegistro(null);
      // Sin endpoint no se puede pedir la baja: si había registro, el Worker puede conservar la fila
      // hasta que el servicio push responda 410 y la descarte.
      return habiaRegistro
        ? { ok: true, bajaWorker: false, motivo: "Sin suscripción local: no se pudo avisar al Worker" }
        : { ok: true, bajaWorker: true, motivo: null };
    }
    const endpoint = sub.endpoint;
    await sub.unsubscribe().catch(() => {});
    let bajaWorker = true, motivo = null;
    try { await pushPeticion("/push/baja", { endpoint, secretoDispositivo: secretoDispositivo() }); }
    catch (e) { bajaWorker = false; motivo = textoErrorPush(e); } // sin conexión: el Worker lo descartará solo cuando el servicio push responda 410
    guardarPushRegistro(null);
    return { ok: true, bajaWorker, motivo };
  }
  async function pushSincronizar(series) {
    const sub = await pushSuscripcion();
    if (!sub || Notification.permission !== "granted") return { enviado: false, series: null, ts: null };
    let resp;
    try { resp = await pushPeticion("/push/suscribir", { subscription: sub.toJSON(), series: series || [], secretoDispositivo: secretoDispositivo() }, true); }
    catch (e) { registrarPushFallo(e, sub.endpoint, esCaducadoPush(e)); throw e; }
    const registro = registrarPushConfirmado(sub.endpoint, resp?.series);
    return { enviado: true, series: registro.series, ts: registro.ts };
  }
  async function pushPrueba() {
    const sub = await pushSuscripcion();
    if (!sub) throw new Error("PUSH_SIN_SUSCRIPCION");
    try { await pushPeticion("/push/prueba", { endpoint: sub.endpoint, secretoDispositivo: secretoDispositivo() }); }
    catch (e) { registrarPushFallo(e, sub.endpoint, esCaducadoPush(e)); throw e; }
    registrarPushPruebaOk(sub.endpoint);
  }

  // --- Vínculo hoja de Google ↔ lista de la nube -------------------------------------------------
  // Dos listas vinculadas se mantienen iguales en los dos sentidos. Cada serie se identifica por su enlace
  // (o por su título si no tiene). Para saber QUÉ lado cambió se guarda, por serie, cómo era la última vez que se
  // sincronizaron («base»): si solo cambió la nube se escribe en la hoja; si solo cambió la hoja se escribe en la
  // nube; si cambiaron los dos, gana la hoja. Una serie que existe en un solo lado se añade al otro, salvo que
  // estuviera en la base (entonces es que se borró en el otro lado y se borra aquí también).
  const CAMPOS_VINCULO = ["genre", "score", "title", "url", "status", "cover", "lastEpisodeUrl", "group", "isGroup"];
  function normItemVinculo(it) {
    const t = (v) => String(v ?? "").trim();
    const n = parseFloat(t(it?.score).replace(",", "."));
    // Los grupos se guardan distinto en cada sitio (la hoja no tiene enlace; la nube usa «group:id»): para compararlos
    // la URL de un grupo no cuenta, y se identifica por su nombre.
    const esG = !!it?.isGroup;
    return {
      genre: t(it?.genre), score: Number.isFinite(n) && n > 0 ? String(Math.round(n * 10) / 10) : "", title: t(it?.title),
      url: esG ? "" : t(it?.url), status: t(it?.status), cover: t(it?.cover), lastEpisodeUrl: t(it?.lastEpisodeUrl),
      group: esG ? t(it?.title) : t(it?.group), isGroup: esG ? "1" : "",
    };
  }
  const sinGrupoVinculo = (it) => JSON.stringify(CAMPOS_VINCULO.filter((c) => c !== "group" && c !== "isGroup").map((c) => normItemVinculo(it)[c]));
  const hashVinculo = (it) => JSON.stringify(CAMPOS_VINCULO.map((c) => normItemVinculo(it)[c]));
  function claveSerieVinculo(it) {
    if (it?.isGroup) return "g:" + String(it.title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    const u = String(it?.url ?? "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
    return u ? "u:" + u : "t:" + String(it?.title ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  }
  function diferenciasVinculo(de, a) {
    const x = normItemVinculo(de), y = normItemVinculo(a);
    const campos = [];
    for (const c of ["genre", "score", "status", "cover", "lastEpisodeUrl", "group"]) if (x[c] !== y[c]) campos.push([c, y[c]]);
    return { campos, tituloUrl: x.title !== y.title || x.url !== y.url, title: y.title, url: y.url };
  }
  function planificarVinculo(base, hoja, nube) {
    base = base || {};
    const duplicados = [];
    const mapa = (arr, lado) => {
      const m = new Map();
      for (const it of arr) {
        const k = claveSerieVinculo(it);
        if (!m.has(k)) m.set(k, it);
        else duplicados.push({ lado, clave: k, titulos: [m.get(k).title, it.title] });
      }
      return m;
    };
    const H = mapa(hoja, "hoja"), N = mapa(nube, "nube");
    const plan = { aHoja: { actualizar: [], anadir: [], eliminar: [] }, aNube: { actualizar: [], anadir: [], eliminar: [] }, base: {}, previo: base, sospechoso: false, borrados: 0, duplicados };
    for (const k of new Set([...H.keys(), ...N.keys()])) {
      const s = H.get(k), c = N.get(k), b = base[k];
      const hs = s ? hashVinculo(s) : undefined, hc = c ? hashVinculo(c) : undefined;
      if (s && c) {
        if (hs === hc) plan.base[k] = hs;
        else if (b !== undefined && hs === b) { plan.aHoja.actualizar.push({ k, row: s.row, de: s, a: c }); plan.base[k] = hc; } // cambió la nube
        else if (b === undefined && !s.isGroup && sinGrupoVinculo(s) === sinGrupoVinculo(c) && !normItemVinculo(s).group && normItemVinculo(c).group) {
          plan.aHoja.actualizar.push({ k, row: s.row, de: s, a: c }); plan.base[k] = hc; // primera sincronización: solo el grupo difiere y la hoja no lo tenía
        } else { plan.aNube.actualizar.push({ k, row: c.row, a: s }); plan.base[k] = hs; }                                        // cambió la hoja (o las dos: gana la hoja)
      } else if (s) {
        if (b !== undefined && hs === b) plan.aHoja.eliminar.push({ k, row: s.row, title: s.title });                           // se borró en la nube
        else { plan.aNube.anadir.push({ k, item: s }); plan.base[k] = hs; }
      } else {
        if (b !== undefined && hc === b) plan.aNube.eliminar.push({ k, row: c.row });                                           // se borró en la hoja
        else { plan.aHoja.anadir.push({ k, item: c }); plan.base[k] = hc; }
      }
    }
    // Seguro: si el plan borraría una parte grande de la lista (hoja vacía por un error, pestaña equivocada…), no se hace nada
    plan.borrados = plan.aHoja.eliminar.length + plan.aNube.eliminar.length;
    plan.sospechoso = plan.borrados >= 3 && plan.borrados > Math.ceil(0.25 * Math.max(H.size, N.size));
    return plan;
  }
  const claveBaseVinculo = (nubeId, hojaId) => `vinculoBase2:${nubeId}:${hojaId}`; // v2: la base incluye ya los grupos
  // Datos de una serie tal como se guardan en una lista de la nube (la nota con una décima)
  const camposParaNube = (it) => { const x = normItemVinculo(it); return { ...x, score: notaLocal(x.score), isGroup: !!x.isGroup }; };
  const resumenVinculoVacio = () => ({ hoja: { actualizadas: 0, anadidas: 0, eliminadas: 0 }, nube: { actualizadas: 0, anadidas: 0, eliminadas: 0 } });

  // Peticiones de Sheets para aplicar a la hoja los cambios del plan EN POCAS LLAMADAS (no serie a serie):
  // ediciones, borrados (de abajo arriba) y altas se agrupan en lotes; el coste ya no crece con el número de series.
  function requestCampoHoja(sheetId, row, campo, valor) {
    const col = { genre: 0, score: 2, status: 5, cover: 9, lastEpisodeUrl: 10, group: 11 }[campo];
    const c = {};
    let fields = "userEnteredValue";
    if (campo === "score") {
      const n = parseFloat(String(valor).replace(",", "."));
      c.userEnteredValue = !Number.isFinite(n) || n <= 0 ? { stringValue: "" } : { numberValue: n };
      c.userEnteredFormat = { numberFormat: { type: "NUMBER", pattern: "0.0" } };
      fields += ",userEnteredFormat.numberFormat";
    } else if (campo === "cover") {
      c.userEnteredValue = valor ? { formulaValue: formulaImagen(valor) } : { stringValue: "" };
    } else c.userEnteredValue = { stringValue: String(valor ?? "") };
    return { updateCells: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col, endColumnIndex: col + 1 }, rows: [{ values: [c] }], fields } };
  }
  function construirLotesHoja(sheetId, aHoja, hojaActual, filasHoja) {
    const lotes = { actualizar: [], eliminar: [], anadir: [] };
    for (const op of aHoja.actualizar) {
      const dif = diferenciasVinculo(op.de, op.a);
      const reqs = dif.campos.map(([campo, valor]) => requestCampoHoja(sheetId, op.row, campo, valor));
      if (dif.tituloUrl) reqs.push({ updateCells: {
        range: { sheetId, startRowIndex: op.row - 1, endRowIndex: op.row, startColumnIndex: 3, endColumnIndex: 4 },
        rows: [{ values: [{ userEnteredValue: { stringValue: dif.title }, textFormatRuns: dif.url ? [{ startIndex: 0, format: { link: { uri: dif.url } } }] : [] }] }],
        fields: "userEnteredValue,textFormatRuns",
      } });
      lotes.actualizar.push({ k: op.k, reqs });
    }
    const borradas = aHoja.eliminar.map((o) => o.row);
    for (const op of [...aHoja.eliminar].sort((a, b) => b.row - a.row)) {
      lotes.eliminar.push({ k: op.k, reqs: [{ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: op.row - 1, endIndex: op.row } } }] });
    }
    if (aHoja.anadir.length) {
      // Primera fila libre DESPUÉS de los borrados (cada borrado por encima sube las filas de debajo)
      let ultima = 1;
      for (const it of hojaActual) {
        if (borradas.includes(it.row)) continue;
        ultima = Math.max(ultima, it.row - borradas.filter((r) => r < it.row).length);
      }
      let fila = ultima + 1;
      for (const op of aHoja.anadir) {
        const x = normItemVinculo(op.item);
        const num = parseFloat(x.score);
        const valores = Array.from({ length: 12 }, () => ({}));
        valores[0] = { userEnteredValue: { stringValue: x.genre } };
        if (Number.isFinite(num) && num > 0) valores[2] = { userEnteredValue: { numberValue: num }, userEnteredFormat: { numberFormat: { type: "NUMBER", pattern: "0.0" } } };
        valores[3] = x.url && !x.isGroup ? { userEnteredValue: { stringValue: x.title }, textFormatRuns: [{ startIndex: 0, format: { link: { uri: x.url } } }] } : { userEnteredValue: { stringValue: x.title } };
        valores[5] = { userEnteredValue: { stringValue: x.status } };
        if (x.cover) valores[9] = { userEnteredValue: { formulaValue: formulaImagen(x.cover) } };
        if (x.lastEpisodeUrl) valores[10] = { userEnteredValue: { stringValue: x.lastEpisodeUrl } };
        if (x.group) valores[11] = { userEnteredValue: { stringValue: x.group } }; // grupo al que pertenece (o, en la fila de un grupo, su propio nombre)
        lotes.anadir.push({ k: op.k, reqs: [{ updateCells: {
          range: { sheetId, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: 0, endColumnIndex: 12 },
          rows: [{ values: valores }], fields: "userEnteredValue,textFormatRuns,userEnteredFormat.numberFormat",
        } }] });
        fila++;
      }
      // Si la hoja se queda sin filas para tantas altas, se amplía (solo se sabe el tamaño si la API lo dio)
      const disponibles = Number.isFinite(filasHoja) ? filasHoja - borradas.length : Infinity;
      if (fila - 1 > disponibles) lotes.anadir[0].reqs.unshift({ appendDimension: { sheetId, dimension: "ROWS", length: fila - 1 - disponibles } });
    }
    return lotes;
  }
  // Envía los lotes por fases (ediciones → borrados → altas), con un máximo de peticiones por llamada. Cada llamada de
  // la API de Sheets es atómica: o entra entera o no entra. Lo que no entra se devuelve en `fallos` para reintentarlo.
  async function ejecutarLotesHoja(lotes, enviar, maxReqs = 300) {
    const hechos = { actualizadas: 0, eliminadas: 0, anadidas: 0, fallos: new Set() };
    const fase = async (items, contador) => {
      let i = 0, roto = false;
      while (i < items.length) {
        const trozo = [];
        let n = 0;
        while (i < items.length && (n === 0 || n + items[i].reqs.length <= maxReqs)) { trozo.push(items[i]); n += items[i].reqs.length; i++; }
        if (roto) { trozo.forEach((x) => hechos.fallos.add(x.k)); continue; }
        try { await enviar(trozo.flatMap((x) => x.reqs)); hechos[contador] += trozo.length; }
        catch (e) { roto = true; trozo.forEach((x) => hechos.fallos.add(x.k)); }
      }
      return !roto;
    };
    await fase(lotes.actualizar, "actualizadas");
    const bien = await fase(lotes.eliminar, "eliminadas");
    if (bien) await fase(lotes.anadir, "anadidas");
    else lotes.anadir.forEach((x) => hechos.fallos.add(x.k)); // las altas dependen de dónde queden las filas tras los borrados
    return hechos;
  }
  // Filas que tiene ahora la pestaña (null si no se puede saber: entonces no se amplía nada)
  async function leerFilasHoja() {
    try {
      const data = await sheetsFetch("?fields=sheets.properties");
      const hoja = (data.sheets || []).map((s) => s.properties).find((p) => p.sheetId === gid);
      return hoja?.gridProperties?.rowCount ?? null;
    } catch (e) { return null; }
  }
  async function enviarRequestsHoja(requests) {
    await sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
  }

  // --- Vínculo hoja ↔ nube: motor en la PWA ---------------------------------------------------
  // Corre en segundo plano al abrir cualquiera de las dos listas en un dispositivo con acceso a la hoja. Si no hay
  // sesión de Google Sheets (o no hay conexión) no hace nada ni abre ventanas: la lista de la nube sigue funcionando.
  // Para tocar la hoja se cambia un momento la configuración activa (conLista); mientras tanto el resto de la API
  // espera (pausaApi), para que ninguna acción de la pantalla se ejecute contra la lista equivocada.
  // La exclusividad la da la cola global de enviarMensajePWA.
  const activaVinculada = () => !!obtenerListasArr().find((l) => l.id === idListaActiva())?.vinculo;

  let colaVinculo = Promise.resolve();
  const ultimaSincVinculo = {};
  const sincronizarVinculo = (id, opciones = {}) => {
    const p = colaVinculo.catch(() => {}).then(() => _sincronizarVinculo(id, opciones));
    colaVinculo = p;
    return p;
  };

  async function _sincronizarVinculo(id, { forzar = false, interactivo = false, forzarBorrados = false } = {}) {
    if (!id) id = idListaActiva();
    const listas = obtenerListasArr();
    const l = listas.find((x) => x.id === id);
    const otra = l?.vinculo ? listas.find((x) => x.id === l.vinculo.con) : null;
    if (!l || !otra) return { omitido: "sin_vinculo" };
    const nubeL = l.tipo === "nube" ? l : otra;
    const hojaL = l.tipo === "nube" ? otra : l;
    if (nubeL.tipo !== "nube" || hojaL.tipo === "nube" || hojaL.tipo === "local") return { omitido: "sin_vinculo" };
    if (nubeL.rol === "lectura") return { omitido: "solo_lectura" };
    const clave = claveBaseVinculo(nubeL.id, hojaL.id);
    if (!forzar && Date.now() - (ultimaSincVinculo[clave] || 0) < 45000) return { omitido: "reciente" };
    ultimaSincVinculo[clave] = Date.now();

    // 1) Acceso a la hoja: sin ventanas salvo que el usuario lo haya pedido (botón «Sincronizar ahora»)
    try { await ensureToken(interactivo); } catch (e) { return { omitido: "sin_sesion_hoja" }; }
    // 2) En paralelo: la lista de la nube al día y la hoja leída (no dependen una de otra). Si la nube se acaba de
    //    sincronizar (al abrir la lista) no se repite.
    const crudoBase = localStorage.getItem(clave);
    let baseGuardada = null;
    if (crudoBase) {
      try {
        baseGuardada = JSON.parse(crudoBase);
        if (!esObjetoPlano(baseGuardada) || Object.values(baseGuardada).some((v) => typeof v !== "string")) throw new Error("BASE_INVALIDA");
      } catch (e) {
        guardarRespaldoCorrupto(`vinculoBaseCorrupta:${nubeL.id}:${hojaL.id}`, crudoBase);
        return { omitido: "base_corrupta" };
      }
    }
    const datosNubePrevios = leerDatosLocal(nubeL.id);
    if (datosNubePrevios.corrupto) return { omitido: "datos_corruptos" };
    const pNube = nubeAlDia(nubeL.id, forzar ? 0 : 8000).then(() => null, (e) => e);
    const resultado = await conLista(hojaL.id, async () => {
      const [errNube, hoja] = await Promise.all([pNube, obtenerListaCompleta()]);
      if (errNube) return { omitido: "sin_nube", error: String(errNube?.message || errNube).replace(/^Error:\s*/, "") };
      const base = baseGuardada || {};
      const datosNube = leerDatosLocal(nubeL.id);
      if (datosNube.corrupto) return { omitido: "datos_corruptos" };
      const plan = planificarVinculo(base, hoja, datosNube.items);
      if (plan.duplicados.length) return { omitido: "duplicados", duplicados: plan.duplicados.slice(0, 20) };
      if (plan.sospechoso && !forzarBorrados) return { omitido: "borrados_masivos", borrados: plan.borrados };
      const res = resumenVinculoVacio();
      const fallos = new Set();
      // --- Hoja: todos los cambios en una o pocas peticiones
      if (plan.aHoja.anadir.length) gridFilas = await leerFilasHoja();
      if (gridColumnas !== null && gridColumnas < 12 && (plan.aHoja.anadir.length || plan.aHoja.actualizar.length)) { // la columna L (grupos) puede no existir aún
        try { await enviarRequestsHoja([{ appendDimension: { sheetId: gid, dimension: "COLUMNS", length: 12 - gridColumnas } }]); gridColumnas = 12; } catch (e) {}
      }
      const hechos = await ejecutarLotesHoja(construirLotesHoja(gid, plan.aHoja, hoja, gridFilas), enviarRequestsHoja);
      res.hoja.actualizadas = hechos.actualizadas; res.hoja.eliminadas = hechos.eliminadas; res.hoja.anadidas = hechos.anadidas;
      hechos.fallos.forEach((k) => fallos.add(k));
      // --- Nube: sobre los datos locales de la lista (se envían solos al Worker)
      const portadas = [];
      {
        const d = leerDatosLocal(nubeL.id);
        if (d.corrupto) throw new Error("DATOS_CORRUPTOS:" + nubeL.id);
        const pos = (k) => d.items.findIndex((i) => claveSerieVinculo(i) === k);
        let cambios = 0;
        for (const op of plan.aNube.actualizar) {
          const i = pos(op.k);
          if (i < 0) { fallos.add(op.k); continue; }
          const previa = d.items[i];
          d.items[i] = { ...previa, ...camposParaNube(op.a) };
          if (previa.isGroup) d.items[i].url = previa.url; // el enlace «group:id» de un grupo no existe en la hoja: se conserva
          if (d.items[i].cover) portadas.push(d.items[i].cover);
          res.nube.actualizadas++; cambios++;
        }
        for (const op of plan.aNube.anadir) {
          if (pos(op.k) >= 0) continue;
          const it = { row: d.siguiente++, ...camposParaNube(op.item) };
          if (it.isGroup) it.url = `group:${idGrupoNuevo()}`;
          d.items.push(it);
          if (it.cover) portadas.push(it.cover);
          res.nube.anadidas++; cambios++;
        }
        for (const op of plan.aNube.eliminar) {
          const i = pos(op.k);
          if (i >= 0) { d.items.splice(i, 1); res.nube.eliminadas++; cambios++; }
        }
        if (cambios) guardarDatosLocal(d, nubeL.id);
      }
      portadas.forEach((u) => precachearImagen(u));
      // Lo que falló se reintenta en la próxima sincronización (su base no cambia)
      const nuevaBase = { ...plan.base };
      for (const k of fallos) { if (k in base) nuevaBase[k] = base[k]; else delete nuevaBase[k]; }
      guardarLocal(clave, JSON.stringify(nuevaBase), false);
      return { ...res, fallos: fallos.size };
    });
    if (resultado.omitido) return resultado;
    const listaActivaId = idListaActiva();
    const tocaHoja = resultado.hoja.actualizadas + resultado.hoja.anadidas + resultado.hoja.eliminadas > 0;
    const tocaNube = resultado.nube.actualizadas + resultado.nube.anadidas + resultado.nube.eliminadas > 0;
    return { ...resultado, cambiosActiva: (listaActivaId === hojaL.id && tocaHoja) || (listaActivaId === nubeL.id && tocaNube) };
  }


  function crearVinculo(hojaId, nubeId) {
    const listas = obtenerListasArr();
    const h = listas.find((l) => l.id === hojaId), n = listas.find((l) => l.id === nubeId);
    if (!h || !n) throw new Error("LISTA_NO_ENCONTRADA");
    if (h.tipo === "local" || h.tipo === "nube" || n.tipo !== "nube") throw new Error("VINCULO_INVALIDO");
    if (n.rol === "lectura") throw new Error("SOLO_LECTURA");
    if (h.vinculo || n.vinculo) throw new Error("YA_VINCULADA");
    h.vinculo = { con: n.id };
    n.vinculo = { con: h.id };
    guardarListasArr(listas);
    {
      const claveBase = claveBaseVinculo(n.id, h.id);
      const crudo = localStorage.getItem(claveBase);
      if (crudo) {
        try { const b = JSON.parse(crudo); if (!esObjetoPlano(b)) throw new Error("BASE_INVALIDA"); }
        catch (e) { guardarRespaldoCorrupto(`vinculoBaseCorrupta:${n.id}:${h.id}`, crudo); }
      }
      borrarLocal(claveBase); // sin base: la primera sincronización las une
    }
    return {};
  }

  function quitarVinculo(id) {
    const listas = obtenerListasArr();
    const l = listas.find((x) => x.id === id);
    if (!l?.vinculo) return {};
    const par = listas.find((x) => x.id === l.vinculo.con);
    delete l.vinculo;
    if (par) delete par.vinculo;
    guardarListasArr(listas);
    borrarLocal(claveBaseVinculo(l.id, par?.id)); borrarLocal(claveBaseVinculo(par?.id, l.id));
    return {};
  }

  // --- Recuperación de datos corruptos ---------------------------------------------------
  // Nunca se sobrescribe un dato corrupto: se ofrece descargar la copia cruda
  // y, si hay un respaldo válido guardado, restaurarlo. Solo claves de datos
  // de listas; jamás sesiones, tokens ni secretos.
  function claveRespaldoDe(clave) {
    if (clave === "listas") return "listasCorruptas";
    if (clave === "config") return "configCorrupta";
    if (clave === "fuentes") return "fuentesCorruptas";
    let m = clave.match(/^datosLista:(.+)$/);
    if (m) return "datosListaCorrupta:" + m[1];
    m = clave.match(/^vinculoBase2:(.+)$/);
    if (m) return "vinculoBaseCorrupta:" + m[1];
    return null;
  }
  function claveDestinoDeRespaldo(clave) {
    if (clave === "listasCorruptas") return "listas";
    if (clave === "configCorrupta") return "config";
    if (clave === "fuentesCorruptas") return "fuentes";
    let m = clave.match(/^datosListaCorrupta:(.+)$/);
    if (m) return "datosLista:" + m[1];
    m = clave.match(/^vinculoBaseCorrupta:(.+)$/);
    if (m) return "vinculoBase2:" + m[1];
    return null;
  }
  function contenidoValidoPara(clave, crudo) {
    if (typeof crudo !== "string" || !crudo) return false;
    try {
      const v = JSON.parse(crudo);
      if (clave === "listas") return validarListasArray(v).ok === true;
      if (clave === "config") return esObjetoPlano(v);
      if (clave === "fuentes") return Array.isArray(v);
      if (clave.startsWith("datosLista:")) return validarDatosLocalObjeto(v).ok === true;
      if (clave.startsWith("vinculoBase2:")) return esObjetoPlano(v) && Object.values(v).every((x) => typeof x === "string");
    } catch (e) {}
    return false;
  }
  function recopilarRecuperacion() {
    const claves = ["listas", "config", "fuentes"];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith("datosLista:") || k.startsWith("vinculoBase2:"))) claves.push(k);
      }
    } catch (e) {}
    const salida = [];
    for (const clave of claves) {
      const crudo = localStorage.getItem(clave);
      if (!crudo || contenidoValidoPara(clave, crudo)) continue;
      const respaldoClave = claveRespaldoDe(clave);
      const respaldo = respaldoClave ? localStorage.getItem(respaldoClave) : null;
      salida.push({
        clave, bytes: crudo.length, respaldoClave,
        respaldoExiste: !!respaldo,
        respaldoValido: !!respaldo && contenidoValidoPara(clave, respaldo),
      });
    }
    return salida;
  }
  function exportarRespaldo(clave) {
    const permitida = claveDestinoDeRespaldo(clave) || claveRespaldoDe(clave);
    if (!permitida) throw new Error("RESPALDO_NO_PERMITIDO");
    const contenido = localStorage.getItem(clave);
    if (contenido === null) throw new Error("RESPALDO_NO_EXISTE");
    return { clave, contenido };
  }
  function restaurarRespaldo(clave) {
    const destino = claveDestinoDeRespaldo(clave);
    if (!destino) throw new Error("RESPALDO_NO_PERMITIDO");
    const contenido = localStorage.getItem(clave);
    if (!contenido || !contenidoValidoPara(destino, contenido)) throw new Error("RESPALDO_INVALIDO");
    const actual = localStorage.getItem(destino);
    if (actual && contenidoValidoPara(destino, actual)) throw new Error("RESPALDO_NO_NECESARIO");
    guardarLocal(destino, contenido, false);
    resetConfig();
    return { restaurado: true, claveDestino: destino };
  }

  async function handle(msg){
    switch(msg.type){
      case "GET_CONFIG": { // se añade el id de la lista activa: el catálogo de géneros es propio de cada lista
        obtenerListasParaUI(); // garantiza que una instalación antigua ya tiene su lista (y su id)
        let config = null;
        config = leerConfigGuardada().config;
        return {ok:true,config:config?{...config,listaId:idListaActiva()}:null,recuperacion:recopilarRecuperacion()};
      }
      case "LOGIN": {
        // Si ya hay un intento en marcha (renovación con el primer toque), se espera a él.
        if (tokenEnCurso) { try { await tokenEnCurso; return {ok:true}; } catch (e) {} }
        await ensureToken(true);
        return {ok:true};
      }
      case "CAMBIAR_CUENTA": return {ok:true,...await cambiarCuenta()};
      case "GET_CLIENT_ID": return {ok:true,clientId:obtenerClientId()};
      case "SAVE_CONFIG": return {ok:true,...await guardarConfig(msg.url,msg.clientId)};
      case "GET_LISTAS": return {ok:true,listas:obtenerListasParaUI(),recuperacion:recopilarRecuperacion()};
      case "GET_LISTAS_CONTENIDO": return {ok:true,listas:await listasConContenido()};
      case "ADD_LISTA": return {ok:true,...await agregarListaGuardada(msg.name,msg.url)};
      case "ADD_LISTA_LOCAL": return {ok:true,...agregarListaLocal(msg.name,msg.series)};
      case "ADD_SERIE_LOCAL": return {ok:true,row:await conLista(msg.listaId,()=>agregarSerieLocal(msg.serie))};
      case "DELETE_SERIE_LOCAL": await conLista(msg.listaId,()=>eliminarSerieLocal(msg.row,{title:msg.title,url:msg.url})); return {ok:true};
      case "ADD_SERIE_COMPLETA": {
        const r = await conLista(msg.listaId,()=>agregarSerieCompleta(msg.serie));
        return {ok:true,row:(r && typeof r === "object") ? r.row : r,avisos:(r && typeof r === "object") ? (r.avisos || []) : []};
      }
      case "DELETE_SERIE": await conLista(msg.listaId,()=>eliminarSerie(msg.row,msg.title,msg.url)); return {ok:true};
      case "EXPORT_LISTA_LOCAL": return {ok:true,datos:exportarListaLocal(msg.id)};
      case "EXPORT_LISTA": return {ok:true,datos:await exportarLista(msg.id)};
      case "RENAME_LISTA": await renombrarLista(msg.id,msg.name); return {ok:true};
      case "DELETE_LISTA": return {ok:true,...await eliminarListaGuardada(msg.id,{forzarPendientes:!!msg.forzarPendientes})};
      case "SWITCH_LISTA": return {ok:true,...await cambiarListaActiva(msg.id)};
      case "GET_ANIME_LIST": {
        try {
          const lista = await obtenerListaCompleta({sinSync:!!msg.sinSync});
          return {ok:true,lista,nube:estadoNube,recuperacion:recopilarRecuperacion()};
        } catch (e) {
          if (String(e?.message || e).startsWith("DATOS_CORRUPTOS")) {
            return {ok:false,error:String(e.message),recuperacion:recopilarRecuperacion()};
          }
          throw e;
        }
      }
      case "NUBE_ESTADO": return {ok:true,sesion:window.PWA_NUBE.estado(),clientId:obtenerClientId()};
      case "NUBE_CERRAR_SESION": window.PWA_NUBE.cerrarSesion(); return {ok:true};
      case "NUBE_LISTAR": return {ok:true,listas:await nubeListar()};
      case "NUBE_CREAR": return {ok:true,...await nubeCrearLista(msg.name)};
      case "NUBE_ANADIR": return {ok:true,...await nubeAnadirLista(msg.id)};
      case "VINCULO_CREAR": case "VINCULO_QUITAR": case "VINCULO_SINCRONIZAR":
        return { ok: true, omitido: "sin_vinculo" }; // v1.8: cada lista tiene un solo origen
      case "NUBE_SUBIR": return {ok:true,...await nubeSubirCopia(msg.id,msg.name)};
      case "NUBE_MIEMBROS": return {ok:true,miembros:await nubeMiembros(msg.id)};
      case "NUBE_COMPARTIR": return {ok:true,...await nubeCompartir(msg.id,msg.email,msg.rol)};
      case "NUBE_QUITAR_MIEMBRO": await nubeQuitarMiembro(msg.id,msg.email); return {ok:true};
      case "NUBE_ENLACE": return {ok:true,enlace:await nubeEnlace(msg.id)};
      case "NUBE_ENLACE_CREAR": return {ok:true,enlace:await nubeEnlaceCrear(msg.id,msg.renovar)};
      case "NUBE_ENLACE_QUITAR": await nubeEnlaceQuitar(msg.id); return {ok:true};
      case "PUSH_ESTADO": return {ok:true,...(await pushEstado())};
      case "PUSH_ACTIVAR": return {ok:true,...(await pushActivar(msg.series))};
      case "PUSH_DESACTIVAR": return {ok:true,...(await pushDesactivar())};
      case "PUSH_SINCRONIZAR": return {ok:true,...(await pushSincronizar(msg.series))};
      case "PUSH_PRUEBA": await pushPrueba(); return {ok:true};
      case "NUBE_SINCRONIZAR": return {ok:true,...await sincronizarNube(msg.id)};
      case "NUBE_ESPERAR_SYNC": { // resultado de la sincronización que se lanzó al abrir la lista
        let r = syncAlAbrir[msg.id] ? await syncAlAbrir[msg.id] : resultadoAlAbrir[msg.id];
        if (!r || (r.ts && Date.now() - r.ts > 60000)) r = { id: msg.id, ok: true, cambios: 0 };
        delete resultadoAlAbrir[msg.id];
        return {ok:true,nube:r};
      }
      case "NUBE_BORRAR": { // si ya la borraron desde otro dispositivo, el objetivo (que no exista) ya está cumplido
        try { await nubeFetch(`/api/listas/${encodeURIComponent(msg.id)}`,{method:"DELETE"}); }
        catch (e) { if (!/NUBE_LISTA_NO_EXISTE/.test(String(e?.message || e))) throw e; }
        return {ok:true};
      }
      case "UPDATE_ANIME": await conLista(msg.listaId,()=>actualizarCampo(msg.row,msg.campo,msg.valor,msg.esperado)); return {ok:true};
      case "UPDATE_GENRES_BULK": await conLista(msg.listaId,()=>actualizarGenerosLote(msg.cambios,msg.esperados)); return {ok:true};
      case "UPDATE_TITLE_URL": await conLista(msg.listaId,()=>actualizarTituloUrl(msg.row,msg.title,msg.url,msg.esperado)); return {ok:true};
      case "CREATE_GROUP": return {ok:true,grupo:await conLista(msg.listaId,()=>crearGrupo(msg.name,msg.rows,msg))};
      case "UPDATE_GROUP": await conLista(msg.listaId,()=>actualizarGrupo(msg.row,msg.cambios || {})); return {ok:true};
      case "SET_GROUP_MEMBERS": await conLista(msg.listaId,()=>establecerMiembrosGrupo(msg.row,msg.filas || [])); return {ok:true};
      case "UNGROUP": await conLista(msg.listaId,()=>desagruparGrupo(msg.row)); return {ok:true};
      case "FILL_COVERS": return {ok:true,...await conLista(msg.listaId,()=>rellenarPortadas())};
      case "MIGRATE_ANIMEFLV": return {ok:true,...await conLista(msg.listaId,()=>migrarAnimeFlv())};
      case "GET_RECUPERACION": return {ok:true,recuperacion:recopilarRecuperacion()};
      case "EXPORTAR_RESPALDO": return {ok:true,...exportarRespaldo(msg.clave)};
      case "RESTAURAR_RESPALDO": return {ok:true,...restaurarRespaldo(msg.clave)};
      case "GET_CONFLICTOS_NUBE": return {ok:true,...conflictosNube(msg.id)};
      case "GET_CAPITULOS": { const i=await infoCapitulos(msg.slug); return {ok:true,max:i?.max??null,emision:i?.emision??null,error:i?.error??null}; }
      case "REGISTER_ANIME": return {ok:true,...await conLista(msg.listaId,()=>registrarAnime(msg.url))};
      case "RESOLVER_SECUELA": return {ok:true,...await conLista(msg.listaId,()=>resolverSecuela(msg))};
      case "CAP_EXISTE": { const r=await capituloSiguienteExiste(msg); return {ok:true,existe:r.existe,...(r.url?{url:r.url}:{})}; }
      case "GET_FUENTES": return {ok:true,fuentes:leerFuentesConDiagnostico()};
      case "IMPORTAR_FUENTES": return {ok:true,total:importarFuentes(msg.texto)};
      case "ACTUALIZAR_FUENTE": actualizarFuente(msg.id,msg); return {ok:true};
      case "BORRAR_FUENTE": borrarFuente(msg.id); return {ok:true};
      default: throw new Error("MENSAJE_DESCONOCIDO");
    }
  }
  // Reconciliación de arranque: conLista() cambia temporalmente la clave
  // «config» para operar sobre otra lista (vínculo hoja↔nube). Si la app se
  // cierra en mitad, «config» queda apuntando a esa otra lista mientras
  // «listaActivaId» sigue siendo la de la nube: al abrir, la app intentaba
  // cargar la hoja (con su login de Google) en vez de la lista activa y se
  // quedaba en «Cargando tu lista…». En el primer mensaje se comprueba que
  // «config» corresponde a la lista activa y, si no, se reescribe desde ella.
  // Nunca durante una pausa de vínculo (ahí el cambio es intencionado).
  let arranqueReconciliado = false;
  function reconciliarConfigArranque() {
    if (arranqueReconciliado) return;
    arranqueReconciliado = true;
    try {
      const activaId = idListaActiva();
      if (!activaId) return;
      const activa = obtenerListasArr().find((l) => l.id === activaId);
      if (!activa) return;
      const esperada = configDeLista(activa);
      const actual = JSON.parse(localStorage.getItem("config") || "null");
      const coincide = actual && ((esperada.tipo
        ? actual.tipo === esperada.tipo && actual.listaId === esperada.listaId
        : !actual.tipo && actual.spreadsheetId === esperada.spreadsheetId));
      if (!coincide) {
        guardarLocal("config", JSON.stringify(esperada), false);
        resetConfig();
      }
    } catch (e) { console.error("[AnimeAV1 Tracker] No se pudo reconciliar la lista activa al arrancar:", e); }
  }
  window.enviarMensajePWA = async msg => {
    try {
      if (!/^VINCULO_/.test(String(msg?.type))) reconciliarConfigArranque();
      // Cola exclusiva: ninguna operación pisa la configuración temporal de
      // otra (conLista) ni dos escrituras locales/nube se cruzan. Las
      // lecturas puras van fuera para no bloquear la pantalla.
      if (MENSAJES_FUERA_DE_COLA.has(String(msg?.type))) return await handle(msg);
      return await enColaGlobal(() => handle(msg));
    } catch (e) {
      return {ok:false,error:String(e?.message||e).replace(/^Error:\s*/,"")};
    }
  };
})();
