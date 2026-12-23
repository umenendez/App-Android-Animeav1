const ESTADOS = [
  { value: "-", label: "Viendo" },
  { value: "✔", label: "Visto" },
  { value: "✖", label: "Sin ver" },
  { value: "📉", label: "Dropeado" },
  { value: "@", label: "Por ver" },
];

// Se preservan tal cual las opciones del Sheet, incluyendo mayúsculas/acentos
const GENEROS_BASE = [
  "ISEKAI", "SHOUNEN", "EL RESTO", "ROMANCE", "(._.)", "PELICULA",
  "NOVELA", "MANGA / MANWHA", "SLICE OF LIFE", "FANTASÍA", "MONOGATARI",
];

// --- Géneros: varios por anime, separados por coma en la columna A -------------
const unico = (a) => [...new Set(a)];
const parseGeneros = (s) => unico(String(s || "").split(",").map((g) => g.trim()).filter(Boolean));
const limpiarGenero = (s) => String(s || "").replace(/,/g, " ").replace(/\s+/g, " ").trim().toLocaleUpperCase("es");
// Cada lista tiene su propio catálogo de géneros ("generos:<id de la lista>").
let catalogo = GENEROS_BASE.slice();
let catalogoListaId; // undefined = aún no se ha cargado ninguno
const claveCatalogoDe = (id) => (id ? `generos:${id}` : "generos");
function leerCatalogoGuardado(id) {
  try {
    const c = JSON.parse(localStorage.getItem(claveCatalogoDe(id)) || "null");
    if (Array.isArray(c) && c.length) return unico(c);
  } catch (e) {}
  return null;
}
function guardarCatalogoDe(id, lista) { try { localStorage.setItem(claveCatalogoDe(id), JSON.stringify(lista)); } catch (e) {} }
function cargarCatalogo(listaId) {
  const id = listaId || null;
  const cambioDeLista = catalogoListaId !== undefined && catalogoListaId !== id;
  catalogoListaId = id;
  let guardado = leerCatalogoGuardado(id);
  if (!guardado && id) {
    // Antes el catálogo era uno solo para todas las listas: la primera lista que se abre
    // tras actualizar lo hereda; las demás empiezan con los géneros base.
    try {
      if (!localStorage.getItem("generosMigrado")) {
        localStorage.setItem("generosMigrado", "1");
        guardado = leerCatalogoGuardado(null);
        if (guardado) guardarCatalogoDe(id, guardado);
      }
    } catch (e) {}
  }
  catalogo = guardado || GENEROS_BASE.slice();
  // Un filtro por géneros de otra lista podría dejar esta vacía
  if (cambioDeLista && filtroGeneros.size) { filtroGeneros.clear(); guardarFiltros(); }
}
function guardarCatalogo() { guardarCatalogoDe(catalogoListaId, catalogo); }
// Los géneros que ya están en la hoja siempre aparecen en el catálogo
function sincronizarCatalogo() {
  todosLosAnimes.forEach((a) => parseGeneros(a.genre).forEach((g) => { if (!catalogo.includes(g)) catalogo.push(g); }));
  guardarCatalogo();
}

const $ = (id) => document.getElementById(id);
const cargandoEl = $("cargando");
const errorEl = $("error");
const vacioEl = $("vacio");
const bienvenidaEl = $("bienvenida");
const filtrosEl = document.querySelector(".filtros");
const listaEl = $("lista");
const contadorPortadasEl = $("contadorPortadas");
const chipsEl = $("chips");
// La rueda del ratón desliza los filtros (Viendo, Por ver…) hacia los lados
chipsEl.addEventListener("wheel", (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && chipsEl.scrollWidth > chipsEl.clientWidth) { chipsEl.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });
const busquedaEl = $("busqueda");
const filtroGeneroEl = $("filtroGenero");
const ordenEl = $("orden");
const precargarBtn = $("precargarPortadas");
const guardarPortadasEl = $("guardarPortadas");
const borrarPortadasBtn = $("borrarPortadas");
const precargarStatusEl = $("precargarStatus");
const fillCoversBtn = $("fillCovers");
const fillStatusEl = $("fillStatus");
const migrateFlvBtn = $("migrateFlv");
const migrateStatusEl = $("migrateStatus");
const agregarPanelEl = $("agregarPanel");
const agregarUrlEl = $("agregarUrl");
const agregarBtnEl = $("agregarBtn");
const agregarStatusEl = $("agregarStatus");
const listasPanelEl = $("listasPanel");
const listasContenidoEl = $("listasContenido");
const listaNombreEl = $("listaNombre");
const listaUrlEl = $("listaUrl");
const listaGuardarBtnEl = $("listaGuardarBtn");
const listaStatusEl = $("listaStatus");

let todosLosAnimes = [];
let modoEdicion = false;
let modoAgrupar = false;
const seleccionAgrupar = new Set();
const dlgGrupoEl = $("dlgGrupo");
let filtroEstado = "-"; // por defecto: viendo
let filtroPendientes = false; // solo series en «Viendo» con capítulos publicados que no has visto
let filtroGeneros = new Set(); // filtro múltiple: el anime debe tener TODOS los seleccionados (y puede tener más)
const panelGenerosEl = $("panelGeneros");
const dlgGenerosEl = $("dlgGeneros");
const dlgEditarEl = $("dlgEditar");

// true mientras se muestra la lista guardada y se espera la de la hoja: las filas podrían
// haber cambiado, así que las escrituras por fila esperan a la lista actualizada.
let refrescandoLista = false;
let listaCargadaId = null; // lista cuyos datos hay ahora en todosLosAnimes (null = ninguna cargada)
let cargaSeq = 0;          // generación de carga: descarta respuestas viejas
let recargaExternaPendiente = false;

// --- Indicador de sincronización ---------------------------------------------
// Punto en la cabecera: verde = sincronizado, ámbar pulsante = hay escrituras
// en curso, rojo = la última escritura falló (o no hay conexión) y queda
// pendiente hasta que otra escritura salga bien.
let escriturasSyncEnCurso = 0;
let errorSyncPendiente = false;
let sinConexionSync = typeof navigator !== "undefined" && navigator.onLine === false;

function esEscrituraSync(tipo) {
  const t = String(tipo || "");
  if (/^(UPDATE_|ADD_|DELETE_|RENAME_|MIGRATE_|VINCULO_)/.test(t)) return true;
  if (/^NUBE_/.test(t)) {
    // De la nube solo cuentan las escrituras, no las lecturas/consultas.
    return !["NUBE_ESTADO", "NUBE_LISTAR", "NUBE_MIEMBROS", "NUBE_ESPERAR_SYNC", "NUBE_ENLACE"].includes(t);
  }
  return [
    "CREATE_GROUP", "SET_GROUP_MEMBERS", "UNGROUP", "SWITCH_LISTA",
    "REGISTER_ANIME", "RESOLVER_SECUELA", "SAVE_CONFIG", "FILL_COVERS",
    "PUSH_ACTIVAR", "PUSH_DESACTIVAR", "PUSH_SINCRONIZAR",
    "LOGIN", "CAMBIAR_CUENTA",
    "ACTUALIZAR_FUENTE", "BORRAR_FUENTE", "IMPORTAR_FUENTES",
    "SET_AVISOS", "SET_ICONO",
  ].includes(t);
}

let estadoSyncBase = "cargando"; // cargando | ok | sin-sesion | error
function pintarEstadoSync() {
  const elSync = $("estadoSync");
  if (!elSync) return;
  const sinConexion = sinConexionSync || (typeof navigator !== "undefined" && navigator.onLine === false);
  let estado, titulo;
  if (escriturasSyncEnCurso > 0) {
    estado = "sincronizando";
    titulo = "Sincronizando…";
  } else if (errorSyncPendiente || sinConexion) {
    estado = "error";
    titulo = sinConexion
      ? "Sin conexión: hay cambios pendientes de sincronizar"
      : "Error de sincronización: el último cambio no se pudo guardar";
  } else if (estadoSyncBase === "sin-sesion") {
    estado = "error";
    titulo = "Sin sesión: inicia sesión con Google para sincronizar tu lista";
  } else if (estadoSyncBase === "cargando") {
    estado = "sincronizando";
    titulo = "Cargando tu lista…";
  } else if (estadoSyncBase === "error") {
    estado = "error";
    titulo = "No se pudo cargar tu lista";
  } else {
    estado = "ok";
    titulo = "Sincronizado";
  }
  elSync.className = `estado-sync ${estado}`;
  elSync.title = titulo;
  elSync.setAttribute("aria-label", `Estado de sincronización: ${titulo.charAt(0).toLowerCase()}${titulo.slice(1)}`);
}
window.addEventListener("offline", () => { sinConexionSync = true; pintarEstadoSync(); });
window.addEventListener("online", () => { sinConexionSync = false; pintarEstadoSync(); });

const MENSAJES_LECTURA = new Set([
  "GET_CONFIG", "GET_LISTAS", "GET_LISTAS_CONTENIDO", "GET_ANIME_LIST", "GET_CLIENT_ID", "GET_CAPITULOS",
  "GET_FUENTES", "GET_RECUPERACION", "GET_CONFLICTOS_NUBE", "EXPORT_LISTA",
  "EXPORT_LISTA_LOCAL", "EXPORTAR_RESPALDO", "CAP_EXISTE", "LOGIN",
  "NUBE_ESTADO", "NUBE_LISTAR", "NUBE_MIEMBROS", "NUBE_ENLACE", "NUBE_ESPERAR_SYNC",
  "PUSH_ESTADO", "PUSH_SINCRONIZAR", "PUSH_PRUEBA",
]);
async function enviarMensaje(msg) {
  // Mientras se refresca la caché, ninguna mutación: las filas pueden cambiar.
  if (refrescandoLista && !MENSAJES_LECTURA.has(String(msg?.type || ""))) return { ok: false, error: "SINCRONIZANDO" };
  const delegar = () => (typeof window.enviarMensajePWA === "function"
    ? window.enviarMensajePWA(msg)
    : Promise.resolve({ ok: false, error: "SIN_RESPUESTA" }));
  if (!esEscrituraSync(msg?.type)) return delegar();
  escriturasSyncEnCurso++;
  pintarEstadoSync();
  try {
    const res = await delegar();
    if (res?.ok) {
      errorSyncPendiente = false;
      // Push al día tras cualquier cambio (con debounce y revalidación).
      if (!/^PUSH_/.test(String(msg?.type || ""))) { try { sincronizarPush(); } catch (e) {} }
    }
    else if (!/YA_EXISTE|SINCRONIZANDO/.test(String(res?.error || ""))) errorSyncPendiente = true;
    return res;
  } catch (e) {
    errorSyncPendiente = true;
    throw e;
  } finally {
    escriturasSyncEnCurso = Math.max(0, escriturasSyncEnCurso - 1);
    pintarEstadoSync();
  }
}
pintarEstadoSync();

// --- Cambios de otra pestaña y recarga suave -----------------------------------
// pwa-api.js avisa con «anime:datos-externos» (BroadcastChannel/storage) y
// Descubrir/panel-bridge puede pedir «anime:recargar-suave» tras añadir una
// serie, en vez de recargar la página. Nunca se pisa una edición en curso:
// la recarga queda pendiente hasta cerrar el diálogo o soltar el campo.
let tmrRecargaExterna = null;
let panelAnimeVisible = true; // la carcasa avisa con panel-visible
let recargasSuavesPendientes = []; // detalles {serie,row,listaId} o {} genérica
window.addEventListener("anime-biblioteca:panel-visible", (e) => {
  panelAnimeVisible = e.detail?.visible !== false;
  if (panelAnimeVisible && recargasSuavesPendientes.length) {
    const detalles = recargasSuavesPendientes;
    recargasSuavesPendientes = [];
    // Tras la transición de paneles, en tiempo ocioso: repintar la lista
    // entera justo al deslizar era la congelación al volver a Anime.
    setTimeout(() => detalles.forEach(aplicarRecargaSuave), 380);
  }
});
function enOcioso(fn) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout: 1200 });
  else setTimeout(fn, 60);
}
// Estado/capítulo tolerantes del alta desde Descubrir (mismos campos que
// acepta pwa-api.js en ADD_SERIE_COMPLETA): estado|state|estadoSerie|status
// con símbolo o etiqueta, y ultimoCapituloUrl|lastEpisodeUrl (URL) o
// ultimoCapitulo|capitulo|chapter|episode|episodio|progreso|progress
// (URL o número; con ficha AnimeAV1 el número se convierte en enlace).
function estadoDePayloadDescubrir(serie) {
  const etiquetas = {
    "-": "-", "✔": "✔", "✖": "✖", "📉": "📉", "@": "@",
    viendo: "-", watching: "-", current: "-", repeating: "-",
    visto: "✔", vista: "✔", completado: "✔", completed: "✔",
    "sin ver": "✖", dropeado: "📉", abandonado: "📉", dropped: "📉",
    "por ver": "@", pendiente: "@", planning: "@",
  };
  for (const campo of ["estado", "state", "estadoSerie", "status"]) {
    const v = serie?.[campo];
    if (typeof v !== "string" || !v.trim()) continue;
    const s = v.trim();
    if (etiquetas[s]) return etiquetas[s];
    const clave = normalizar(s).replace(/\s+/g, " ").trim();
    if (etiquetas[clave]) return etiquetas[clave];
  }
  return "@"; // como siempre si no viene un estado válido
}
function ultimoDePayloadDescubrir(serie) {
  for (const campo of ["lastEpisodeUrl", "ultimoCapituloUrl", "ultimoCapitulo", "capitulo", "chapter", "episode", "episodio", "progreso", "progress"]) {
    const v = serie?.[campo];
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) continue;
    if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) return { lastEpisodeUrl: v.trim() };
    const m = String(v).trim().match(/^(?:cap(?:[ií]tulo)?\.?\s*)?(\d+(?:[.,]\d+)?)$/i);
    if (!m) continue;
    const n = parseFloat(m[1].replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) continue;
    const ficha = String(serie?.url || "").trim().match(/^(https?:\/\/(?:www\.)?animeav1\.com\/media\/[^/?#]+)\/?$/i);
    if (ficha && Number.isInteger(n)) return { lastEpisodeUrl: `${ficha[1]}/${n}` };
    return { lastEpisodeUrl: "", capitulo: n };
  }
  return { lastEpisodeUrl: "" };
}
function aplicarRecargaSuave(detalle = {}) {
  if (edicionEnCurso()) { recargaExternaPendiente = true; return; }
  const serie = detalle?.serie;
  const destino = detalle?.listaId || listaCargadaId;
  // Alta en la lista que se está viendo: se inserta en memoria y se
  // repinta en ocioso, sin releer Sheets/D1 ni recargar la página.
  if (serie && destino && destino === listaCargadaId && todosLosAnimes.length) {
    enOcioso(() => {
      if (!buscarDuplicado({ url: serie.url, title: serie.title })) {
        const ultimo = ultimoDePayloadDescubrir(serie);
        todosLosAnimes.push({
          row: Number.isInteger(detalle.row) ? detalle.row : Math.max(1, ...todosLosAnimes.map((a) => Number(a.row) || 1)) + 1,
          title: serie.title, url: serie.url || "", status: estadoDePayloadDescubrir(serie),
          genre: serie.genre || "", score: serie.score || "", cover: serie.cover || "",
          lastEpisodeUrl: ultimo.lastEpisodeUrl, group: "", isGroup: false,
          ...(ultimo.capitulo ? { capitulo: ultimo.capitulo } : {}),
          ...(serie.tipo ? { tipo: serie.tipo } : {}), ...(serie.format ? { format: serie.format } : {}),
          ...(Number.isInteger(serie.anilistId) ? { anilistId: serie.anilistId } : {}),
        });
        sincronizarCatalogo();
        render();
        guardarListaCache();
      }
    });
    return;
  }
  // Alta en otra lista: la vista actual no cambia, nada que repintar.
  if (serie && destino && listaCargadaId && destino !== listaCargadaId) return;
  enOcioso(() => cargar({ sinSync: true }));
}
// panel-bridge lo llama tras añadir desde Descubrir. Si Anime no es el
// panel visible, queda pendiente hasta que el usuario desliza a él.
window.__recargarAnimeSuave = (detalle = {}) => {
  if (!panelAnimeVisible) { recargasSuavesPendientes.push(detalle); return; }
  setTimeout(() => aplicarRecargaSuave(detalle), 60);
};
function edicionEnCurso() {
  try {
    if (document.querySelector("dialog[open]")) return true;
    const a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return true;
    if (typeof seleccionMover !== "undefined" && seleccionMover.size) return true;
    if (seleccionAgrupar.size) return true;
    if (typeof importandoEnActiva !== "undefined" && importandoEnActiva) return true;
    if (typeof moviendoSerie !== "undefined" && moviendoSerie) return true;
  } catch (e) {}
  return false;
}
function programarRecargaSuave(motivo) {
  clearTimeout(tmrRecargaExterna);
  tmrRecargaExterna = setTimeout(() => {
    if (edicionEnCurso()) {
      if (!recargaExternaPendiente) toast("La lista cambió en otra pestaña: se recargará al terminar lo que estás haciendo.", 3500);
      recargaExternaPendiente = true;
      return;
    }
    recargaExternaPendiente = false;
    cargar({ sinSync: true });
  }, 400);
}
window.addEventListener("anime:datos-externos", () => programarRecargaSuave("externo"));
window.addEventListener("anime:recargar-suave", (e) => window.__recargarAnimeSuave(e.detail || {}));
document.addEventListener("focusout", () => { if (recargaExternaPendiente) programarRecargaSuave("pendiente"); });
document.addEventListener("close", () => { if (recargaExternaPendiente) programarRecargaSuave("pendiente"); }, true);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && recargaExternaPendiente) programarRecargaSuave("pendiente");
});

// --- Recuperación de datos corruptos -------------------------------------------
// Si pwa-api.js detecta datos corruptos no los sobrescribe: aquí se ofrece
// descargar la copia cruda y restaurar el respaldo si es válido.
function descargarTexto(nombreArchivo, texto) {
  const blob = new Blob([texto], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: nombreArchivo });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function mostrarRecuperacion(recuperacion) {
  const rec = Array.isArray(recuperacion) ? recuperacion : [];
  if (!rec.length || typeof syncEl === "undefined" || !syncEl) return false;
  syncEl.innerHTML = "";
  syncEl.append(el("span", { textContent: "Hay datos dañados en este dispositivo y están en modo solo lectura (no se han sobrescrito). Descarga la copia cruda o restaura el respaldo si es válido." }));
  for (const item of rec) {
    const descargar = el("button", { className: "btn-mini", type: "button", textContent: `Descargar copia (${item.clave})` });
    descargar.addEventListener("click", async () => {
      const r = await enviarMensaje({ type: "EXPORTAR_RESPALDO", clave: item.clave });
      if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
      descargarTexto("respaldo-" + String(item.clave).replace(/[^a-z0-9_-]+/gi, "_") + ".json", r.contenido);
    });
    syncEl.append(descargar);
    if (item.respaldoValido && item.respaldoClave) {
      const restaurar = el("button", { className: "btn-mini", type: "button", textContent: "Restaurar respaldo válido" });
      restaurar.addEventListener("click", async () => {
        if (!confirm("Se sustituirá el dato dañado por el respaldo válido guardado. ¿Continuar?")) return;
        const r = await enviarMensaje({ type: "RESTAURAR_RESPALDO", clave: item.respaldoClave });
        if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
        toast("Respaldo restaurado");
        cargar();
      });
      syncEl.append(restaurar);
    }
  }
  syncEl.hidden = false;
  return true;
}

function el(tag, props = {}, ...hijos) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  hijos.forEach((h) => h && n.append(h));
  return n;
}

// normalizar() se llama una vez por serie en cada tecla del buscador, así que
// sin memoizar se vuelve a descomponer Unicode de toda la lista mientras se
// escribe. La caché va por texto de origen y se vacía si creciera sin control.
const cacheNormalizar = new Map();
function normalizar(s) {
  const k = String(s || "");
  let v = cacheNormalizar.get(k);
  if (v === undefined) {
    v = k.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
    if (cacheNormalizar.size > 4000) cacheNormalizar.clear();
    cacheNormalizar.set(k, v);
  }
  return v;
}

/*__V15_PURE_START__*/
// Funciones puras (sin DOM ni localStorage) de la v1.5: orden de la lista,
// estado del capítulo siguiente y texto del estado push. Se pueden extraer
// entre estos marcadores y probar tal cual con Node.
const ORDENES_LISTA = ["score-desc", "score-asc", "title-asc", "title-desc", "recientes", "pendientes"];
function normalizarTituloOrden(s) {
  return String(s || "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}
function claveActividadSerie(serie) {
  const url = String(serie?.url || "").trim();
  if (url) return url;
  const titulo = normalizarTituloOrden(serie?.title).replace(/\s+/g, " ").trim();
  return titulo ? `titulo:${titulo}` : "";
}
// Claves ya resueltas de un elemento (serie o colección representante):
// { nota, pendiente, actividad, titulo, tituloNorm, row, posicion }.
// `ctx` puede ser una función item->claves o un objeto { a, b } con las
// claves de cada lado; sin ctx se leen del propio elemento (nota desde
// `nota` o desde `score`, título desde `titulo` o `title`).
function clavesOrdenPuras(item, ctx, lado) {
  let c = null;
  if (typeof ctx === "function") c = ctx(item);
  else if (ctx && typeof ctx === "object" && (ctx.a || ctx.b)) c = ctx[lado];
  const fuente = c && typeof c === "object" ? { ...item, ...c } : (item || {});
  let nota = fuente.nota;
  if (nota === undefined) {
    const n = parseFloat(String(fuente.score ?? "").replace(",", "."));
    nota = Number.isFinite(n) && n > 0 ? Math.min(10, n) : null;
  }
  const titulo = String(fuente.titulo ?? fuente.title ?? "");
  const actividad = Number(fuente.actividad);
  const row = Number(fuente.row);
  const posicion = Number(fuente.posicion);
  return {
    nota: Number.isFinite(nota) ? nota : null,
    pendiente: !!fuente.pendiente,
    actividad: Number.isFinite(actividad) && actividad > 0 ? actividad : null,
    titulo,
    tituloNorm: typeof fuente.tituloNorm === "string" ? fuente.tituloNorm : normalizarTituloOrden(titulo),
    row: Number.isFinite(row) ? row : null,
    posicion: Number.isFinite(posicion) ? posicion : 0,
  };
}
function compararRecientesPuro(a, b) {
  if (a.actividad !== null || b.actividad !== null) {
    if (a.actividad === null) return 1; // con actividad registrada, primero
    if (b.actividad === null) return -1;
    if (a.actividad !== b.actividad) return b.actividad - a.actividad;
  } else if (a.row !== null || b.row !== null) {
    // Sin actividad: las añadidas después van en filas más altas.
    const d = (b.row ?? -Infinity) - (a.row ?? -Infinity);
    if (d) return d;
  }
  if (a.row !== null && b.row !== null && a.row !== b.row) return b.row - a.row;
  return a.posicion - b.posicion;
}
function compararOrden(orden, itemA, itemB, ctx) {
  const a = clavesOrdenPuras(itemA, ctx, "a");
  const b = clavesOrdenPuras(itemB, ctx, "b");
  switch (orden) {
    case "score-desc":
    case "score-asc": {
      if (a.nota === null) return b.nota === null ? a.posicion - b.posicion : 1; // sin nota, al final en ambos sentidos
      if (b.nota === null) return -1;
      const d = orden === "score-desc" ? b.nota - a.nota : a.nota - b.nota;
      return d || a.posicion - b.posicion;
    }
    case "title-asc":
    case "title-desc": {
      const d = a.tituloNorm.localeCompare(b.tituloNorm, "es");
      return (orden === "title-asc" ? d : -d) || a.posicion - b.posicion;
    }
    case "recientes":
      return compararRecientesPuro(a, b);
    case "pendientes": {
      if (a.pendiente !== b.pendiente) return a.pendiente ? -1 : 1;
      return compararRecientesPuro(a, b);
    }
    default:
      return a.posicion - b.posicion;
  }
}
// ¿Hay capítulo siguiente confirmado? Solo se ofrece abrirlo si está
// confirmado; sin comprobar se ofrece reintentar, nunca abrir a ciegas.
function estadoSiguienteCapitulo({ status, sig, esFuenteExterna, existeFuente, max, n } = {}) {
  if (status !== "-" || !sig) return { estado: "sin-siguiente", mostrar: false };
  if (esFuenteExterna) {
    if (existeFuente === true) return { estado: "confirmado", mostrar: true };
    if (existeFuente === false) return { estado: "no-publicado", mostrar: false };
    return { estado: "sin-comprobar", mostrar: false };
  }
  if (Number.isFinite(max) && Number.isFinite(n)) {
    return n <= max
      ? { estado: "confirmado", mostrar: true }
      : { estado: "no-publicado", mostrar: false };
  }
  return { estado: "sin-comprobar", mostrar: false };
}
// Texto honesto del estado push a partir de PUSH_ESTADO. `extra`:
// { registrando, nombreLista, aviso } (aviso = texto breve ya calculado).
// Nunca dice «activas» a secas si el Worker no confirma el registro, y
// nunca incluye endpoints ni claves.
function textoEstadoPush(r, extra = {}) {
  const aviso = extra?.aviso ? ` ${extra.aviso}` : "";
  if (extra?.registrando) return "Registrando las notificaciones en este dispositivo y en el Worker…";
  if (!r) return "No se pudo comprobar el estado de las notificaciones.";
  if (r.soportado === false) {
    return "Este navegador no admite notificaciones push (en iPhone, solo con la app añadida a la pantalla de inicio).";
  }
  if (!r.ok) return "No se pudo comprobar el estado de las notificaciones.";
  if (r.caducado) {
    return `La suscripción de este dispositivo caducó o fue revocada: vuelve a activar las notificaciones para registrarla de nuevo.${aviso}`;
  }
  if (r.permiso === "denied" && !r.activo) {
    return "Bloqueadas en el navegador: permítelas en los ajustes del sitio y vuelve a activarlas.";
  }
  if (!r.activo) return "Desactivadas.";
  const lista = extra?.nombreLista ? ` · se sigue la lista «${extra.nombreLista}»` : "";
  if (r.registradoWorker === false || r.errorWorker) {
    const detalle = r.errorWorker ? ` (${String(r.errorWorker).slice(0, 160)})` : "";
    return `⚠ Suscripción guardada en este dispositivo, pero el Worker no confirma el registro${detalle}: los avisos pueden no llegar. Pulsa «Re-sincronizar series» o desactiva y vuelve a activar.${lista}${aviso}`;
  }
  if (r.registradoWorker === true) {
    const ts = Number(r.ultimaSync);
    const cuando = Number.isFinite(ts) && ts > 0
      ? `última sincronización: ${new Date(ts).toLocaleString("es-ES")}`
      : "aún sin sincronización registrada";
    const series = Number.isFinite(Number(r.series)) && r.series !== null && r.series !== undefined
      ? ` · ${Number(r.series)} ${Number(r.series) === 1 ? "serie seguida" : "series seguidas"}`
      : "";
    return `Activas y registradas en el Worker · ${cuando}${series}${lista}.${aviso}`;
  }
  return `Suscripción guardada en este dispositivo; el Worker aún no ha confirmado el registro, así que los avisos pueden no llegar. Pulsa «Re-sincronizar series» para comprobarlo.${lista}${aviso}`;
}
/*__V15_PURE_END__*/

// --- Actividad reciente (orden «Recientes primero») ---------------------------
// Mapa local { clave: ts } con la última vez que se tocó cada serie en este
// dispositivo (guardar un cambio u abrir el siguiente capítulo). Sin
// actividad se desempata por fila descendente en compararOrden.
let actividadSeriesCache = null;
function cargarActividadSeries() {
  if (actividadSeriesCache) return actividadSeriesCache;
  let mapa = {};
  try {
    const bruto = JSON.parse(localStorage.getItem("actividadSeries") || "{}");
    if (bruto && typeof bruto === "object" && !Array.isArray(bruto)) mapa = bruto;
  } catch (e) {}
  actividadSeriesCache = mapa;
  return mapa;
}
function registrarActividad(serie) {
  const clave = claveActividadSerie(serie);
  if (!clave) return;
  const mapa = cargarActividadSeries();
  mapa[clave] = Date.now();
  const claves = Object.keys(mapa);
  if (claves.length > 1000) {
    claves.sort((x, y) => (Number(mapa[y]) || 0) - (Number(mapa[x]) || 0))
      .slice(1000).forEach((k) => delete mapa[k]); // se quedan las ~1000 más recientes
  }
  try { localStorage.setItem("actividadSeries", JSON.stringify(mapa)); } catch (e) {}
}
function actividadDeSerie(serie) {
  const ts = Number(cargarActividadSeries()[claveActividadSerie(serie)]);
  return Number.isFinite(ts) && ts > 0 ? ts : null;
}

// --- Aviso temporal ----------------------------------------------------------

const toastEl = $("toast");
let toastTimer;
function toast(texto, ms = 1800) {
  toastEl.textContent = texto;
  toastEl.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("visible"), ms);
}
// Toast con un botón de acción (p. ej. «Deshacer»): el botón va dentro de
// #toast y solo se puede tocar mientras el aviso está visible.
function toastAccion(texto, etiqueta, accion, ms = 6000) {
  toastEl.textContent = "";
  const boton = el("button", { className: "toast-accion", type: "button", textContent: etiqueta });
  boton.setAttribute("aria-label", `${etiqueta}: ${texto}`);
  boton.addEventListener("click", () => {
    clearTimeout(toastTimer);
    toastEl.classList.remove("visible");
    Promise.resolve().then(accion).catch(() => toast("No se pudo completar la acción"));
  });
  toastEl.append(el("span", { textContent: texto }), boton);
  toastEl.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("visible"), ms);
}

// Pila de acciones deshacibles (eliminar/mover, también varias): el aviso
// ofrece deshacer la última y, al hacerlo, la anterior, hasta vaciarla.
// Cada acción captura su foto con la posición original, así la serie vuelve
// a su sitio y no al final de la lista.
const pilaDeshacer = [];
function ofrecerDeshacer() {
  const ultima = pilaDeshacer[pilaDeshacer.length - 1];
  if (!ultima) return;
  toastAccion(ultima.texto, "Deshacer", async () => {
    const i = pilaDeshacer.indexOf(ultima);
    if (i >= 0) pilaDeshacer.splice(i, 1);
    await ultima.accion();
    ofrecerDeshacer(); // si queda otra, se ofrece seguida
  }, 8000);
}
function registrarDeshacer(texto, accion) {
  pilaDeshacer.push({ texto, accion });
  if (pilaDeshacer.length > 10) pilaDeshacer.shift();
  ofrecerDeshacer();
}
// Foto completa de una serie con su posición en la lista cargada (índice,
// fila y vecinos) para restaurarla donde estaba al deshacer.
function fotoSerie(anime) {
  const indice = todosLosAnimes.indexOf(anime);
  const vecino = (a) => (a ? { title: a.title || "", url: a.url || "" } : null);
  return {
    title: anime.title, url: anime.url, score: anime.score, status: anime.status,
    genre: anime.genre, cover: anime.cover, lastEpisodeUrl: anime.lastEpisodeUrl,
    group: anime.group, isGroup: anime.isGroup, anilistId: anime.anilistId, groupId: anime.groupId,
    ...(anime.tipo ? { tipo: anime.tipo } : {}), ...(anime.format ? { format: anime.format } : {}),
    ...(Number(anime.capitulo) > 0 ? { capitulo: Number(anime.capitulo) } : {}),
    posicion: {
      indice: indice >= 0 ? indice : null,
      fila: Number.isInteger(Number(anime.row)) ? Number(anime.row) : null,
      despuesDe: indice > 0 ? vecino(todosLosAnimes[indice - 1]) : null,
      antesDe: indice >= 0 && indice < todosLosAnimes.length - 1 ? vecino(todosLosAnimes[indice + 1]) : null,
    },
  };
}

// --- Duplicados al añadir ------------------------------------------------------
// URL comparable: siempre https, sin «www.», sin barra final y sin query/hash.
function normalizarUrlSerie(u) {
  let s = String(u || "").trim();
  if (!s) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let x;
  try { x = new URL(s); } catch (e) { return ""; }
  if (x.protocol !== "http:" && x.protocol !== "https:") return "";
  const host = x.host.toLowerCase().replace(/^www\./, "");
  const ruta = x.pathname.replace(/\/+$/, "");
  return `https://${host}${ruta}`;
}
// Título comparable: sin acentos ni mayúsculas (normalizar), sin signos y con
// los espacios múltiples reducidos a uno.
function normalizarTituloSerie(t) {
  return normalizar(t).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}
// Busca en la lista una serie con la misma URL, el mismo título normalizado o
// un título muy parecido. El parecido es conservador (Jaccard de tokens
// >= 0.8 y al menos 3 tokens en el título más corto), para que «Frieren» y
// «Frieren 2», o «Sousou no Frieren» y «Sousou no Frieren 2» (3/4 = 0.75),
// NO cuenten como duplicado.
function buscarDuplicado({ url, title } = {}, lista = todosLosAnimes) {
  const series = (Array.isArray(lista) ? lista : []).filter((a) => a && !a.isGroup);
  const urlNorm = normalizarUrlSerie(url);
  if (urlNorm) {
    const porUrl = series.find((a) => normalizarUrlSerie(a.url) === urlNorm);
    if (porUrl) return { anime: porUrl, motivo: "url" };
  }
  const tituloNorm = normalizarTituloSerie(title);
  if (!tituloNorm) return null;
  const porTitulo = series.find((a) => normalizarTituloSerie(a.title) === tituloNorm);
  if (porTitulo) return { anime: porTitulo, motivo: "titulo" };
  const tokens = new Set(tituloNorm.split(" "));
  let mejor = null, mejorIndice = 0;
  for (const a of series) {
    const otros = new Set(normalizarTituloSerie(a.title).split(" ").filter(Boolean));
    if (Math.min(tokens.size, otros.size) < 3) continue;
    const comunes = [...tokens].filter((tk) => otros.has(tk)).length;
    const indice = comunes / (tokens.size + otros.size - comunes);
    if (indice >= 0.8 && indice > mejorIndice) { mejor = a; mejorIndice = indice; }
  }
  return mejor ? { anime: mejor, motivo: "parecido" } : null;
}
// Fallo al guardar en el dispositivo (cuota, datos corruptos): pwa-api.js avisa por evento.
window.addEventListener("animeav1:error-guardado", () =>
  toast("No se pudo guardar en este dispositivo (¿sin espacio?). Exporta tu lista a .json por seguridad.", 4500));
// Hay una versión nueva de la PWA instalada (register-sw.js avisa por evento).
window.addEventListener("animeav1:nueva-version", () =>
  toast("Hay una versión nueva de la app: ciérrala y vuelve a abrirla (o recarga) para usarla.", 4500));

// Solo se enlaza/carga lo que sea http/https. Lo demás (javascript:, data:, texto
// suelto de una lista compartida, un JSON importado o una hoja manipulada) se
// muestra sin enlace activo; el dato guardado no se borra ni se modifica.
function urlSegura(u) {
  try {
    const x = new URL(String(u || "").trim());
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
  } catch (e) { return ""; }
}
// Proxy de portadas: config.js (mwProxy, derivado de workerUrl). El respaldo es
// el Worker de siempre, para instalaciones con un config.js antiguo sin mwProxy.
const proxyPortadas = () =>
  String(window.PWA_CONFIG?.mwProxy || window.PWA_CONFIG?.workerUrl || "https://red-violet-9fed.unaxmenendez.workers.dev").trim().replace(/\/+$/, "");

// --- Tema claro / oscuro / automático ----------------------------------------

// El tema se elige en Opciones (selector «Tema»); aquí solo se aplica y se mantiene sincronizado.
function aplicarTema(modo) {
  document.documentElement.dataset.tema = modo;
  const ajT = $("ajTema");
  if (ajT) ajT.value = modo;
}
aplicarTema(document.documentElement.dataset.tema || "auto");

// --- Personalización compartida de la app (carcasa) ---------------------------
// Preferencias comunes a los tres paneles, guardadas por la carcasa en
// localStorage["animeBibliotecaPrefsV1"] y empujadas en vivo por postMessage
// {source:"anime-biblioteca", type:"personalizacion", prefs}, por el evento
// "storage" y por BroadcastChannel. Este panel solo LEE: nunca escribe esa
// clave ni toca datos/sync. Si no existe o está corrupta se usan los valores
// AnimeAV1 de siempre (Aurora compacta, acento carmesí, rejilla).
// El lector es tolerante con el esquema: acepta alias razonables de claves y
// valores (tema/theme, vista/layout, portadas.anime/tamanoPortadas.anime,
// accionesRapidas.anime como array de ids o de {id,visible}, menus.anime como
// mapa de interruptores o array de ids activos, atajos como mapa
// acción -> "ctrl+shift+p") y descarta lo que no entiende sin romper nada.
// Solo los campos presentes en prefs pisan los ajustes locales de Opciones;
// lo no definido sigue mandando el ajuste local de este panel.

/*__PREFS_PURE_START__*/
const PREFS_CLAVE = "animeBibliotecaPrefsV1";
const ACCIONES_RAPIDAS_DEFECTO = ["agregar", "listas", "edicion", "posicionar", "agrupar", "estadisticas", "opciones"];
const ACCIONES_RAPIDAS_CONOCIDAS = [...ACCIONES_RAPIDAS_DEFECTO, "personalizar"];
const MENU_SERIE_IDS = ["abrir", "siguiente", "ultimo", "editar", "generos", "estado", "mover", "agrupar", "copiar-enlace", "eliminar"];
const MENU_COLECCION_IDS = ["abrir", "editar-contenido", "copiar-nombre", "desagrupar"];
const ATAJOS_DEFECTO = {
  anterior: "ctrl+arrowleft", siguiente: "ctrl+arrowright", personalizacion: "ctrl+,",
  buscar: null, agregar: null, listas: null, edicion: null, agrupar: null,
  posicionar: null, estadisticas: null, opciones: null, pendientes: null, vista: null,
};
const prefsEsObjeto = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const prefsTexto = (v) => String(v ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const prefsClave = (v) => prefsTexto(v).replace(/[^a-z0-9]+/g, "");
// Busca una clave sin importar mayúsculas, acentos ni guiones/guiones bajos.
function prefsValor(obj, ...nombres) {
  if (!prefsEsObjeto(obj)) return undefined;
  const buscadas = new Set(nombres.map(prefsClave));
  for (const k of Object.keys(obj)) if (buscadas.has(prefsClave(k))) return obj[k];
  return undefined;
}
function prefsSeccion(obj, ...nombres) {
  const v = prefsValor(obj, ...nombres);
  return prefsEsObjeto(v) ? v : undefined;
}
// Un valor puede venir global o por panel ({anime: …, biblioteca: …}):
// para este panel manda la rama "anime" si existe.
function prefsValorPanel(v) {
  if (!prefsEsObjeto(v)) return v;
  const anime = prefsValor(v, "anime");
  return anime !== undefined ? anime : v;
}
const prefsPrimero = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");
const prefsNumero = (v, min, max) => {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

// Nombres del esquema compartido (theme.js ACENTOS, con variante clara y
// oscura verificada) más alias tolerados. "rojo" es la identidad AnimeAV1:
// en este panel conserva el degradado Aurora en vez de un rojo plano.
const PREFS_ACENTOS_ESQUEMA = {
  rojo: { claro: "#b91c1c", oscuro: "#ff8a8a", relleno: "#b91c1c" },
  azul: { claro: "#1d4ed8", oscuro: "#93c5fd", relleno: "#1d4ed8" },
  verde: { claro: "#15803d", oscuro: "#6ee7a0", relleno: "#15803d" },
  morado: { claro: "#7e22ce", oscuro: "#d8b4fe", relleno: "#7e22ce" },
  naranja: { claro: "#c2410c", oscuro: "#fdba74", relleno: "#c2410c" },
};
const PREFS_COLORES = {
  rojo: "#b91c1c", carmesi: "#be123c", rosa: "#db2777", violeta: "#7c3aed", morado: "#7e22ce",
  azul: "#1d4ed8", turquesa: "#0d9488", verde: "#15803d", naranja: "#c2410c",
  dorado: "#d97706", amarillo: "#d97706", gris: "#64748b",
};
function normalizarColorPrefs(v) {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (PREFS_COLORES[prefsTexto(s)]) return PREFS_COLORES[prefsTexto(s)];
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const h = hex[1];
    return "#" + (h.length === 3 ? [...h].map((c) => c + c).join("") : h);
  }
  const rgb = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (rgb) return "#" + rgb.slice(1).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("");
  return null;
}
// Deriva acento/acento-2/acento-3 y el degradado desde un solo color,
// girando el tono como hace Aurora (carmesí -> rosa -> violeta) y acotando
// la luminosidad para que el acento se lea como texto y el blanco sobre el
// degradado contraste también con acentos claros.
function derivarAcentosPrefs(hex) {
  const base = normalizarColorPrefs(hex);
  if (!base) return null;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const aHex = (hh, ss, ll) => {
    const c = (1 - Math.abs(2 * ll - 1)) * ss, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = ll - c / 2;
    const rgb = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x]
      : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
    return "#" + rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("");
  };
  const acotar = (ll, lo, hi) => Math.min(hi, Math.max(lo, ll));
  return {
    acento: aHex(h, s, acotar(l, 0.34, 0.6)),
    acento2: aHex((h + 30) % 360, s, acotar(l + 0.04, 0.38, 0.62)),
    acento3: aHex((h + 62) % 360, s, acotar(l + 0.08, 0.4, 0.64)),
    grad: [aHex(h, s, acotar(l * 0.78, 0.22, 0.42)), aHex((h + 30) % 360, s, acotar(l * 0.85, 0.24, 0.44)),
      aHex((h + 62) % 360, s, acotar(l * 0.9, 0.26, 0.46))],
  };
}

const PREFS_ALIAS_ACCION = {
  anadir: "agregar", add: "agregar", nuevo: "agregar", "agregar-anime": "agregar",
  "mis-listas": "listas", lista: "listas", editar: "edicion", "modo-edicion": "edicion",
  posicionador: "posicionar", ranking: "posicionar", grupos: "agrupar", "crear-grupos": "agrupar",
  stats: "estadisticas", ajustes: "opciones", herramientas: "opciones", configuracion: "opciones",
  personalizacion: "personalizar", "personalizar-app": "personalizar", apariencia: "personalizar",
};
const prefsId = (v) => prefsTexto(v).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
function normalizarAccionesRapidas(bruto) {
  const entrada = prefsValorPanel(bruto);
  if (entrada === undefined || entrada === null) return { ids: [...ACCIONES_RAPIDAS_DEFECTO], explicitas: false };
  let lista = null;
  if (Array.isArray(entrada)) {
    lista = [];
    for (const item of entrada) {
      if (typeof item === "string") lista.push(item);
      else if (prefsEsObjeto(item)) {
        const visible = prefsPrimero(prefsValor(item, "visible", "activa", "activo", "mostrar", "enabled"));
        if (visible === false) continue;
        const id = prefsPrimero(prefsValor(item, "id", "accion", "action", "nombre"));
        if (typeof id === "string") lista.push(id);
      }
    }
  } else if (prefsEsObjeto(entrada)) {
    // Mapa de interruptores {agregar:true, listas:false, orden:[…]}
    const orden = prefsValor(entrada, "orden", "order");
    const base = Array.isArray(orden) ? orden.filter((x) => typeof x === "string") : [...ACCIONES_RAPIDAS_CONOCIDAS];
    lista = base.filter((id) => {
      const canon = PREFS_ALIAS_ACCION[prefsId(id)] || prefsId(id);
      const v = prefsValor(entrada, id, canon);
      return v === undefined ? Array.isArray(orden) : !!v && prefsValor(v, "visible", "activo") !== false;
    });
    if (!Array.isArray(orden)) lista = lista.filter((id) => ACCIONES_RAPIDAS_DEFECTO.includes(PREFS_ALIAS_ACCION[prefsId(id)] || prefsId(id))
      || prefsValor(entrada, id) === true);
  }
  if (!lista) return { ids: [...ACCIONES_RAPIDAS_DEFECTO], explicitas: false };
  const ids = [];
  for (const brutoId of lista) {
    const id = PREFS_ALIAS_ACCION[prefsId(brutoId)] || prefsId(brutoId);
    if (ACCIONES_RAPIDAS_CONOCIDAS.includes(id) && !ids.includes(id)) ids.push(id);
  }
  // Array presente pero sin ningún id conocido: se trata como corrupto.
  if (!ids.length && lista.length) return { ids: [...ACCIONES_RAPIDAS_DEFECTO], explicitas: false };
  // Nunca dejar la cabecera sin salida: Opciones (o Personalizar) siempre
  // queda visible, aunque prefs pida ocultar todo lo demás.
  if (!ids.includes("opciones") && !ids.includes("personalizar")) ids.push("opciones");
  return { ids, explicitas: true };
}

const PREFS_ALIAS_MENU = {
  "abrir-ficha": "abrir", ver: "abrir", ficha: "abrir", "siguiente-capitulo": "siguiente",
  "ultimo-capitulo": "ultimo", "editar-serie": "editar", genero: "generos",
  "cambiar-estado": "estado", "marcar-visto": "estado", "marcar-viendo": "estado",
  "mover-a-otra-lista": "mover", "crear-grupo": "agrupar", "agrupar-con-otras": "agrupar",
  copiar: "copiar-enlace", "anadir-quitar-series": "editar-contenido", contenido: "editar-contenido",
  miembros: "editar-contenido", "deshacer-grupo": "desagrupar", "eliminar-grupo": "desagrupar",
};
function prefsIdMenu(v, tipo) {
  let id = PREFS_ALIAS_MENU[prefsId(v)] || prefsId(v);
  if (tipo === "coleccion" && (id === "copiar-enlace" || id === "eliminar")) id = id === "eliminar" ? "desagrupar" : "copiar-nombre";
  if (tipo === "coleccion" && id === "editar") id = "editar-contenido";
  return id;
}
function normalizarMenus(bruto) {
  const menus = { activado: true, serie: {}, coleccion: {}, ordenSerie: null, ordenColeccion: null };
  const entrada = prefsValorPanel(bruto);
  if (entrada === undefined || entrada === null) return menus;
  if (entrada === false) { menus.activado = false; return menus; }
  const aplicarLista = (tipo, lista) => {
    const conocidos = tipo === "serie" ? MENU_SERIE_IDS : MENU_COLECCION_IDS;
    const ids = [];
    for (const x of lista) {
      const id = prefsIdMenu(typeof x === "string" ? x : prefsValor(x, "id", "accion"), tipo);
      if (conocidos.includes(id) && !ids.includes(id)) ids.push(id);
    }
    if (!ids.length) return;
    conocidos.forEach((id) => { menus[tipo][id] = ids.includes(id); });
    menus[tipo === "serie" ? "ordenSerie" : "ordenColeccion"] = ids;
  };
  const aplicarMapa = (tipo, mapa) => {
    if (!prefsEsObjeto(mapa)) return;
    const conocidos = tipo === "serie" ? MENU_SERIE_IDS : MENU_COLECCION_IDS;
    for (const k of Object.keys(mapa)) {
      const id = prefsIdMenu(k, tipo);
      if (!conocidos.includes(id)) continue;
      const v = mapa[k];
      menus[tipo][id] = prefsEsObjeto(v) ? prefsValor(v, "visible", "activo", "mostrar") !== false : !!v;
    }
    const orden = prefsValor(mapa, "orden", "order");
    if (Array.isArray(orden)) {
      const ids = orden.map((x) => prefsIdMenu(x, tipo)).filter((id) => conocidos.includes(id));
      if (ids.length) menus[tipo === "serie" ? "ordenSerie" : "ordenColeccion"] = [...new Set(ids)];
    }
  };
  if (Array.isArray(entrada)) { aplicarLista("serie", entrada); aplicarLista("coleccion", entrada); return menus; }
  if (!prefsEsObjeto(entrada)) return menus;
  if (prefsValor(entrada, "activado", "habilitado", "enabled") === false) menus.activado = false;
  // Esquema compartido: menus.contextual apaga el menú entero y
  // menus.copiar la acción de copiar (enlace en series, nombre en grupos).
  if (prefsValor(entrada, "contextual") === false) menus.activado = false;
  if (prefsValor(entrada, "copiar") === false) {
    menus.serie["copiar-enlace"] = false;
    menus.coleccion["copiar-nombre"] = false;
  }
  const serie = prefsValor(entrada, "serie", "series");
  const coleccion = prefsValor(entrada, "coleccion", "colecciones", "grupo", "grupos");
  if (Array.isArray(serie)) aplicarLista("serie", serie); else aplicarMapa("serie", serie);
  if (Array.isArray(coleccion)) aplicarLista("coleccion", coleccion); else aplicarMapa("coleccion", coleccion);
  if (serie === undefined && coleccion === undefined) { aplicarMapa("serie", entrada); aplicarMapa("coleccion", entrada); }
  const ordenRaiz = prefsValor(entrada, "orden", "order");
  if (Array.isArray(ordenRaiz)) {
    for (const tipo of ["serie", "coleccion"]) {
      const clave = tipo === "serie" ? "ordenSerie" : "ordenColeccion";
      if (menus[clave]) continue;
      const conocidos = tipo === "serie" ? MENU_SERIE_IDS : MENU_COLECCION_IDS;
      const ids = [...new Set(ordenRaiz.map((x) => prefsIdMenu(x, tipo)).filter((id) => conocidos.includes(id)))];
      if (ids.length) menus[clave] = ids;
    }
  }
  return menus;
}
// Acciones del menú que se enseñan: las disponibles en ese contexto, menos
// las desactivadas en prefs, en el orden pedido. Abrir/Editar son críticas
// y no se pueden quitar del menú (quedan como alternativa siempre).
function idsMenuVisibles(tipo, menus, disponibles) {
  const forzadas = tipo === "serie" ? ["abrir", "editar"] : ["abrir"];
  const orden = (tipo === "serie" ? menus?.ordenSerie : menus?.ordenColeccion) || [];
  const pos = (id) => { const i = orden.indexOf(id); return i < 0 ? 1e6 : i; };
  return disponibles
    .filter((id) => forzadas.includes(id) || menus?.[tipo]?.[id] !== false)
    .sort((a, b) => pos(a) - pos(b) || disponibles.indexOf(a) - disponibles.indexOf(b));
}

const PREFS_TECLAS = {
  izquierda: "arrowleft", left: "arrowleft", "←": "arrowleft", derecha: "arrowright", right: "arrowright", "→": "arrowright",
  arriba: "arrowup", up: "arrowup", "↑": "arrowup", abajo: "arrowdown", down: "arrowdown", "↓": "arrowdown",
  esc: "escape", intro: "enter", retorno: "enter", espacio: "space", " ": "space",
  suprimir: "delete", borrar: "backspace", inicio: "home", fin: "end",
  "repag": "pageup", "avpag": "pagedown", coma: ",", punto: ".",
};
const PREFS_SHIFT_SIMBOLO = { "/": "?", ",": "<", ".": ">", ";": ":", "'": '"', "[": "{", "]": "}", "\\": "|", "-": "_", "=": "+", "`": "~",
  "1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")" };
// "Ctrl+Shift+P" -> "ctrl+shift+p"; devuelve null si no es un combo válido.
function normalizarCombo(bruto) {
  if (prefsEsObjeto(bruto)) bruto = prefsPrimero(prefsValor(bruto, "combo", "tecla", "atajo", "key", "shortcut"));
  if (typeof bruto !== "string") return null;
  const partes = bruto.split("+").map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return null;
  const mods = new Set();
  let tecla = null;
  for (const parte of partes) {
    const p = prefsTexto(parte);
    if (["ctrl", "control"].includes(p)) mods.add("ctrl");
    else if (["alt", "option", "opcion"].includes(p)) mods.add("alt");
    else if (["shift", "mayus", "mayusculas"].includes(p)) mods.add("shift");
    else if (["meta", "cmd", "command", "win", "super"].includes(p)) mods.add("meta");
    else if (p === "mod") mods.add("mod");
    else if (tecla === null) tecla = PREFS_TECLAS[p] || p;
    else return null; // dos teclas: no es un combo
  }
  if (!tecla || ["ctrl", "alt", "shift", "meta", "mod"].includes(tecla)) return null;
  if (tecla.length === 1 && !"abcdefghijklmnopqrstuvwxyz0123456789,./;'[]\\-=`?!@#$%^&*()_+{}|:\"<>~".includes(tecla)) return null;
  if (tecla.length > 1 && !/^(arrow(left|right|up|down)|escape|enter|space|tab|delete|backspace|home|end|pageup|pagedown|f\d{1,2})$/.test(tecla)) return null;
  if (mods.has("shift") && PREFS_SHIFT_SIMBOLO[tecla]) { tecla = PREFS_SHIFT_SIMBOLO[tecla]; mods.delete("shift"); }
  if (mods.has("mod")) { mods.delete("ctrl"); mods.delete("meta"); }
  const orden = ["ctrl", "alt", "shift", "meta", "mod"].filter((m) => mods.has(m));
  return [...orden, tecla].join("+");
}
function comboDeEvento(e) {
  if (!e || typeof e.key !== "string") return null;
  let tecla = e.key === " " ? "space" : e.key.toLowerCase();
  if (["control", "alt", "shift", "meta", "dead"].includes(tecla)) return null;
  const mods = [];
  if (e.ctrlKey) mods.push("ctrl");
  if (e.altKey) mods.push("alt");
  // En símbolos con shift (?, <, !…) la tecla ya lleva el shift puesto.
  if (e.shiftKey && !Object.values(PREFS_SHIFT_SIMBOLO).includes(tecla)) mods.push("shift");
  if (e.metaKey) mods.push("meta");
  return [...mods, tecla].join("+");
}
const PREFS_ALIAS_ATAJO = {
  prev: "anterior", "panel-anterior": "anterior", next: "siguiente", "panel-siguiente": "siguiente",
  personalizar: "personalizacion", "personalizar-app": "personalizacion", busqueda: "buscar",
  anadir: "agregar", "mis-listas": "listas", editar: "edicion", "modo-edicion": "edicion",
  grupos: "agrupar", posicionador: "posicionar", stats: "estadisticas",
  ajustes: "opciones", herramientas: "opciones", "alternar-vista": "vista",
};
function normalizarAtajos(bruto) {
  const atajos = { ...ATAJOS_DEFECTO };
  let entrada = bruto;
  if (prefsEsObjeto(entrada)) {
    const global = prefsSeccion(entrada, "global", "general", "todos");
    const anime = prefsSeccion(entrada, "anime");
    if (global || anime) entrada = { ...(global || {}), ...(anime || {}) };
  }
  const pares = [];
  if (Array.isArray(entrada)) {
    for (const item of entrada) {
      if (!prefsEsObjeto(item)) continue;
      const accion = prefsPrimero(prefsValor(item, "accion", "action", "id", "nombre"));
      const combo = prefsPrimero(prefsValor(item, "combo", "tecla", "atajo", "key", "shortcut"));
      if (typeof accion === "string") pares.push([accion, combo]);
    }
  } else if (prefsEsObjeto(entrada)) {
    for (const k of Object.keys(entrada)) pares.push([k, entrada[k]]);
  } else return atajos;
  for (const [nombre, valor] of pares) {
    const accion = PREFS_ALIAS_ATAJO[prefsId(nombre)] || prefsId(nombre);
    if (!(accion in ATAJOS_DEFECTO)) continue;
    const desactivado = valor === false || valor === null || valor === ""
      || (typeof valor === "string" && ["ninguno", "sin-atajo", "desactivado", "off", "none"].includes(prefsId(valor)));
    if (desactivado) { atajos[accion] = null; continue; }
    const combo = normalizarCombo(valor);
    if (combo) atajos[accion] = combo; // inválido: se conserva el de por defecto
  }
  return atajos;
}
// Si dos acciones comparten combo gana la primera por prioridad y el resto
// queda registrado como conflicto (no se ejecutan dos cosas con una tecla).
function resolverAtajos(atajos) {
  const prioridad = ["anterior", "siguiente", "personalizacion", "buscar", "agregar", "listas",
    "edicion", "agrupar", "posicionar", "estadisticas", "opciones", "pendientes", "vista"];
  const porCombo = {}, conflictos = [];
  for (const accion of prioridad) {
    const combo = atajos?.[accion];
    if (!combo) continue;
    if (porCombo[combo]) conflictos.push({ combo, accion: porCombo[combo], descartada: accion });
    else porCombo[combo] = accion;
    // "mod+x" también responde a ctrl+x y meta+x.
    if (combo.startsWith("mod+")) {
      for (const variante of ["ctrl+" + combo.slice(4), "meta+" + combo.slice(4)]) {
        if (!porCombo[variante]) porCombo[variante] = accion;
      }
    }
  }
  return { porCombo, conflictos };
}

function normalizarPrefs(bruto) {
  const prefs = {
    tema: null, acento: null, acentoNombre: null, acento2: null, acento3: null,
    densidad: "compacta", densidadExplicita: false, teclado: true,
    layout: null, portadas: null, columnas: null, espacio: null,
    radio: null, sombra: null, borde: null, bordeColor: null,
    accionesRapidas: [...ACCIONES_RAPIDAS_DEFECTO], accionesExplicitas: false,
    menus: normalizarMenus(undefined), atajos: { ...ATAJOS_DEFECTO },
  };
  let raiz = bruto;
  if (typeof raiz === "string") { try { raiz = JSON.parse(raiz); } catch (e) { raiz = null; } }
  if (!prefsEsObjeto(raiz)) return prefs;
  if (prefsEsObjeto(raiz.prefs)) raiz = { ...raiz, ...raiz.prefs };
  const apariencia = prefsSeccion(raiz, "apariencia", "appearance", "diseno", "temaVisual") || {};
  const tarjetas = prefsSeccion(raiz, "tarjetas", "tarjeta", "cards", "card")
    || prefsSeccion(apariencia, "tarjetas", "cards") || {};
  // Rama canónica paneles.anime (theme.js) sobre la sección antigua
  // anime.*: layout/columnas/acciones/menus/atajos salen de ahí.
  const seccionAnime = { ...(prefsSeccion(raiz, "anime") || {}),
    ...(prefsSeccion(prefsSeccion(raiz, "paneles") || {}, "anime") || {}) };
  const buscar = (...nombres) => prefsPrimero(
    prefsValor(seccionAnime, ...nombres), prefsValor(raiz, ...nombres), prefsValor(apariencia, ...nombres));

  const temaBruto = prefsTexto(prefsValorPanel(buscar("tema", "theme", "modoTema", "modo")));
  prefs.tema = { auto: "auto", automatico: "auto", sistema: "auto", light: "light", claro: "light",
    dark: "dark", oscuro: "dark", noche: "dark" }[temaBruto] || null;

  const acentoBruto = prefsValorPanel(buscar("acento", "accent", "colorAcento", "acentoPrincipal", "color"));
  const acentoValor = prefsEsObjeto(acentoBruto)
    ? prefsPrimero(prefsValor(acentoBruto, "principal", "primario", "base", "color")) : acentoBruto;
  if (typeof acentoValor === "string" && PREFS_ACENTOS_ESQUEMA[prefsTexto(acentoValor)]) {
    prefs.acentoNombre = prefsTexto(acentoValor);
  }
  prefs.acento = normalizarColorPrefs(acentoValor);
  prefs.acento2 = normalizarColorPrefs(prefsPrimero(
    prefsValor(raiz, "acento2", "acentoSecundario"), prefsEsObjeto(acentoBruto) ? prefsValor(acentoBruto, "secundario", "acento2") : undefined));
  prefs.acento3 = normalizarColorPrefs(prefsPrimero(
    prefsValor(raiz, "acento3", "acentoTerciario"), prefsEsObjeto(acentoBruto) ? prefsValor(acentoBruto, "terciario", "acento3") : undefined));

  const densidadBruta = prefsValorPanel(buscar("densidad", "density"));
  const densidadTxt = prefsTexto(densidadBruta);
  if (["compacta", "compacto", "compact"].includes(densidadTxt)) { prefs.densidad = "compacta"; prefs.densidadExplicita = true; }
  else if (["comoda", "comodo", "comfortable", "normal", "amplia", "espaciosa", "relajada"].includes(densidadTxt)) {
    prefs.densidad = "comoda"; prefs.densidadExplicita = true;
  } else if (prefsValor(raiz, "compacto") === true) { prefs.densidad = "compacta"; prefs.densidadExplicita = true; }

  const layoutTxt = prefsTexto(prefsValorPanel(prefsPrimero(
    prefsValor(seccionAnime, "layout", "vista", "diseno"),
    prefsValor(raiz, "layouts", "layoutAnime", "vistaAnime", "layout", "vista"),
    prefsValor(apariencia, "layout", "vista"))));
  if (["rejilla", "cuadricula", "grid", "mosaico"].includes(layoutTxt)) prefs.layout = "rejilla";
  else if (["lista", "list", "filas"].includes(layoutTxt)) prefs.layout = "lista";

  let portadasBruto = prefsValorPanel(prefsPrimero(
    prefsValor(seccionAnime, "portadas", "tamanoPortadas", "tamanoPortada", "portada"),
    prefsValor(raiz, "portadas", "tamanoPortadas", "tamanoPortadaAnime", "portadaAnime"),
    prefsValor(apariencia, "portadas", "tamanoPortadas")));
  if (prefsEsObjeto(portadasBruto)) {
    portadasBruto = prefsPrimero(prefsValor(portadasBruto, "tamano", "ancho", "size", "valor", "px", "anime"));
  }
  const portadasTxt = prefsTexto(portadasBruto).replace(/[\s_]+/g, "-");
  const tamanosPortada = { "muy-pequena": 92, pequena: 112, s: 112, mediana: 155, media: 155, normal: 155, m: 155,
    grande: 185, l: 185, "muy-grande": 220, xl: 220 };
  if (tamanosPortada[portadasTxt] !== undefined) {
    // El tamaño por defecto no pisa el ajuste local de tamaño de cards.
    prefs.portadas = tamanosPortada[portadasTxt] === 155 ? null : tamanosPortada[portadasTxt];
  } else {
    const n = typeof portadasBruto === "string" ? parseFloat(portadasBruto.replace(",", ".")) : Number(portadasBruto);
    if (Number.isFinite(n) && n > 0 && n <= 2) {
      // Esquema compartido: portadas.anime es una escala (0.7-1.5, 1 = de
      // siempre) sobre el ancho base de card, no píxeles.
      prefs.portadas = n === 1 ? null : Math.round(Math.min(240, Math.max(84, 155 * n)));
    } else {
      const px = prefsNumero(portadasBruto, 84, 240);
      prefs.portadas = px === null || Math.round(px) === 155 ? null : Math.round(px);
    }
  }

  const columnasBruto = prefsValorPanel(prefsPrimero(
    prefsValor(seccionAnime, "columnas", "cols"), prefsValor(raiz, "columnas", "columnasAnime", "cols")));
  if (["auto", "automatico", "automaticas"].includes(prefsTexto(columnasBruto))) prefs.columnas = 0; // 0 = automático explícito
  else {
    const n = prefsNumero(columnasBruto, 1, 8);
    if (n !== null) prefs.columnas = Math.round(n);
  }
  const espacioBruto = prefsValorPanel(prefsPrimero(
    prefsValor(seccionAnime, "espacio", "separacion", "gap"), prefsValor(raiz, "espacio", "separacion", "gap")));
  const espacio = prefsNumero(espacioBruto, 0, 32);
  if (espacio !== null) prefs.espacio = Math.round(espacio);

  const radioBruto = prefsPrimero(prefsValor(tarjetas, "radio", "borderRadius", "esquinas"),
    prefsValor(raiz, "radioTarjetas", "radio"), prefsValor(apariencia, "radio"));
  const radioTxt = prefsTexto(radioBruto).replace(/[\s_]+/g, "-");
  const radios = { ninguno: 0, "sin-radio": 0, cuadrado: 0, pequeno: 8, normal: 13, medio: 13, grande: 20, "muy-grande": 28, redondeado: 28 };
  prefs.radio = radios[radioTxt] ?? prefsNumero(radioBruto, 0, 32);
  if (prefs.radio !== null) prefs.radio = Math.round(prefs.radio);

  const sombraBruta = prefsPrimero(prefsValor(tarjetas, "sombra", "shadow"),
    prefsValor(raiz, "sombraTarjetas", "sombra"), prefsValor(apariencia, "sombra"));
  if (sombraBruta === false) prefs.sombra = "ninguna";
  else if (sombraBruta === true) prefs.sombra = "normal";
  else if (typeof sombraBruta === "number") prefs.sombra = ["ninguna", "suave", "normal", "fuerte"][Math.min(3, Math.max(0, Math.round(sombraBruta)))];
  else prefs.sombra = { ninguna: "ninguna", "sin-sombra": "ninguna", plana: "ninguna", suave: "suave", ligera: "suave",
    normal: "normal", media: "normal", fuerte: "fuerte", marcada: "fuerte" }[prefsTexto(sombraBruta).replace(/[\s_]+/g, "-")] || null;

  const bordeBruto = prefsPrimero(prefsValor(tarjetas, "borde", "border"),
    prefsValor(raiz, "bordeTarjetas", "borde"), prefsValor(apariencia, "borde"));
  prefs.bordeColor = normalizarColorPrefs(bordeBruto)
    || normalizarColorPrefs(prefsValor(tarjetas, "bordeColor", "colorBorde"));
  if (bordeBruto === false) prefs.borde = "ninguno";
  else if (bordeBruto === true) prefs.borde = "normal";
  else if (typeof bordeBruto === "number") prefs.borde = bordeBruto <= 0 ? "ninguno" : bordeBruto >= 2 ? "fuerte" : "normal";
  else if (prefs.bordeColor && typeof bordeBruto === "string") prefs.borde = "normal";
  else prefs.borde = { ninguno: "ninguno", "sin-borde": "ninguno", suave: "suave", fino: "suave",
    normal: "normal", medio: "normal", fuerte: "fuerte", grueso: "fuerte" }[prefsTexto(bordeBruto)] || null;

  // Acciones rápidas de ESTE panel: solo si vienen por panel
  // (accionesRapidas.anime o anime.accionesRapidas) o como lista de ids
  // propios del panel. La lista global del esquema compartido
  // (actualizar/personalizar/anime/biblioteca) es de la cabecera de la
  // carcasa y aquí no debe esconder los botones de Anime.
  let accionesBruto = prefsValor(seccionAnime, "accionesRapidas", "acciones", "cabecera");
  if (accionesBruto === undefined) {
    const global = prefsValor(raiz, "accionesRapidas", "acciones", "cabecera", "quickActions");
    if (prefsEsObjeto(global) && prefsValor(global, "anime") !== undefined) accionesBruto = global;
    else if (Array.isArray(global)) {
      const idsPanel = ["agregar", "listas", "edicion", "posicionar", "agrupar", "estadisticas", "opciones"];
      const ids = global.map((x) => prefsId(typeof x === "string" ? x : prefsValor(x, "id", "accion")));
      if (ids.some((id) => idsPanel.includes(PREFS_ALIAS_ACCION[id] || id))) accionesBruto = global;
    }
  }
  const acciones = normalizarAccionesRapidas(accionesBruto);
  prefs.accionesRapidas = acciones.ids;
  prefs.accionesExplicitas = acciones.explicitas;
  let menusBruto = prefsValor(seccionAnime, "menus", "menuContextual", "menu");
  {
    const global = prefsValor(raiz, "menus", "menuContextual", "menu");
    const ramaAnime = prefsEsObjeto(global) ? prefsValor(global, "anime") : undefined;
    const delPanel = menusBruto !== undefined ? menusBruto
      : (prefsEsObjeto(ramaAnime) ? ramaAnime : undefined);
    if (delPanel !== undefined && prefsEsObjeto(delPanel) && prefsEsObjeto(global)) {
      // Interruptores globales (contextual/copiar de Descubrir) + rama del
      // panel: contextual apagado en cualquiera de los dos apaga el menú.
      menusBruto = { ...global, ...delPanel,
        contextual: prefsValor(global, "contextual") === false
          || prefsValor(delPanel, "contextual") === false ? false
          : prefsPrimero(prefsValor(delPanel, "contextual"), prefsValor(global, "contextual")) };
    } else if (menusBruto === undefined) menusBruto = global;
  }
  prefs.menus = normalizarMenus(menusBruto);
  {
    const atajosRaiz = prefsValor(raiz, "atajos", "shortcuts", "teclas", "atajosTeclado");
    const atajosPanel = prefsValor(seccionAnime, "atajos", "shortcuts");
    // Globales (anterior/siguiente/personalizacion) + extras del panel
    // (paneles.anime.atajos): el panel manda en sus acciones.
    prefs.atajos = normalizarAtajos(
      prefsEsObjeto(atajosRaiz) && prefsEsObjeto(atajosPanel)
        ? { ...atajosRaiz, ...atajosPanel }
        : prefsPrimero(atajosPanel, atajosRaiz));
  }
  const gestos = prefsSeccion(raiz, "gestos", "gestures");
  if (gestos && prefsValor(gestos, "teclado", "keyboard") === false) prefs.teclado = false;
  return prefs;
}
/*__PREFS_PURE_END__*/

let prefsAnime = normalizarPrefs(null);
let prefsFirma = "";
let ultimoBrutoPrefs = null; // último prefs crudo aplicado (con ramas por panel)
let personalizacionLista = false; // true tras el primer aplicarAjustes()
let temaControladoPorPrefs = false;
const enCarcasaAnime = window.parent !== window;

function leerPrefsGuardadas() {
  try {
    const crudo = localStorage.getItem(PREFS_CLAVE);
    const prefs = crudo ? JSON.parse(crudo) : null;
    // theme.js adopta el tema de la clave antigua "tema" si difiere de lo
    // guardado (control de tema de este panel): solo entonces manda su
    // lectura, para no pisar alias válidos aquí ("dark") con su "auto".
    if (prefsEsObjeto(prefs) && window.AnimeBibliotecaPrefs?.leer && localStorage.getItem("tema")) {
      const temaNucleo = window.AnimeBibliotecaPrefs.leer()?.tema;
      if (temaNucleo) prefs.tema = temaNucleo;
    }
    return prefs;
  } catch (e) { return null; } // corrupta: defaults AnimeAV1, sin sobrescribirla
}

const SOMBRAS_PREFS = {
  ninguna: ["0 0 0 transparent", "0 0 0 transparent"],
  suave: ["0 2px 8px var(--shadow-color)", "0 6px 18px var(--shadow-color)"],
  normal: ["0 4px 14px var(--shadow-color)", "0 10px 30px var(--shadow-color)"],
  fuerte: ["0 14px 36px var(--shadow-color)", "0 20px 48px var(--shadow-color)"],
};
const BORDES_PREFS = { // [ancho, % de tinte de estado en el color]
  ninguno: ["0px", "0%"], suave: ["1px", "20%"], normal: ["1px", "38%"], fuerte: ["2px", "65%"],
};

function aplicarAccionesRapidas() {
  const contenedor = document.querySelector(".cabecera .acciones");
  if (!contenedor) return;
  const botones = new Map([...contenedor.querySelectorAll("[data-accion]")].map((b) => [b.dataset.accion, b]));
  const focoPrevio = document.activeElement;
  for (const id of prefsAnime.accionesRapidas) {
    const boton = botones.get(id);
    if (boton) { boton.hidden = false; contenedor.append(boton); }
  }
  for (const [id, boton] of botones) if (!prefsAnime.accionesRapidas.includes(id)) boton.hidden = true;
  if (focoPrevio && contenedor.contains(focoPrevio) && focoPrevio.hidden) {
    contenedor.querySelector("[data-accion]:not([hidden])")?.focus({ preventScroll: true });
  }
}

// El núcleo compartido ya persiste la rama paneles; si un emisor antiguo
// difunde sin ella (o con las formas extendidas viejas), se fusionan las
// últimas conocidas para no deshacer lo ya aplicado.
function fusionarConExtendido(bruto) {
  if (!prefsEsObjeto(bruto) || !prefsEsObjeto(ultimoBrutoPrefs)) return bruto;
  const fusion = { ...ultimoBrutoPrefs, ...bruto };
  if (ultimoBrutoPrefs.paneles && !bruto.paneles) fusion.paneles = ultimoBrutoPrefs.paneles;
  if (ultimoBrutoPrefs.accionesRapidas?.anime) fusion.accionesRapidas = ultimoBrutoPrefs.accionesRapidas;
  if (ultimoBrutoPrefs.menus?.anime) fusion.menus = { ...(bruto.menus || {}), anime: ultimoBrutoPrefs.menus.anime };
  for (const clave of ["layout", "layouts", "columnas", "espacio"]) {
    if (ultimoBrutoPrefs[clave] !== undefined && bruto[clave] === undefined) fusion[clave] = ultimoBrutoPrefs[clave];
  }
  if (prefsEsObjeto(ultimoBrutoPrefs.atajos) && prefsEsObjeto(bruto.atajos)) {
    fusion.atajos = { ...ultimoBrutoPrefs.atajos, ...bruto.atajos };
  }
  if (prefsEsObjeto(ultimoBrutoPrefs.tarjetas) && prefsEsObjeto(bruto.tarjetas)) {
    fusion.tarjetas = { ...ultimoBrutoPrefs.tarjetas, ...bruto.tarjetas };
  }
  return fusion;
}

function aplicarPersonalizacion(bruto, origen = "directo") {
  if (prefsEsObjeto(bruto)) ultimoBrutoPrefs = bruto;
  const prefs = normalizarPrefs(bruto);
  const firma = JSON.stringify(prefs);
  if (firma === prefsFirma && origen !== "inicial") return false; // storage+BC+postMessage a la vez
  prefsFirma = firma;
  prefsAnime = prefs;
  const raiz = document.documentElement;
  raiz.dataset.densidad = prefs.densidad;
  if (prefs.layout) raiz.dataset.layoutAnime = prefs.layout; else delete raiz.dataset.layoutAnime;

  if (prefs.tema) { aplicarTema(prefs.tema); temaControladoPorPrefs = true; }
  else if (temaControladoPorPrefs) {
    temaControladoPorPrefs = false;
    let guardado = "auto";
    try { guardado = localStorage.getItem("tema") || "auto"; } catch (e) {}
    aplicarTema(["auto", "light", "dark"].includes(guardado) ? guardado : "auto");
  }

  // Acento rojo (el de por defecto del esquema) = identidad AnimeAV1: se
  // conserva el degradado Aurora y no se pisan las variables. El resto de
  // nombres del esquema usan su variante clara/oscura verificada.
  const esRojoAnimeAV1 = prefs.acentoNombre === "rojo"
    || ["#b91c1c", "#be123c", "#dc2626"].includes(prefs.acento);
  const derivados = prefs.acento && !esRojoAnimeAV1 ? derivarAcentosPrefs(prefs.acento) : null;
  if (derivados) {
    const esquema = prefs.acentoNombre ? PREFS_ACENTOS_ESQUEMA[prefs.acentoNombre] : null;
    raiz.style.setProperty("--accent", esquema
      ? `light-dark(${esquema.claro}, ${esquema.oscuro})` : derivados.acento);
    raiz.style.setProperty("--accent-2", prefs.acento2 || derivados.acento2);
    raiz.style.setProperty("--accent-3", prefs.acento3 || derivados.acento3);
    const grad = [derivados.grad[0], prefs.acento2 || derivados.grad[1], prefs.acento3 || derivados.grad[2]];
    raiz.style.setProperty("--grad", `linear-gradient(120deg, ${grad[0]} 0%, ${grad[1]} 52%, ${grad[2]} 100%)`);
  } else {
    ["--accent", "--accent-2", "--accent-3", "--grad"].forEach((v) => raiz.style.removeProperty(v));
  }

  if (prefs.radio !== null) raiz.style.setProperty("--pers-radio", `${prefs.radio}px`);
  else raiz.style.removeProperty("--pers-radio");
  if (prefs.sombra) {
    raiz.style.setProperty("--pers-sombra", SOMBRAS_PREFS[prefs.sombra][0]);
    raiz.style.setProperty("--pers-sombra-hover", SOMBRAS_PREFS[prefs.sombra][1]);
  } else {
    raiz.style.removeProperty("--pers-sombra");
    raiz.style.removeProperty("--pers-sombra-hover");
  }
  if (prefs.borde) {
    raiz.style.setProperty("--pers-borde-ancho", BORDES_PREFS[prefs.borde][0]);
    raiz.style.setProperty("--pers-borde-tinte", BORDES_PREFS[prefs.borde][1]);
  } else {
    raiz.style.removeProperty("--pers-borde-ancho");
    raiz.style.removeProperty("--pers-borde-tinte");
  }
  if (prefs.bordeColor) raiz.style.setProperty("--pers-borde-color", prefs.bordeColor);
  else raiz.style.removeProperty("--pers-borde-color");

  aplicarAccionesRapidas();
  try { cerrarMenuContextual(); } catch (e) { /* aún no existe el menú (arranque) */ }
  if (personalizacionLista) { aplicarAjustes(); sincronizarControlesAjustes(); }
  try {
    window.dispatchEvent(new CustomEvent("anime-biblioteca:personalizacion-aplicada", { detail: { prefs: prefsAnime, origen } }));
  } catch (e) {}
  return true;
}

// Pide a la carcasa que abra su panel de personalización. Fuera de la
// carcasa (anime.html suelto) no hay panel que abrir: se avisa, sin fingir.
function pedirPersonalizacion() {
  if (enCarcasaAnime) {
    try {
      parent.postMessage({ source: "anime-biblioteca", type: "abrir-personalizacion", panel: "anime" }, location.origin);
      return true;
    } catch (e) { /* carcasa cerrada */ }
  }
  toast("La personalización de la app se abre desde la app completa (Descubrir · Anime · Biblioteca).", 3200);
  return false;
}
$("btnPersonalizar")?.addEventListener("click", pedirPersonalizacion);
$("btnPersonalizarAjustes")?.addEventListener("click", pedirPersonalizacion);

// Aplicación en vivo: storage (otra pestaña/panel), BroadcastChannel y el
// postMessage de la carcasa. Todo validado (origen + emisor + esquema);
// ningún mensaje de aquí escribe datos ni dispara sincronización.
window.addEventListener("storage", (e) => {
  if (e.key === PREFS_CLAVE || e.key === null) aplicarPersonalizacion(leerPrefsGuardadas(), "storage");
});
// El núcleo compartido (theme.js/panel-bridge) difunde cada cambio aplicado
// con este evento interno; la firma evita reaplicar lo ya aplicado.
window.addEventListener("anime-biblioteca:personalizacion", (e) => {
  if (prefsEsObjeto(e.detail?.prefs)) aplicarPersonalizacion(fusionarConExtendido(e.detail.prefs), "evento");
});
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin) return;
  if (!enCarcasaAnime || e.source !== window.parent) return;
  const m = e.data;
  if (!m || typeof m !== "object" || Array.isArray(m)) return;
  if (m.source !== "anime-biblioteca" || m.type !== "personalizacion") return;
  if (!prefsEsObjeto(m.prefs)) return;
  aplicarPersonalizacion(m.prefs, "postMessage");
});
for (const nombreCanal of ["anime-biblioteca-prefs", PREFS_CLAVE, "anime-biblioteca-personalizacion"]) {
  try {
    const canal = new BroadcastChannel(nombreCanal);
    canal.addEventListener("message", (e) => {
      const m = e.data;
      if (typeof m === "string") { aplicarPersonalizacion(m, "broadcast"); return; }
      if (!prefsEsObjeto(m)) return;
      if (m.source !== undefined && m.source !== "anime-biblioteca") return;
      if (m.type !== undefined && !["personalizacion", "prefs", "preferencias"].includes(m.type)) return;
      if (prefsEsObjeto(m.prefs)) aplicarPersonalizacion(fusionarConExtendido(m.prefs), "broadcast");
      else if (m.key === PREFS_CLAVE || m.clave === PREFS_CLAVE) aplicarPersonalizacion(leerPrefsGuardadas(), "broadcast");
      else if (m.type === "personalizacion") aplicarPersonalizacion(leerPrefsGuardadas(), "broadcast");
    });
  } catch (e) { /* sin BroadcastChannel: queda storage/postMessage */ }
}
window.__personalizacionAnime = { normalizarPrefs, aplicarPersonalizacion, pedirPersonalizacion, leer: () => prefsAnime };
aplicarPersonalizacion(leerPrefsGuardadas(), "inicial");

// --- Ajustes de apariencia y comportamiento (se guardan en este dispositivo) -------
const AJUSTES_BASE = { vista: "cuadricula", columnas: "auto", tamano: 155, espacio: 8, nota: true, estado: true, genero: true, siguienteCap: true, avisosCaps: false, tratarGruposComoUno: true };
let ajustes = { ...AJUSTES_BASE };
try {
  const g = JSON.parse(localStorage.getItem("ajustes") || "null");
  if (g && typeof g === "object") ajustes = { ...AJUSTES_BASE, ...g };
} catch (e) {}

function aplicarAjustes() {
  const l = $("lista");
  // Valores efectivos: lo que defina la personalización compartida manda;
  // lo que no defina sigue siendo el ajuste local de Opciones.
  const vista = prefsAnime.layout ? (prefsAnime.layout === "lista" ? "lista" : "cuadricula") : ajustes.vista;
  const cols = prefsAnime.columnas !== null ? prefsAnime.columnas : parseInt(ajustes.columnas, 10);
  const tamanoBase = Math.min(240, Math.max(84, prefsAnime.portadas ?? (Number(ajustes.tamano) || AJUSTES_BASE.tamano)));
  const comoda = prefsAnime.densidadExplicita && prefsAnime.densidad === "comoda";
  // La densidad cómoda escala la card (portadas algo mayores, menos
  // columnas). La compacta es el aspecto AnimeAV1 de siempre: no escala
  // nada, aunque el esquema la traiga explícita como valor por defecto.
  const tamano = comoda
    ? Math.min(240, Math.max(84, Math.round(tamanoBase * 1.1)))
    : tamanoBase;
  const espacioLocal = Number.isFinite(Number(ajustes.espacio)) ? Math.min(24, Math.max(0, Number(ajustes.espacio))) : AJUSTES_BASE.espacio;
  const espacio = prefsAnime.espacio !== null ? prefsAnime.espacio
    : comoda && espacioLocal === AJUSTES_BASE.espacio ? 12 : espacioLocal;
  // Con los valores por defecto no se toca el CSS original (cada versión tiene su diseño base)
  if (cols >= 1 && cols <= 8) {
    // Columnas fijas: cada card ocupa su columna entera
    l.style.setProperty("--cols", `repeat(${cols}, minmax(0, 1fr))`);
    l.style.setProperty("--card-w", "100%");
  } else if (tamano !== AJUSTES_BASE.tamano || prefsAnime.portadas !== null || comoda) {
    // Columnas adaptativas según el tamaño de portada y la densidad: el
    // mínimo de pista sale del ancho de card (cómoda pide pistas mayores,
    // luego menos columnas) y la card se centra con su ancho máximo.
    const minimo = Math.round(tamano * (comoda ? 0.84 : 0.78));
    l.style.setProperty("--cols", `repeat(auto-fit, minmax(min(100%, ${minimo}px), 1fr))`);
    l.style.setProperty("--card-w", `${tamano}px`);
  } else {
    l.style.removeProperty("--cols");
    l.style.removeProperty("--card-w");
  }
  if (espacio !== AJUSTES_BASE.espacio || prefsAnime.espacio !== null) l.style.setProperty("--gap", `${espacio}px`);
  else l.style.removeProperty("--gap");
  // En vista de lista el tamaño de portada manda sobre el ancho de la miniatura.
  if (prefsAnime.portadas !== null || comoda) {
    const anchoLista = Math.min(88, Math.max(40, Math.round(tamanoBase * 0.36) + (comoda ? 8 : 0)));
    l.style.setProperty("--pers-portada-lista", `${anchoLista}px`);
  } else l.style.removeProperty("--pers-portada-lista");
  l.classList.toggle("sin-nota", !ajustes.nota);
  l.classList.toggle("sin-estado", !ajustes.estado);
  l.classList.toggle("sin-genero", !ajustes.genero);
  l.classList.toggle("sin-siguiente", !ajustes.siguienteCap);
  l.classList.toggle("vista-lista", vista === "lista");
}

function sincronizarControlesAjustes() {
  // Los controles enseñan el valor efectivo y se bloquean cuando lo manda
  // la personalización compartida (se cambia desde «Personalizar app»).
  const vista = prefsAnime.layout ? (prefsAnime.layout === "lista" ? "lista" : "cuadricula") : ajustes.vista;
  const colsEfectivas = prefsAnime.columnas !== null ? prefsAnime.columnas : parseInt(ajustes.columnas, 10);
  const fijas = colsEfectivas >= 1;
  const tamanoEfectivo = prefsAnime.portadas ?? ajustes.tamano;
  const espacioEfectivo = prefsAnime.espacio ?? ajustes.espacio;
  $("ajTema").value = document.documentElement.dataset.tema || "auto";
  // El tema se puede seguir cambiando aquí: theme.js lo adopta en las
  // preferencias compartidas (clave antigua "tema" sincronizada).
  $("ajColumnas").value = fijas ? String(Math.min(6, colsEfectivas)) : "auto";
  $("ajTamano").value = Math.min(220, Math.max(100, tamanoEfectivo));
  const enLista = vista === "lista"; // en vista de lista no hay columnas ni tamaño de card
  $("ajVista").value = enLista ? "lista" : "cuadricula";
  $("ajVista").disabled = !!prefsAnime.layout;
  $("ajColumnas").disabled = enLista || prefsAnime.columnas !== null;
  $("ajTamano").disabled = fijas || enLista || prefsAnime.portadas !== null;
  $("ajEspacio").disabled = prefsAnime.espacio !== null;
  $("ajTamanoAyuda").textContent = prefsAnime.portadas !== null
    ? "Lo controla «Personalizar app» (tamaño de portadas de Anime)."
    : fijas ? "Con columnas fijas, la card se adapta al ancho de la columna." : "Ancho máximo de cada card.";
  $("ajTamanoVal").textContent = `${tamanoEfectivo}px`;
  $("ajEspacio").value = Math.min(24, espacioEfectivo);
  $("ajEspacioVal").textContent = `${espacioEfectivo}px`;
  $("ajNota").checked = !!ajustes.nota;
  $("ajEstado").checked = !!ajustes.estado;
  $("ajGenero").checked = !!ajustes.genero;
  $("ajSiguienteCap").checked = !!ajustes.siguienteCap;
  $("ajAvisos").checked = !!ajustes.avisosCaps;
}

function guardarAjustes() {
  try { localStorage.setItem("ajustes", JSON.stringify(ajustes)); } catch (e) {}
  aplicarAjustes();
  sincronizarControlesAjustes();
}

$("ajTema").addEventListener("change", (e) => {
  // __aplicarTema de theme.js persiste también en las preferencias
  // compartidas y difunde el cambio; sin él, la clave antigua de siempre.
  if (typeof window.__aplicarTema === "function") window.__aplicarTema(e.target.value);
  else {
    try { localStorage.setItem("tema", e.target.value); } catch (err) {}
    aplicarTema(e.target.value);
  }
});
$("ajVista").addEventListener("change", (e) => { ajustes.vista = e.target.value; guardarAjustes(); });
$("ajColumnas").addEventListener("change", (e) => { ajustes.columnas = e.target.value; guardarAjustes(); });
$("ajTamano").addEventListener("input", (e) => { ajustes.tamano = Number(e.target.value); guardarAjustes(); });
$("ajEspacio").addEventListener("input", (e) => { ajustes.espacio = Number(e.target.value); guardarAjustes(); });
[["ajNota", "nota"], ["ajEstado", "estado"], ["ajGenero", "genero"], ["ajSiguienteCap", "siguienteCap"]].forEach(([id, clave]) => {
  $(id).addEventListener("change", (e) => { ajustes[clave] = e.target.checked; guardarAjustes(); });
});
$("ajReset").addEventListener("click", () => { ajustes = { ...AJUSTES_BASE, avisosCaps: ajustes.avisosCaps }; // los avisos no son de apariencia: se conservan
   guardarAjustes(); toast("Apariencia restablecida"); });
aplicarAjustes();
sincronizarControlesAjustes();
personalizacionLista = true; // desde aquí, aplicarPersonalizacion repinta ajustes

// --- Logo e icono personalizados (se importan desde una imagen) -----------------------
// El logo de la cabecera se guarda en este dispositivo. En la extensión, además, se cambia el icono de la
// barra de herramientas de Chrome (background.js). En la PWA el icono de la pantalla de inicio lo fija
// Android al instalar la app (viene del manifest) y no se puede cambiar desde dentro.
const ES_EXTENSION = !!(window.chrome && chrome.runtime && chrome.runtime.id);
$("ajLogoAyuda").textContent = ES_EXTENSION
  ? "Cambia el logo de la cabecera y el icono de la extensión en la barra de Chrome."
  : "Cambia el logo de la cabecera. El icono de la pantalla de inicio lo fija Android al instalar la app.";

function aplicarLogo() {
  let url = "";
  try { url = localStorage.getItem("logoPersonal") || ""; } catch (e) {}
  document.querySelectorAll("img.logo").forEach((img) => { img.src = url || "icon48.png"; });
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.append(link); }
  link.href = url || "icon48.png";
}

async function cargarImagenArchivo(archivo) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
}

// Recorte cuadrado centrado, a `lado` px, como PNG (data URL)
function imagenCuadrada(img, lado) {
  const c = document.createElement("canvas");
  c.width = c.height = lado;
  const ctx = c.getContext("2d");
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, lado, lado);
  return c.toDataURL("image/png");
}

async function elegirLogo(archivo) {
  if (!archivo.type.startsWith("image/")) { toast("Elige un archivo de imagen"); return; }
  let img;
  try { img = await cargarImagenArchivo(archivo); } catch (e) { img = null; }
  if (!img || !img.naturalWidth || !img.naturalHeight) { toast("No se pudo leer esa imagen"); return; }
  try { localStorage.setItem("logoPersonal", imagenCuadrada(img, 96)); } catch (e) { toast("No se pudo guardar la imagen"); return; }
  if (ES_EXTENSION) {
    const iconos = {};
    [16, 32, 48, 128].forEach((n) => { iconos[n] = imagenCuadrada(img, n); });
    const r = await enviarMensaje({ type: "SET_ICONO", iconos });
    if (!r?.ok) toast("Logo cambiado, pero no se pudo cambiar el icono de la barra");
    else toast("Logo e icono cambiados");
  } else {
    toast("Logo cambiado");
  }
  aplicarLogo();
}

async function quitarLogo() {
  try { localStorage.removeItem("logoPersonal"); } catch (e) {}
  if (ES_EXTENSION) await enviarMensaje({ type: "RESET_ICONO" });
  aplicarLogo();
  toast("Logo e icono restablecidos");
}

$("ajLogoElegir").addEventListener("click", () => $("ajLogoArchivo").click());
$("ajLogoArchivo").addEventListener("change", (e) => {
  const archivo = e.target.files[0];
  e.target.value = ""; // permite volver a elegir el mismo archivo
  if (archivo) elegirLogo(archivo);
});
$("ajLogoQuitar").addEventListener("click", quitarLogo);
aplicarLogo();

// --- Preferencias de filtros (se recuerdan entre aperturas) -------------------

function guardarFiltros() {
  try {
    localStorage.setItem("filtros", JSON.stringify({ estado: filtroEstado, generos: [...filtroGeneros], orden: ordenEl.value, pendientes: filtroPendientes }));
  } catch (e) {}
}
function cargarFiltros() {
  try {
    const f = JSON.parse(localStorage.getItem("filtros") || "null");
    if (f) {
      filtroEstado = f.estado ?? "-";
      filtroGeneros = new Set(Array.isArray(f.generos) ? f.generos : (f.genero ? [f.genero] : []));
      // Solo órdenes conocidos: una preferencia antigua o corrupta no deja
      // el selector en un valor sin opción (score-desc/score-asc se conservan).
      ordenEl.value = ORDENES_LISTA.includes(f.orden) ? f.orden : "";
      filtroPendientes = !!f.pendientes;
    }
  } catch (e) {}
}

// --- Caché local de portadas -------------------------------------------------
// La primera vez se descarga y se guarda en la Cache Storage de la extensión
// (compartida con background.js). Las siguientes veces se lee de ahí, sin red.

const COVER_CACHE = "anime-covers-v3";
const portadasEnCache = new Set();

function actualizarContadorPortadas() {
  const conPortada = todosLosAnimes.filter((a) => a.cover);
  const guardadas = conPortada.filter((a) => portadasEnCache.has(a.cover)).length;
  contadorPortadasEl.textContent = `Portadas guardadas en este dispositivo: ${guardadas} de ${conPortada.length}`;
}

async function inicializarContadorPortadas() {
  portadasEnCache.clear();
  try {
    const cache = await caches.open(COVER_CACHE);
    (await cache.keys()).forEach((k) => portadasEnCache.add(k.url));
  } catch (e) {
    console.error("[AnimeAV1 Tracker] No se pudo leer la caché de portadas:", e);
  }
  actualizarContadorPortadas();
}

// Devuelve una URL usable en <img>. Con soloCache=true solo asegura que
// la portada esté guardada (para la precarga) sin crear el blob.
function guardarPortadasActivado() {
  try { return localStorage.getItem("guardarPortadas") !== "false"; } catch (e) { return true; }
}

function aplicarPreferenciaPortadas() {
  const activado = guardarPortadasActivado();
  if (guardarPortadasEl) guardarPortadasEl.checked = activado;
  if (precargarBtn) precargarBtn.disabled = !activado;
  if (borrarPortadasBtn) borrarPortadasBtn.disabled = false;
  if (precargarStatusEl && !activado) precargarStatusEl.textContent = "El guardado local está desactivado.";
  actualizarContadorPortadas();
}

// --- Portadas rápidas (lista principal y posicionador) ---------------------------
// En la PWA el Service Worker sirve de la caché local cualquier <img> cuya URL esté
// guardada. Por eso aquí se descarga UNA sola vez (con límite de descargas
// simultáneas), se guarda en caché y se predecodifica para que, al pintarla, aparezca
// al instante. Mientras llega se muestra un esqueleto animado.
const portadaMem = new Set();    // urls ya descargadas y listas para pintar
const portadaPend = new Map();   // url -> Promise en curso (evita descargas duplicadas)
const portadaImgs = new Map();   // referencias a imágenes predecodificadas (máx. 80)
let portadaSlots = 4;
const portadaCola = [];
function portadaSlot() {
  return new Promise((res) => { if (portadaSlots > 0) { portadaSlots--; res(); } else portadaCola.push(res); });
}
function portadaLiberar() { const n = portadaCola.shift(); if (n) n(); else portadaSlots++; }

// Las portadas de Manwhaweb (img1mw.xyz, img2mw.xyz, …) bloquean la carga desde otros
// dominios según el Referer. Por eso: 1) se piden sin Referer, 2) si falla se prueban
// proxies de imágenes y 3) no se guardan en la caché local (la respuesta opaca podría ser
// un error 403 y quedaría guardada para siempre). El resto de URLs no cambia.
function esMW(url) {
  try { return /(^|\.)img\d+mw\.xyz$/i.test(new URL(url, location.href).hostname); } catch (_) { return false; }
}
// animeav1 (y su CDN) también se piden sin Referer: así lo hace la extensión y evita que el
// anti-hotlink del CDN rechace algunas portadas cuando llegan con el Referer de github.io.
// Portadas de AnimeFLV (animeflv.net/uploads/…): su servidor comprueba el Referer; la extensión lo pone con una regla, la PWA no puede.
function esFLV(url) {
  try { const u = new URL(url, location.href); return /(^|\.)animeflv\.net$/i.test(u.hostname) && u.pathname.startsWith("/uploads/"); } catch (_) { return false; }
}
function sinReferer(url) {
  try { return esMW(url) || esFLV(url) || /(^|\.)animeav1\.com$/i.test(new URL(url, location.href).hostname); } catch (_) { return false; }
}
const politicaReferer = (url) => (sinReferer(url) ? "no-referrer" : "strict-origin-when-cross-origin");

// Comprueba que la URL carga como imagen de verdad (pasa por el Service Worker, o sea, por la copia guardada).
function imagenValida(url) {
  return new Promise((resolve) => {
    const im = new Image();
    const t = setTimeout(() => resolve(false), 10000);
    im.referrerPolicy = politicaReferer(url);
    im.onload = () => { clearTimeout(t); resolve(true); };
    im.onerror = () => { clearTimeout(t); resolve(false); };
    im.src = url;
  });
}

// Borra una portada de todas las cachés de portadas (una copia opaca podía ser un error guardado).
async function purgarPortada(url) {
  portadaMem.delete(url); portadasEnCache.delete(url); portadaImgs.delete(url);
  try {
    for (const k of await caches.keys()) {
      if (k.startsWith("anime-covers-")) await (await caches.open(k)).delete(url);
    }
  } catch (_) {}
  try { actualizarContadorPortadas(); } catch (_) {}
}

function portadaAlternativas(url) {
  try {
    const u = new URL(url, location.href);
    if (!esMW(url) && !esFLV(url)) return [];
    const sinProtocolo = encodeURIComponent(u.host + u.pathname + u.search);
    const propio = proxyPortadas();
    const viaWorker = propio ? [propio + "/?url=" + encodeURIComponent(u.href)] : [];
    if (esMW(url) && propio) return viaWorker;
    return [
      ...viaWorker,
      "https://images.weserv.nl/?url=" + sinProtocolo,
      "https://wsrv.nl/?url=" + sinProtocolo,
      "https://wsrv.nl/?url=" + encodeURIComponent(u.href),
    ];
  } catch (_) { return []; }
}
// Siguiente intento tras un error de carga; devuelve false si ya no quedan.
function reintentarPortada(img, original) {
  // Portadas normales: si falla, puede ser una copia local corrupta. Se borra y se pide de nuevo a la red, sin Referer (una vez).
  if (!esMW(original)) {
    const n = Number(img.dataset.portadaCurada || 0);
    if (n < (esFLV(original) ? 1 : 3)) {
      img.dataset.portadaCurada = String(n + 1);
      const espera = [1500, 5000, 12000][n];
      setTimeout(() => {
        purgarPortada(original).finally(() => {
          img.referrerPolicy = politicaReferer(original);
          // A partir del 2.º reintento se evita también una respuesta de error guardada por el navegador o el CDN.
          asignarSrcPortada(img, n >= 1 ? original + (original.includes("?") ? "&" : "?") + "_r=" + Date.now() : original);
        });
      }, espera);
      return true;
    }
  }
  const alts = portadaAlternativas(original);
  const n = Number(img.dataset.intentoPortada || 0);
  if (n >= alts.length) return false;
  img.dataset.intentoPortada = String(n + 1);
  img.referrerPolicy = "no-referrer";
  asignarSrcPortada(img, alts[n]);
  return true;
}

function predecodificar(url) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(resolve, 8000);
    const fin = () => { clearTimeout(t); resolve(); };
    img.onload = fin; img.onerror = fin;
    img.src = url;
    portadaImgs.set(url, img);
    if (portadaImgs.size > 80) portadaImgs.delete(portadaImgs.keys().next().value);
    if (img.decode) img.decode().then(fin, fin);
  });
}

// Guarda la portada en la caché local (respuesta opaca, que el Service Worker sabe servir).
async function guardarEnCache(url) {
  if (esMW(url)) return; // ver nota sobre Manwhaweb más arriba
  const cache = await caches.open(COVER_CACHE);
  if (!(await cache.match(url))) {
    await portadaSlot();
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 12000);
      let res;
      try { res = await fetch(url, { mode: "no-cors", credentials: "omit", referrerPolicy: politicaReferer(url), signal: ctl.signal }); } finally { clearTimeout(t); }
      if (!res || (!res.ok && res.type !== "opaque")) throw new Error(`HTTP ${res?.status ?? "?"}`);
      await cache.put(url, res.clone());
      // Una respuesta opaca puede ser un error (403/429/5xx): se comprueba que carga como imagen o se descarta.
      if (!(await imagenValida(url))) { await cache.delete(url); throw new Error("la copia guardada no es una imagen válida"); }
    } finally { portadaLiberar(); }
  }
  portadasEnCache.add(url);
  actualizarContadorPortadas();
}

function obtenerPortada(url) {
  if (!urlSegura(url)) return Promise.resolve("");
  url = urlSegura(url);
  if (portadaMem.has(url)) return Promise.resolve(url);
  if (portadaPend.has(url)) return portadaPend.get(url);
  // Con proxy propio, las de Manwhaweb van directas por él (la URL original siempre da 403).
  if (esMW(url) && proxyPortadas()) return Promise.resolve(portadaAlternativas(url)[0]);
  const p = (async () => {
    // Una sola petición por portada: primero se descarga y guarda (con límite de descargas simultáneas)
    // y solo después se pinta, desde la copia local. Si no se puede guardar, se pinta igualmente desde la red.
    // Antes se pedía 3-4 veces a la vez y el CDN rechazaba algunas.
    if (guardarPortadasActivado()) {
      try { await guardarEnCache(url); } catch (e) { console.error("[AnimeAV1 Tracker] No se pudo guardar la portada:", url, e); }
    }
    predecodificar(url).then(() => portadaMem.add(url));
    return url;
  })().finally(() => portadaPend.delete(url));
  portadaPend.set(url, p);
  return p;
}

function precalentarPortadas(animes) {
  (animes || []).forEach((a) => { if (a?.cover) obtenerPortada(a.cover); });
}

// 1.35.6: si la imagen ya está completa al asignar src (caché/memoria, blob),
// el evento load puede no volver a dispararse para este <img> y .cover se
// quedaría en opacity:0 sin .lista. Se marca también a mano tras asignar.
function marcarPortadaLista(img) {
  if (img.complete && img.naturalWidth > 0) img.classList.add("lista");
}
function asignarSrcPortada(img, src) {
  if (!src) return;
  img.src = src;
  marcarPortadaLista(img);
}
function srcPortadaEnMemoria(src) { return portadaMem.has(src) ? src : ""; }

function observadorPortadas(raiz) {
  return new IntersectionObserver((entradas, obs) => {
    entradas.forEach((e) => { if (e.isIntersecting) { obs.unobserve(e.target); e.target._cargar?.(); } });
  }, { root: raiz, rootMargin: "240px" });
}

// Caja con esqueleto → portada con fundido; "Sin portada" si no hay o falla.
// El img lleva .cover (la misma clase que las portadas de serie de
// renderItem): así hereda width/height:100% + object-fit:cover dentro de la
// caja 2/3, el fundido (.cover.lista) y el zoom/brightness de hover sin
// duplicar esas reglas para cada uso. Los usos pos-*/serie-portada ya
// estilaban su img con selectores más específicos (posición absoluta y
// opacidad por .cargada), que siguen ganando; por eso al cargar se añaden
// ambas clases, cargada y lista.
function crearPortada(anime, clase, observador) {
  const img = el("img", { className: "cover", alt: anime?.title || "", draggable: false, decoding: "async", referrerPolicy: "strict-origin-when-cross-origin" });
  const caja = el("div", { className: clase }, img);
  const url = anime?.cover ? urlSegura(String(anime.cover).replace(/^http:\/\//i, "https://")) : "";
  if (!url) { caja.classList.add("sin"); img.hidden = true; return caja; }
  caja.classList.add("cargando");
  const asignar = (src) => {
    const original = src || url;
    img.dataset.intentoPortada = "0";
    const alCargar = () => { caja.classList.remove("cargando"); caja.classList.remove("sin"); img.hidden = false; img.classList.add("cargada", "lista"); };
    img.onload = alCargar;
    img.onerror = () => {
      if (reintentarPortada(img, original)) return;
      // Sin cargada/lista el img queda con opacity:0 (.cover): aunque
      // display:block de .cover pise el [hidden], no se ve hueco ni alt.
      caja.classList.remove("cargando"); caja.classList.add("sin"); img.classList.remove("cargada", "lista"); img.hidden = true;
    };
    img.referrerPolicy = politicaReferer(original);
    img.src = original;
    if (img.complete && img.naturalWidth > 0) alCargar(); // caché: puede no haber load
  };
  const cargar = () => { if (portadaMem.has(url)) asignar(url); else obtenerPortada(url).then(asignar); };
  if (observador) { caja._cargar = cargar; observador.observe(caja); } else cargar();
  return caja;
}

// Con soloCache=true solo asegura que la portada esté guardada (precarga).
async function cargarPortada(url, soloCache = false) {
  if (!urlSegura(url)) return "";
  url = urlSegura(url);
  if (soloCache) {
    if (guardarPortadasActivado() && !portadasEnCache.has(url)) {
      try { await guardarEnCache(url); } catch (e) { console.error("[AnimeAV1 Tracker] No se pudo guardar la portada:", url, e); }
    }
    return url;
  }
  return obtenerPortada(url);
}

// Las portadas solo se cargan cuando están cerca de la zona visible
const observador = new IntersectionObserver(
  (entradas) => {
    entradas.forEach((e) => {
      if (!e.isIntersecting) return;
      const img = e.target;
      observador.unobserve(img);
      if (img._cargar) { img._cargar(); return; }
      if (portadaMem.has(img.dataset.src)) asignarSrcPortada(img, img.dataset.src); else cargarPortada(img.dataset.src).then((src) => { asignarSrcPortada(img, src); });
    });
  },
  { root: listaEl, rootMargin: "600px" }
);


// --- Estadísticas ------------------------------------------------------------
const dlgStatsEl = document.getElementById("dlgStats");
const btnStats = document.getElementById("btnStats");

// Una nota de 0 NO es una nota: significa que la serie todavía no está valorada.
// Por eso se trata igual que una celda vacía en todo el cálculo (nota media,
// posicionador, separador de empates) y se muestra como "-" en la tarjeta.
function esNotaCero(a) {
  return parseFloat(String(a?.score ?? "").replace(",", ".")) === 0;
}

function numeroNota(a) {
  const n = parseFloat(String(a?.score ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.min(10, n) : null;
}

// Texto a mostrar en el campo de nota: un 0 se deja vacío para que se vea el
// guion del placeholder en vez de un 0 que parece una valoración pésima.
function textoNotaVisible(a) {
  return esNotaCero(a) ? "" : String(a?.score ?? "");
}

function crearBarraEstadistica(nombre, cantidad, maximo, sufijo = "") {
  const fila = el("div", { className: "stats-fila" });
  const ancho = maximo ? Math.round((cantidad / maximo) * 100) : 0;
  fila.append(
    el("span", { className: "nombre", textContent: nombre, title: nombre }),
    (() => { const barra = el("span", { className: "stats-barra" }); const relleno = el("i"); relleno.style.width = `${ancho}%`; barra.append(relleno); return barra; })(),
    el("span", { className: "cantidad", textContent: `${cantidad}${sufijo}` })
  );
  return fila;
}

function renderEstadisticas() {
  if (!dlgStatsEl) return;
  dlgStatsEl.innerHTML = "";
  // Como en los chips: la colección es un elemento (nota y géneros propios;
  // por estado suma una vez por estado presente entre sus miembros).
  const elementos = elementosPrincipales();
  const notas = elementos.map(numeroNota).filter((n) => n !== null);
  const media = notas.length ? notas.reduce((s, n) => s + n, 0) / notas.length : 0;
  const conteoEstados = conteoPorEstado(elementos);
  const vistos = conteoEstados["✔"] || 0;
  const viendo = conteoEstados["-"] || 0;
  const porVer = conteoEstados["@"] || 0;
  const drop = conteoEstados["📉"] || 0;
  const sinVer = conteoEstados["✖"] || 0;
  // Sin completar es la unión, no la suma: una colección con un miembro sin
  // ver y otro dropeado sigue siendo un solo elemento sin completar.
  const sinCompletar = elementos.filter((a) => elementoEnEstado(a, "✖") || elementoEnEstado(a, "📉")).length;
  const porcentajeVistos = elementos.length ? Math.round(vistos / elementos.length * 100) : 0;

  const cab = el("div", { className: "stats-cab" },
    el("h2", { textContent: "Estadísticas" }),
    el("button", { className: "stats-cerrar", type: "button", textContent: "×", ariaLabel: "Cerrar estadísticas", onclick: () => dlgStatsEl.close() })
  );
  const resumen = el("div", { className: "stats-resumen" });
  [
    [elementos.length, "Anime en total"],
    [media ? media.toFixed(1) : "—", `Nota media · ${notas.length} valorados`],
    [vistos, `Vistos · ${porcentajeVistos}%`],
    [viendo, "Viendo ahora"],
    [porVer, "Por ver"],
    [sinCompletar, `Sin completar · ${sinVer} sin ver / ${drop} drop`],
  ].forEach(([n, label]) => resumen.append(el("div", { className: "stats-tarjeta" }, el("span", { className: "stats-num", textContent: n }), el("span", { className: "stats-label", textContent: label }))));

  const estados = el("div", { className: "stats-seccion" }, el("h3", { textContent: "Estados" }));
  const estadoDatos = [["Vistos", vistos], ["Viendo", viendo], ["Por ver", porVer], ["Sin ver", sinVer], ["Dropeados", drop]];
  const maxEstado = Math.max(1, ...estadoDatos.map(x => x[1]));
  estadoDatos.forEach(([n, c]) => estados.append(crearBarraEstadistica(n, c, maxEstado)));

  const conteoGeneros = {};
  elementos.forEach((a) => parseGeneros(a.genre).forEach((g) => { conteoGeneros[g] = (conteoGeneros[g] || 0) + 1; }));
  const generos = Object.entries(conteoGeneros).sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).slice(0, 8);
  const secGeneros = el("div", { className: "stats-seccion" }, el("h3", { textContent: "Géneros más frecuentes" }));
  if (!generos.length) secGeneros.append(el("div", { className: "stats-vacio", textContent: "Todavía no hay géneros." }));
  else { const maxGenero = Math.max(1, ...generos.map(x => x[1])); generos.forEach(([n,c]) => secGeneros.append(crearBarraEstadistica(n,c,maxGenero))); }

  // El 0 no aparece: no es una nota posible. La casilla "0" queda siempre a 0 y
  // no se pinta, para no sugerir que existe una nota cero. Sin el mínimo, las
  // notas de 0.1 a 0.4 redondearían a 0 y desaparecerían del gráfico: el total
  // pintado no cuadraría con "valorados".
  const distrib = Array.from({ length: 11 }, () => 0);
  notas.forEach((n) => distrib[Math.max(1, Math.round(n))]++);
  const secNotas = el("div", { className: "stats-seccion" }, el("h3", { textContent: "Distribución de notas" }));
  const notasGrid = el("div", { className: "stats-notas" });
  distrib.forEach((c, i) => { if (i === 0) return; notasGrid.append(el("div", { className: "stats-nota" }, el("b", { textContent: String(i) }), el("span", { textContent: c }))); });
  secNotas.append(notasGrid);

  dlgStatsEl.append(cab, resumen, estados, secGeneros, secNotas);
}

if (btnStats) btnStats.addEventListener("click", () => { renderEstadisticas(); dlgStatsEl.showModal(); });

// --- Comparar con la lista de un amigo ----------------------------------------------------------
// El amigo genera un enlace público (Tus listas > ⚙ > Enlace público). Aquí se lee su lista (solo lectura, en JSON)
// y se compara con la lista que tienes abierta: series en común, diferencias de nota y recomendaciones.
// Desde la página pública, el botón «Comparar con mi lista» abre la PWA con ?comparar=<enlace>.
const dlgCompararEl = document.getElementById("dlgComparar");
let enlaceCompararPendiente = null;
try {
  const p = new URLSearchParams(location.search).get("comparar");
  if (p) {
    enlaceCompararPendiente = p;
    try { sessionStorage.setItem("compararPendiente", p); } catch (e) {}
    history.replaceState(null, "", location.pathname + location.hash);
  } else {
    enlaceCompararPendiente = sessionStorage.getItem("compararPendiente") || null;
  }
} catch (e) {}
function olvidarCompararPendiente() {
  enlaceCompararPendiente = null;
  try { sessionStorage.removeItem("compararPendiente"); } catch (e) {}
}
function lanzarCompararPendiente() {
  if (!enlaceCompararPendiente) return;
  const e = enlaceCompararPendiente;
  if (!listaCargadaId || !todosLosAnimes.some((a) => !a.isGroup)) {
    toast("Abre primero una lista con series: es la que se comparará. El enlace queda guardado.");
    return; // no se pierde: se reintenta al cargar una lista
  }
  // Un enlace ?comparar= de un tercero no descarga nada sin confirmación.
  const destino = e.length > 180 ? e.slice(0, 180) + "…" : e;
  if (!confirm("¿Comparar tu lista con la lista pública de este enlace?\n\n" + destino + "\n\nSe descargará esa lista (solo lectura) y se comparará con la que tienes abierta. No se modifica ninguna de las dos.")) {
    olvidarCompararPendiente();
    const campo = $("compEnlace");
    if (campo) campo.value = e; // queda a mano por si quiere lanzarla luego
    toast("Comparación cancelada: el enlace queda en Opciones > Comparar");
    return;
  }
  olvidarCompararPendiente();
  compararConEnlace(e);
}

// Acepta https://<worker>/v/<código> (con o sin .json, barra final, ?… o #…) y devuelve la dirección del JSON.
function urlDatosAmigo(texto) {
  const m = String(texto || "").trim().match(/^(https:\/\/[^\/\s?#]+)\/v\/([A-Za-z0-9_-]{16,64})(?:\.json)?\/?(?:[?#]\S*)?$/);
  return m ? `${m[1]}/v/${m[2]}.json` : "";
}
const normTextoComp = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Identidad de una serie: host + /media/<serie> (sin número de capítulo); si no, host + ruta.
function claveUrlSerie(u) {
  try {
    if (!urlSegura(u)) return "";
    const x = new URL(urlSegura(u));
    const seg = x.pathname.split("/").filter(Boolean);
    if (!seg.length) return "";
    const ruta = seg[0].toLowerCase() === "media" && seg[1] ? seg.slice(0, 2) : seg;
    return (x.hostname.replace(/^www\./, "") + "/" + ruta.join("/")).toLowerCase();
  } catch (e) { return ""; }
}
// Empareja por enlace y, si no coincide, por título. Devuelve { comunes: [{m, s}], soloMias, soloSuyas }.
function emparejarListas(mias, suyas) {
  const porUrl = new Map(), porTitulo = new Map();
  suyas.forEach((s) => {
    const k = claveUrlSerie(s.url); if (k && !porUrl.has(k)) porUrl.set(k, s);
    const t = normTextoComp(s.titulo); if (t && !porTitulo.has(t)) porTitulo.set(t, s);
  });
  const usadas = new Set(), comunes = [], soloMias = [];
  mias.forEach((m) => {
    const s = porUrl.get(claveUrlSerie(m.url)) || porTitulo.get(normTextoComp(m.titulo));
    if (s && !usadas.has(s)) { usadas.add(s); comunes.push({ m, s }); } else soloMias.push(m);
  });
  return { comunes, soloMias, soloSuyas: suyas.filter((s) => !usadas.has(s)) };
}
const fmtComp = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
function analizarComparacion(mias, suyas) {
  const { comunes, soloMias, soloSuyas } = emparejarListas(mias, suyas);
  const ambos = comunes.filter(({ m, s }) => m.nota !== null && s.nota !== null).map(({ m, s }) => ({ m, s, dif: m.nota - s.nota }));
  const difMedia = ambos.length ? ambos.reduce((t, x) => t + Math.abs(x.dif), 0) / ambos.length : null;
  const coinciden = ambos.filter((x) => Math.abs(x.dif) <= 1).length;
  const filaBase = (x) => ({ titulo: x.titulo, url: x.url, portada: x.portada });
  const gustaAmbos = ambos.filter((x) => x.m.nota >= 8 && x.s.nota >= 8)
    .sort((a, b) => Math.min(b.m.nota, b.s.nota) - Math.min(a.m.nota, a.s.nota))
    .map((x) => ({ ...filaBase(x.m), pills: [["mia", "Tú " + fmtComp(x.m.nota)], ["", "Amigo " + fmtComp(x.s.nota)]] }));
  const discrepancias = ambos.filter((x) => Math.abs(x.dif) >= 1.5)
    .sort((a, b) => Math.abs(b.dif) - Math.abs(a.dif))
    .map((x) => ({ ...filaBase(x.m), sub: x.dif > 0 ? "Te gusta más a ti" : "Le gusta más a tu amigo", pills: [["mia", "Tú " + fmtComp(x.m.nota)], ["", "Amigo " + fmtComp(x.s.nota)]] }));
  // Lo que tu amigo ha visto y puntúa alto, y tú no tienes o tienes pendiente
  const pendiente = (e) => e === "@" || e === "✖";
  const recomienda = [
    ...soloSuyas.filter((s) => s.estado === "✔" && s.nota !== null && s.nota >= 8).map((s) => ({ ...filaBase(s), sub: "No la tienes", nota: s.nota })),
    ...comunes.filter(({ m, s }) => pendiente(m.estado) && s.estado === "✔" && s.nota !== null && s.nota >= 8).map(({ s }) => ({ ...filaBase(s), sub: "La tienes pendiente", nota: s.nota })),
  ].sort((a, b) => b.nota - a.nota).map((x) => ({ ...x, pills: [["", "Amigo " + fmtComp(x.nota)]] }));
  // Lo que tú has visto y puntúas alto, y tu amigo no tiene
  const podriasRecomendar = soloMias.filter((m) => m.estado === "✔" && m.nota !== null && m.nota >= 8)
    .sort((a, b) => b.nota - a.nota).map((m) => ({ ...filaBase(m), pills: [["mia", "Tú " + fmtComp(m.nota)]] }));
  return { comunes, soloMias, soloSuyas, ambos, difMedia, coinciden, gustaAmbos, discrepancias, recomienda, podriasRecomendar };
}

function miniaturaComparacion(u) {
  const cont = el("div", { className: "comp-mini" });
  const segura = urlSegura(u);
  const src = segura ? (portadaAlternativas(segura)[0] || segura) : "";
  if (src) {
    const img = el("img", { src, alt: "", loading: "lazy", decoding: "async", referrerPolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    cont.append(img);
  }
  return cont;
}
function filaComparacion(x) {
  const props = { className: "comp-fila" };
  if (urlSegura(x.url)) Object.assign(props, { href: urlSegura(x.url), target: "_blank", rel: "noopener noreferrer" });
  return el(props.href ? "a" : "div", props,
    miniaturaComparacion(x.portada),
    el("div", { className: "comp-texto" },
      el("span", { className: "comp-titulo", textContent: x.titulo || "(sin título)" }),
      x.sub ? el("span", { className: "comp-sub", textContent: x.sub }) : null),
    el("div", { className: "comp-notas" }, ...(x.pills || []).map(([clase, t]) => el("span", { className: "comp-pill " + clase, textContent: t }))));
}
function seccionComparacion(titulo, ayuda, filas, vacio, max = 6) {
  const sec = el("div", { className: "stats-seccion" }, el("h3", { textContent: titulo + (filas.length ? ` (${filas.length})` : "") }));
  if (ayuda) sec.append(el("p", { className: "comp-ayuda", textContent: ayuda }));
  if (!filas.length) { sec.append(el("div", { className: "stats-vacio", textContent: vacio })); return sec; }
  const lista = el("div", { className: "comp-lista" });
  let todas = false;
  const pintar = () => { lista.innerHTML = ""; (todas ? filas : filas.slice(0, max)).forEach((f) => lista.append(filaComparacion(f))); };
  pintar();
  sec.append(lista);
  if (filas.length > max) {
    const b = el("button", { className: "btn-mini", type: "button", textContent: `Ver las ${filas.length}` });
    b.addEventListener("click", () => { todas = !todas; pintar(); b.textContent = todas ? "Ver menos" : `Ver las ${filas.length}`; });
    sec.append(b);
  }
  return sec;
}
function renderComparacion(amigo, miNombre, miasSnapshot) {
  const mias = (miasSnapshot || todosLosAnimes.filter((a) => !a.isGroup)
    .map((a) => ({ titulo: a.title, url: a.url, nota: notaNumero(a), estado: a.status, portada: a.cover })));
  const suyas = amigo.series
    .filter((s) => !(s.esGrupo || s.isGroup))
    .map((s) => ({ titulo: s.titulo, url: s.url, nota: Number(s.nota) > 0 ? Number(s.nota) : null, estado: s.estado, portada: s.portada }));
  const r = analizarComparacion(mias, suyas);
  dlgCompararEl.innerHTML = "";
  const cab = el("div", { className: "stats-cab" },
    el("h2", { textContent: "Comparar listas" }),
    el("button", { className: "stats-cerrar", type: "button", textContent: "×", ariaLabel: "Cerrar comparación", onclick: () => dlgCompararEl.close() }));
  const quien = el("p", { className: "comp-ayuda", textContent: `${miNombre || "Tu lista"} (${mias.length}) frente a «${amigo.nombre || "lista de tu amigo"}» (${suyas.length})` });
  const tarjeta = (num, label) => el("div", { className: "stats-tarjeta" }, el("span", { className: "stats-num", textContent: num }), el("span", { className: "stats-label", textContent: label }));
  const resumen = el("div", { className: "stats-resumen" },
    tarjeta(String(r.comunes.length), "Series en común"),
    tarjeta(r.difMedia === null ? "–" : fmtComp(r.difMedia), "Diferencia media de nota"),
    tarjeta(r.ambos.length ? `${r.coinciden} de ${r.ambos.length}` : "–", "Coincidís (±1 punto)"),
    tarjeta(String(r.soloSuyas.length), "Solo en su lista"));
  dlgCompararEl.append(cab, quien, resumen);
  if (!r.comunes.length) dlgCompararEl.append(el("div", { className: "stats-vacio", textContent: "No tenéis ninguna serie en común todavía." }));
  dlgCompararEl.append(
    seccionComparacion("Os gusta a los dos", "Series con 8 o más en las dos listas.", r.gustaAmbos, "Ninguna serie con 8 o más en las dos listas."),
    seccionComparacion("Opináis distinto", "Series en común con 1,5 puntos o más de diferencia.", r.discrepancias, "No hay diferencias grandes entre vuestras notas."),
    seccionComparacion("Te recomienda", "Series que tu amigo ha visto con 8 o más y que no tienes o tienes pendientes.", r.recomienda, "Nada que no tengas ya."),
    seccionComparacion("Podrías recomendarle", "Series que has visto con 8 o más y que él no tiene.", r.podriasRecomendar, "Nada que él no tenga ya."));
}
async function nombreListaActiva() {
  try { const r = await enviarMensaje({ type: "GET_LISTAS" }); return r?.listas?.find((l) => l.activa)?.name || ""; } catch (e) { return ""; }
}
async function compararConEnlace(texto, estadoEl) {
  const decir = (t) => { if (estadoEl) estadoEl.textContent = t; else if (t) toast(t); };
  const dir = urlDatosAmigo(texto);
  if (!dir) return decir("Pega el enlace público de una lista (tiene la forma https://…/v/…).");
  if (!listaCargadaId || !todosLosAnimes.some((a) => !a.isGroup)) return decir("Abre primero una lista con series: es la que se comparará.");
  // Foto fijada de mi lista: si cambia la activa durante la descarga, se
  // compara esta foto, no una mezcla con la lista nueva.
  const listaIdComparar = listaCargadaId;
  const miasSnapshot = todosLosAnimes.filter((a) => !a.isGroup)
    .map((a) => ({ titulo: a.title, url: a.url, nota: notaNumero(a), estado: a.status, portada: a.cover }));
  const miNombreSnapshot = configActual?.titulo || "";
  decir("Leyendo la lista de tu amigo…");
  const ctl = new AbortController();
  const corte = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(dir, { signal: ctl.signal, cache: "no-store" });
    if (r.status === 404) return decir("Ese enlace no existe o su dueño lo ha desactivado.");
    if (!r.ok) return decir(`No se pudo leer la lista (error ${r.status}).`);
    // Límites de tamaño/número: una respuesta gigante no debe colgar la app.
    const MAX_BYTES = 2 * 1024 * 1024, MAX_SERIES = 5000;
    if (Number(r.headers.get("content-length") || 0) > MAX_BYTES) return decir("Esa lista es demasiado grande para compararla.");
    const texto = await r.text();
    if (texto.length > MAX_BYTES) return decir("Esa lista es demasiado grande para compararla.");
    let datos;
    try { datos = JSON.parse(texto); } catch (e) { return decir("La respuesta no parece una lista compartida."); }
    if (!datos || !Array.isArray(datos.series)) return decir("La respuesta no parece una lista compartida.");
    if (datos.series.length > MAX_SERIES) return decir("Esa lista tiene demasiadas series para compararla.");
    renderComparacion(datos, miNombreSnapshot, miasSnapshot);
    if (listaCargadaId !== listaIdComparar) toast("Comparado con la lista que tenías abierta al empezar.");
    decir("");
    dlgCompararEl.showModal();
  } catch (e) {
    decir(e?.name === "AbortError" ? "Tardó demasiado en responder. Inténtalo de nuevo." : "No se pudo conectar. Revisa el enlace y tu conexión.");
  } finally { clearTimeout(corte); }
}
$("compBtn").addEventListener("click", () => compararConEnlace($("compEnlace").value, $("compStatus")));
$("compEnlace").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); compararConEnlace($("compEnlace").value, $("compStatus")); } });

// --- Filtros -----------------------------------------------------------------

function llenarSelect(select, primera, opciones) {
  select.innerHTML = "";
  select.append(el("option", { value: "", textContent: primera }));
  opciones.forEach(({ value, label }) => select.append(el("option", { value, textContent: label })));
}

function inicializarToolbar() {
  llenarSelect(ordenEl, "Sin ordenar", [
    { value: "score-desc", label: "Nota: mayor a menor" },
    { value: "score-asc", label: "Nota: menor a mayor" },
    { value: "title-asc", label: "Título: A → Z" },
    { value: "title-desc", label: "Título: Z → A" },
    { value: "recientes", label: "Recientes primero" },
    { value: "pendientes", label: "Con capítulo nuevo primero" },
  ]);
  cargarFiltros();
  ordenEl.addEventListener("change", () => { guardarFiltros(); render(); });
  filtroGeneroEl.setAttribute("aria-controls", "panelGeneros");
  filtroGeneroEl.addEventListener("click", () => { panelGenerosEl.hidden = !panelGenerosEl.hidden; renderPanelGeneros(); if (!panelGenerosEl.hidden) panelGenerosEl.querySelector(".generos-busqueda")?.focus({ preventScroll: true }); });
  let temporizadorBusqueda;
  busquedaEl.addEventListener("input", () => { clearTimeout(temporizadorBusqueda); temporizadorBusqueda = setTimeout(render, 120); });
}

function renderChips() {
  const elementos = elementosPrincipales();
  const conteo = conteoPorEstado(elementos);
  chipsEl.innerHTML = "";
  [{ value: "", label: "Todos", n: elementos.length }, ...ESTADOS.map((e) => ({ ...e, n: conteo[e.value] || 0 }))].forEach((e) => {
    const chip = el("button", { className: "chip", type: "button" }, e.value ? el("span", { className: "punto" }) : null, e.label, el("span", { className: "n", textContent: e.n }));
    if (e.value) chip.dataset.estado = e.value;
    chip.setAttribute("aria-pressed", String(filtroEstado === e.value));
    chip.addEventListener("click", () => { filtroEstado = e.value; guardarFiltros(); render(); });
    chipsEl.append(chip);
  });
}

// "Sin género" es un filtro especial y excluyente con el resto de géneros
const SIN = "__SIN_GENERO__";
// Con varios géneros seleccionados deben estar todos (el anime puede tener más)
function pasaGeneros(a, set) {
  if (!set.size) return true;
  const gs = parseGeneros(a.genre);
  if (set.has(SIN)) return gs.length === 0;
  for (const g of set) if (!gs.includes(g)) return false;
  return true;
}

// Recuento de cada género (y de "Sin género") en una sola pasada. Contarlo con
// un filter por género cuesta O(series × géneros), y el panel se repinta en cada
// tecla del buscador: con 500 series y 40 genres eran ~20 000 parseGeneros por
// pulsación. Así es O(series + géneros).
function contarGeneros(items) {
  const cuenta = new Map([[SIN, 0]]);
  items.forEach((a) => {
    const gs = parseGeneros(a.genre);
    if (!gs.length) cuenta.set(SIN, cuenta.get(SIN) + 1);
    gs.forEach((g) => cuenta.set(g, (cuenta.get(g) || 0) + 1));
  });
  return cuenta;
}

function renderPanelGeneros() {
  filtroGeneroEl.textContent = filtroGeneros.size ? `Géneros (${filtroGeneros.size})` : "Géneros";
  filtroGeneroEl.setAttribute("aria-pressed", String(filtroGeneros.size > 0));
  filtroGeneroEl.setAttribute("aria-expanded", String(!panelGenerosEl.hidden));
  if (panelGenerosEl.hidden) return; // oculto: solo se actualiza el botón, no se repinta el panel
  panelGenerosEl.innerHTML = "";

  // El selector muestra solo géneros relevantes para los resultados actuales,
  // pero mantiene visibles los que ya están seleccionados.
  const q = normalizar(busquedaEl.value.trim());
  // Misma base que las cards: elementos principales (la colección cuenta una
  // vez, con sus géneros propios, si algún miembro está en el estado filtrado).
  const base = elementosPrincipales().filter((a) =>
    (!filtroEstado || elementoEnEstado(a, filtroEstado)) &&
    (!q || normalizar(a.title).includes(q))
  );
  // Un solo recorrido para contar todos los géneros de la base.
  const conteo = contarGeneros(base);
  const cuenta = (g) => conteo.get(g) || 0;

  const cabecera = el("div", { className: "generos-cabecera" },
    el("span", { className: "generos-titulo", textContent: "Filtrar por género" }),
    el("span", { className: "generos-contador", textContent: filtroGeneros.size ? `${filtroGeneros.size} seleccionados` : "Sin filtro" })
  );

  const busqueda = el("input", {
    className: "generos-busqueda",
    type: "search",
    placeholder: "Buscar género…",
    ariaLabel: "Buscar género"
  });

  const lista = el("div", { className: "generos-lista" });
  const opciones = [SIN, ...catalogo];

  function pintarOpciones() {
    const texto = normalizar(busqueda.value.trim());
    lista.innerHTML = "";
    const visibles = opciones.filter((g) => !texto || normalizar(g === SIN ? "Sin género" : g).includes(texto));
    if (!visibles.length) {
      lista.append(el("div", { className: "generos-vacio", textContent: "No hay géneros que coincidan." }));
      return;
    }
    visibles.forEach((g) => {
      const cantidad = cuenta(g);
      const cb = el("input", { type: "checkbox", checked: filtroGeneros.has(g) });
      const fila = el("label", { className: "genero-opcion" },
        cb,
        el("span", { className: "nombre", textContent: g === SIN ? "Sin género" : g }),
        el("span", { className: "cantidad", textContent: cantidad })
      );
      cb.addEventListener("change", () => {
        if (g === SIN) {
          if (cb.checked) { filtroGeneros.clear(); filtroGeneros.add(SIN); }
          else filtroGeneros.delete(SIN);
        } else {
          if (cb.checked) { filtroGeneros.delete(SIN); filtroGeneros.add(g); }
          else filtroGeneros.delete(g);
        }
        guardarFiltros();
        render();
      });
      lista.append(fila);
    });
  }

  busqueda.addEventListener("input", pintarOpciones);
  pintarOpciones();

  const pie = el("div", { className: "generos-pie" });
  pie.append(
    el("button", { className: "btn-mini", type: "button", textContent: "Limpiar", disabled: !filtroGeneros.size,
      onclick: () => { filtroGeneros.clear(); guardarFiltros(); render(); }}),
    el("button", { className: "btn-mini", type: "button", textContent: "Gestionar géneros", onclick: () => abrirDialogoGeneros(null) })
  );

  panelGenerosEl.append(cabecera, busqueda, lista, pie);
}

// --- ¿Existe el capítulo siguiente? ------------------------------------------------
// El botón ⏭ solo se muestra si el capítulo siguiente está CONFIRMADO (la
// ficha de AnimeAV1 lo lista o la fuente externa confirma que existe). Si
// no se puede comprobar se muestra un ↻ discreto para reintentar, y si se
// sabe que no está publicado no se muestra nada (ver estadoSiguienteCapitulo).
let epsCache = {}; // slug -> { max: número | null, emision, ts, err? }
try { epsCache = JSON.parse(localStorage.getItem("epsDisponibles") || "{}") || {}; } catch (e) {}
if (!epsCache || typeof epsCache !== "object" || Array.isArray(epsCache)) epsCache = {};
// Poda por antigüedad y tamaño al guardar: las cachés de capítulos no deben
// crecer sin control en localStorage.
function podarCacheCapitulos(cache, { maxEntradas, conservar, maxEdadMs }) {
  const ahora = Date.now();
  for (const k of Object.keys(cache)) {
    const ts = Number(cache[k]?.ts);
    if (!Number.isFinite(ts) || ahora - ts > maxEdadMs) delete cache[k];
  }
  const claves = Object.keys(cache);
  if (claves.length > maxEntradas) {
    claves.sort((a, b) => (Number(cache[b]?.ts) || 0) - (Number(cache[a]?.ts) || 0))
      .slice(conservar).forEach((k) => delete cache[k]);
  }
}
function guardarEpsCache() {
  podarCacheCapitulos(epsCache, { maxEntradas: 800, conservar: 600, maxEdadMs: 30 * 864e5 });
  try { localStorage.setItem("epsDisponibles", JSON.stringify(epsCache)); } catch (e) {}
}
const botonesSiguiente = new Map(); // slug -> Set(funciones que redibujan el botón de esa serie)
const colaCaps = [];
const enCaps = new Set();
let consultandoCaps = 0;

function slugYNumero(u) {
  const m = String(u || "").match(/\/media\/([^/?#]+)\/(\d+)/);
  return m ? { slug: m[1].toLowerCase(), n: parseInt(m[2], 10) } : null;
}
// max puede estar caducado: se sigue usando para dibujar mientras se vuelve a consultar
function capsInfo(slug, n) {
  const c = epsCache[slug];
  if (!c) return { max: undefined, fresco: false, err: false };
  // Fallo de consulta: reintento corto. max null (ficha sin capítulos
  // listados): 10 min. Sin capítulo siguiente publicado: 30 min. Con
  // capítulos de sobra: 6 h.
  const ttl = c.err ? 60 * 1000
    : c.max === null ? 10 * 60 * 1000
    : (n && n > c.max) ? 30 * 60 * 1000
    : 6 * 60 * 60 * 1000;
  return { max: c.max, fresco: Date.now() - c.ts < ttl, err: !!c.err };
}
function solicitarCapitulos(slug) {
  if (enCaps.has(slug)) return;
  enCaps.add(slug);
  colaCaps.push(slug);
  siguienteConsultaCaps();
}
function siguienteConsultaCaps() {
  while (consultandoCaps < 3 && colaCaps.length) {
    const slug = colaCaps.shift();
    consultandoCaps++;
    enviarMensaje({ type: "GET_CAPITULOS", slug })
      .then((r) => {
        // GET_CAPITULOS puede devolver { ok, max, emision, error? }: con
        // error (o sin ok) se guarda max null marcado err para reintentar
        // en 60 s (capsInfo), sin dar el capítulo por no publicado.
        if (r?.ok && !r.error) {
          epsCache[slug] = { max: Number.isFinite(r.max) ? r.max : null, emision: r.emision || null, ts: Date.now() };
        } else {
          const previo = epsCache[slug];
          epsCache[slug] = { max: Number.isFinite(previo?.max) ? previo.max : null,
            emision: previo?.emision || null, ts: Date.now(), err: true };
        }
        guardarEpsCache();
        (botonesSiguiente.get(slug) || []).forEach((redibujar) => redibujar());
        volverAFiltrarPendientes();
      })
      .catch(() => {
        const previo = epsCache[slug];
        epsCache[slug] = { max: Number.isFinite(previo?.max) ? previo.max : null,
          emision: previo?.emision || null, ts: Date.now(), err: true };
        guardarEpsCache();
        (botonesSiguiente.get(slug) || []).forEach((redibujar) => redibujar());
        volverAFiltrarPendientes();
      })
      .finally(() => { consultandoCaps--; enCaps.delete(slug); siguienteConsultaCaps(); });
  }
}

// ¿Tiene capítulos publicados que aún no has visto? (usa los datos de epsCache, que se piden a GET_CAPITULOS)
function infoUltimo(u) { // { slug, n }: n = último capítulo visto (0 si solo está la ficha de la serie)
  const m = String(u || "").match(/\/media\/([^/?#]+)(?:\/(\d+))?/i);
  return m ? { slug: m[1].toLowerCase(), n: m[2] ? parseInt(m[2], 10) : 0 } : null;
}
// «Pendientes» solo existe dentro de «Viendo»: con otro estado (o «Todos») el botón se oculta y el filtro no se aplica
function pendientesActivo() { return filtroPendientes && filtroEstado === "-"; }
function tieneCapituloPendiente(a) {
  if (a.status !== "-") return false;
  const inf = infoUltimo(a.lastEpisodeUrl);
  const max = inf ? epsCache[inf.slug]?.max : undefined;
  if (Number.isFinite(max) && max > inf.n) return true;
  // Fuentes externas (Manhwaweb integrado y recetas): confirmado en caché.
  const sig = siguienteCapitulo(a.lastEpisodeUrl);
  return !!sig && !!fuenteDe(a.lastEpisodeUrl) && sigFuenteInfo(sig).existe === true;
}
// Con el filtro «Pendientes» hay que conocer los capítulos de todas las series en «Viendo», no solo de las que se dibujan
function prepararPendientes() {
  for (const a of todosLosAnimes) {
    if (a.status !== "-") continue;
    const inf = infoUltimo(a.lastEpisodeUrl);
    if (inf && !capsInfo(inf.slug, inf.n + 1).fresco) solicitarCapitulos(inf.slug);
    const f = fuenteDe(a.lastEpisodeUrl);
    if (f) {
      const sig = siguienteCapitulo(a.lastEpisodeUrl);
      if (sig && !sigFuenteInfo(sig).fresco) solicitarSigFuente(sig, a.url, f.patron, a.lastEpisodeUrl);
    }
  }
}
let tmrPendientes = null;
function volverAFiltrarPendientes() { // llega una respuesta: se repinta (agrupando las que llegan juntas)
  actualizarContadorAvisos();
  if (!pendientesActivo() && ordenEl.value !== "pendientes") return;
  clearTimeout(tmrPendientes);
  tmrPendientes = setTimeout(render, 200);
}
const filtroPendientesEl = $("filtroPendientes");
// Avisos de capítulos nuevos: número de series en «Viendo» con capítulos sin ver, en el botón ⏭ y (PWA) en el icono de la app.
// En la extensión el icono y las notificaciones los gestiona background.js (SET_AVISOS / GET_AVISOS).
function actualizarContadorAvisos() {
  const n = ajustes.avisosCaps ? todosLosAnimes.filter(tieneCapituloPendiente).length : 0;
  if (n) filtroPendientesEl.dataset.n = n > 99 ? "99+" : String(n); else delete filtroPendientesEl.dataset.n;
  if (!ES_EXTENSION && navigator.setAppBadge) {
    try { (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (e) {}
  }
}
$("ajAvisos").addEventListener("change", async (e) => {
  ajustes.avisosCaps = e.target.checked;
  guardarAjustes();
  if (ES_EXTENSION) {
    const r = await enviarMensaje({ type: "SET_AVISOS", activo: ajustes.avisosCaps }).catch(() => null);
    if (!r?.ok) { ajustes.avisosCaps = !ajustes.avisosCaps; guardarAjustes(); toast("No se pudo cambiar el ajuste"); return; }
  }
  if (ajustes.avisosCaps) prepararPendientes();
  actualizarContadorAvisos();
  toast(ajustes.avisosCaps ? "Avisos de capítulos nuevos activados" : "Avisos desactivados");
});
if (ES_EXTENSION) { // la fuente de verdad es el segundo plano (el popup no puede programar alarmas)
  enviarMensaje({ type: "GET_AVISOS" }).then((r) => {
    if (r?.ok && !!r.activo !== !!ajustes.avisosCaps) { ajustes.avisosCaps = !!r.activo; guardarAjustes(); render(); }
  }).catch(() => {});
}
// --- Notificaciones push con la app cerrada ---------------------------------------------------------
// Las envía el Worker (tarea programada) cuando sale un capítulo nuevo de una serie en «Viendo». Aquí solo se activan y se
// le pasa al Worker qué series sigues y por qué capítulo vas (no puede leer tu Google Sheet). El seguimiento queda ligado a
// la lista que estaba activa al activarlo: al cambiar de lista no se mezclan las series (ni se vacía el seguimiento).
const TOPE_SERIES_PUSH = 200;
function mapaSeriesParaPush() {
  const porSlug = new Map();
  for (const a of todosLosAnimes) {
    if (a.status !== "-" || esGrupo(a)) continue;
    const inf = infoUltimo(a.lastEpisodeUrl);
    if (!inf || !/^[a-z0-9-]{1,80}$/.test(inf.slug)) continue;
    const previa = porSlug.get(inf.slug);
    if (!previa || inf.n > previa.visto) porSlug.set(inf.slug, { slug: inf.slug, titulo: String(a.title || inf.slug).slice(0, 80), visto: inf.n });
  }
  return porSlug;
}
function seriesParaPush() {
  return [...mapaSeriesParaPush().values()].slice(0, TOPE_SERIES_PUSH);
}
// Aviso breve si el seguimiento push no cubre todo «Viendo»: tope de 200 o
// series sin slug de AnimeAV1 (otra web o sin último capítulo registrado).
function avisoSeriesPush() {
  const total = mapaSeriesParaPush().size;
  const sinSeguimiento = todosLosAnimes.filter((a) => {
    if (a.status !== "-" || esGrupo(a)) return false;
    const inf = infoUltimo(a.lastEpisodeUrl);
    return !inf || !/^[a-z0-9-]{1,80}$/.test(inf.slug);
  }).length;
  const partes = [];
  if (total > TOPE_SERIES_PUSH) partes.push(`Aviso: hay ${total} series en «Viendo» con seguimiento y solo se avisa de las primeras ${TOPE_SERIES_PUSH}.`);
  if (sinSeguimiento) partes.push(`Aviso: ${sinSeguimiento} ${sinSeguimiento === 1 ? "serie" : "series"} en «Viendo» sin enlace de AnimeAV1 no ${sinSeguimiento === 1 ? "tiene" : "tienen"} seguimiento push.`);
  return partes.join(" ");
}
async function listaActivaInfo() {
  try { const r = await enviarMensaje({ type: "GET_LISTAS" }); const l = r?.listas?.find((x) => x.activa); return l ? { id: l.id, name: l.name || "" } : null; } catch (e) { return null; }
}
let tmrPush = null;
let pushEnCurso = false;
let pushReprogramar = false;
// Devuelve una promesa con el resultado cuando es inmediato (para que la
// UI pueda decir la verdad); los llamadores automáticos la ignoran.
function sincronizarPush({ inmediato = false, forzar = false } = {}) {
  const lid = localStorage.getItem("pushListaId");
  if (!lid) return Promise.resolve({ ok: false, omitido: true, error: "PUSH_SIN_SUSCRIPCION" });
  // Solo si la lista seguida es la que está cargada: una lista cargada vacía
  // SÍ limpia el seguimiento; una lista aún sin cargar no pisa nada.
  if (listaCargadaId !== lid) return Promise.resolve({ ok: false, omitido: true, error: "PUSH_OTRA_LISTA" });
  clearTimeout(tmrPush);
  const ejecutar = async () => {
    if (pushEnCurso) { pushReprogramar = true; return { ok: false, enCurso: true }; }
    if (listaCargadaId !== lid || configActual?.listaId !== lid) return { ok: false, omitido: true, error: "PUSH_OTRA_LISTA" }; // revalidar justo antes
    const series = seriesParaPush();
    const hash = JSON.stringify(series);
    const reciente = Date.now() - Number(localStorage.getItem("pushSyncTs") || 0) < 5 * 24 * 3600 * 1000;
    if (!forzar && reciente && hash === localStorage.getItem("pushSyncHash")) return { ok: true, sinCambios: true, series: series.length };
    pushEnCurso = true;
    try {
      const r = await enviarMensaje({ type: "PUSH_SINCRONIZAR", series }).catch(() => null);
      if (r?.ok && r.enviado && listaCargadaId === lid) { localStorage.setItem("pushSyncHash", hash); localStorage.setItem("pushSyncTs", String(Date.now())); }
      return r ? { ...r, series: series.length } : { ok: false, error: "PUSH_SIN_RESPUESTA", series: series.length };
    } finally {
      pushEnCurso = false;
      if (pushReprogramar) { pushReprogramar = false; sincronizarPush(); }
    }
  };
  if (inmediato) return ejecutar();
  tmrPush = setTimeout(ejecutar, 3000);
  return Promise.resolve({ ok: true, programado: true });
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sincronizarPush({ inmediato: true }); });

function mensajePush(err) {
  const e = String(err || "");
  if (e === "PUSH_PERMISO_DENEGADO") return "Has bloqueado las notificaciones: permítelas en los ajustes del navegador para este sitio.";
  if (e === "PUSH_NO_SOPORTADO") return "Este navegador no admite notificaciones push.";
  if (e === "PUSH_SIN_SUSCRIPCION") return "Este dispositivo no está suscrito: desactiva y vuelve a activar las notificaciones.";
  if (e === "PUSH_OTRA_LISTA") return "La lista seguida no es la que está cargada: ábrela o pulsa «Seguir la lista actual».";
  if (e === "PUSH_SIN_RESPUESTA") return "El Worker no respondió al sincronizar las series.";
  if (/failed to fetch|networkerror|load failed/i.test(e)) return "No se pudo conectar con el Worker.";
  if (/^PUSH_HTTP_404$/.test(e)) return "El Worker no tiene las notificaciones: vuelve a pegar worker-completo.js y pulsa Deploy.";
  return e || "No se pudo completar la operación.";
}
let pushRegistrando = false; // mientras PUSH_ACTIVAR está en curso
async function refrescarPush() {
  const interruptor = $("ajPush"), texto = $("ajPushEstado"), acciones = $("ajPushAcciones"), lista = $("ajPushLista");
  if (pushRegistrando) {
    interruptor.disabled = true;
    texto.textContent = textoEstadoPush(null, { registrando: true });
    return null;
  }
  // PUSH_ESTADO: { ok, soportado, permiso, activo, registradoWorker,
  // ultimaSync, series, errorWorker, caducado }. Sin endpoints ni claves.
  const r = await enviarMensaje({ type: "PUSH_ESTADO" }).catch(() => null);
  if (!r || r.soportado === false || !r.ok) {
    interruptor.checked = false;
    interruptor.disabled = r?.soportado === false; // sin respuesta se puede reintentar tocando el interruptor
    acciones.hidden = true;
    if (lista) lista.hidden = true;
    texto.textContent = textoEstadoPush(r);
    return r;
  }
  interruptor.disabled = false;
  // Caducada/revocada: interruptor apagado para poder reactivar de un toque.
  interruptor.checked = !!r.activo && !r.caducado;
  acciones.hidden = !r.activo;
  const nombre = r.activo ? localStorage.getItem("pushListaNombre") : "";
  texto.textContent = textoEstadoPush(r, {
    nombreLista: nombre || "",
    aviso: r.activo ? avisoSeriesPush() : "",
  });
  if (lista) {
    const act = r.activo ? await listaActivaInfo() : null;
    lista.hidden = !(act && act.id !== localStorage.getItem("pushListaId"));
  }
  return r;
}
$("ajPush").addEventListener("change", async (e) => {
  const interruptor = e.target, quiere = interruptor.checked;
  interruptor.disabled = true;
  try {
    if (quiere) {
      const act = await listaActivaInfo();
      if (!act || listaCargadaId !== act.id) throw new Error("Abre primero una lista: se avisará de sus series en «Viendo».");
      const series = seriesParaPush();
      pushRegistrando = true;
      refrescarPush(); // «Registrando…» mientras dura la activación
      let r;
      try { r = await enviarMensaje({ type: "PUSH_ACTIVAR", series }); }
      finally { pushRegistrando = false; }
      if (!r?.ok) throw new Error(mensajePush(r?.error));
      localStorage.setItem("pushListaId", act.id);
      localStorage.setItem("pushListaNombre", act.name);
      localStorage.setItem("pushSyncHash", JSON.stringify(series));
      localStorage.setItem("pushSyncTs", String(Date.now()));
      toast(r.registradoWorker === false || r.errorWorker
        ? "Suscripción guardada en este dispositivo, pero el Worker no la confirma: pulsa «Re-sincronizar series»."
        : "Notificaciones activadas. Prueba a enviarte una para comprobarlo.");
    } else {
      const r = await enviarMensaje({ type: "PUSH_DESACTIVAR" }).catch(() => null);
      ["pushListaId", "pushListaNombre", "pushSyncHash", "pushSyncTs"].forEach((k) => localStorage.removeItem(k));
      // La baja local siempre queda hecha; si el Worker no confirmó la
      // suya, se dice claro en vez de darla por completa.
      toast(r?.ok
        ? "Notificaciones desactivadas"
        : "Desactivadas en este dispositivo, pero el Worker no confirmó la baja: puede tardar en descartar este dispositivo.");
    }
  } catch (err) { toast(err.message || mensajePush("")); }
  finally { pushRegistrando = false; interruptor.disabled = false; refrescarPush(); }
});
$("ajPushPrueba").addEventListener("click", async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  const r = await enviarMensaje({ type: "PUSH_PRUEBA" }).catch(() => null);
  b.disabled = false;
  toast(r?.ok ? "Notificación de prueba enviada: debería llegar en unos segundos" : `No se pudo enviar la prueba: ${mensajePush(r?.error)}`);
  if (r && !r.ok) await sincronizarPush({ inmediato: true, forzar: true }); // si el Worker había perdido este dispositivo, se vuelve a registrar
  refrescarPush();
});
const ajPushResyncEl = $("ajPushResync"); // puede no existir en la extensión
if (ajPushResyncEl) ajPushResyncEl.addEventListener("click", async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  try {
    const r = await sincronizarPush({ inmediato: true, forzar: true });
    if (r?.ok && (r.enviado || r.sinCambios)) {
      toast(`Series re-sincronizadas con el Worker${Number.isFinite(r.series) ? `: ${r.series} en seguimiento` : ""}.`);
    } else if (r?.ok) {
      toast("El Worker respondió, pero no confirmó el registro de las series: mira el estado de arriba.");
    } else if (r?.enCurso) {
      toast("Ya hay una sincronización en curso; espera unos segundos y mira el estado.");
    } else {
      toast(`No se pudieron re-sincronizar las series: ${mensajePush(r?.error)}`);
    }
  } finally {
    b.disabled = false;
    refrescarPush();
  }
});
$("ajPushLista").addEventListener("click", async () => {
  const act = await listaActivaInfo();
  if (!act) return;
  localStorage.setItem("pushListaId", act.id);
  localStorage.setItem("pushListaNombre", act.name);
  const r = await sincronizarPush({ inmediato: true, forzar: true });
  toast(r?.ok
    ? `Ahora se avisa de las series de «${act.name || "esta lista"}»`
    : `Se seguirá «${act.name || "esta lista"}», pero no se pudo sincronizar: ${mensajePush(r?.error)}`);
  refrescarPush();
});
refrescarPush();

function actualizarBotonPendientes() {
  filtroPendientesEl.hidden = filtroEstado !== "-";
  filtroPendientesEl.setAttribute("aria-pressed", String(filtroPendientes));
}
filtroPendientesEl.addEventListener("click", () => {
  filtroPendientes = !filtroPendientes;
  guardarFiltros();
  render();
});

// ---- Qué número de la dirección es el del capítulo ----
// ref = { seg, num } (parte de la ruta) o { q, num } (parámetro de la dirección). `num` cuenta los números de
// esa parte DESDE EL FINAL (-1 = el último), así no se rompe si el nombre de la serie lleva números.
// Candidatos a número de capítulo en un trozo de URL. Se descartan identificadores
// muy largos (>=9 dígitos, p. ej. el id de serie de manhwaweb) y un sufijo final de
// parte tipo _01/-01 si hay otro candidato: en «overgeared-_1741374576975-239_01»
// el capítulo es 239, no el id ni la parte 01.
function candidatosCapitulo(texto) {
  const s = String(texto || "");
  const nums = [...s.matchAll(/\d+/g)].map((m, i, arr) => ({
    texto: m[0], valor: parseInt(m[0], 10), inicio: m.index, fin: m.index + m[0].length,
    indice: i, total: arr.length,
  }));
  const plausibles = nums.filter((n) => n.texto.length < 9);
  return nums.map((n) => ({
    ...n,
    esId: n.texto.length >= 9,
    esParte: plausibles.length > 1 && n.indice === n.total - 1 && n.fin === s.length &&
      /^0\d$/.test(n.texto) && /[_-]/.test(s[n.inicio - 1] || ""),
  }));
}
function elegirCandidatoCapitulo(texto) {
  const c = candidatosCapitulo(texto).filter((n) => !n.esId);
  const sinParte = c.filter((n) => !n.esParte);
  return (sinParte.length ? sinParte : c).at(-1) || null;
}
function refCapituloPorDefecto(urlStr) {
  try {
    const u = new URL(urlStr);
    const segs = u.pathname.split("/");
    for (let i = segs.length - 1; i >= 0; i--) {
      const c = elegirCandidatoCapitulo(segs[i]);
      if (c) return { seg: i, num: c.indice - c.total };
    }
    const params = [...u.searchParams];
    const ordenados = [
      ...params.filter(([k]) => /^(?:cap(?:itulo)?|chapter|episodio|episode|numero|num|n)$/i.test(k)),
      ...params.filter(([k]) => !/^(?:cap(?:itulo)?|chapter|episodio|episode|numero|num|n)$/i.test(k)),
    ];
    for (const [k, v] of ordenados) {
      const c = elegirCandidatoCapitulo(v);
      if (c) return { q: k, num: c.indice - c.total };
    }
  } catch (e) {}
  return null;
}
// Recetas guardadas antes de la heurística: si la marca apunta al id largo o al
// sufijo de parte _01/-01, se corrige sola; una marca explícita razonable se respeta.
function refCapituloEfectiva(urlStr, guardada) {
  const porDefecto = refCapituloPorDefecto(urlStr);
  if (!guardada || typeof guardada !== "object") return porDefecto;
  try {
    const u = new URL(urlStr);
    const trozo = guardada.q !== undefined ? u.searchParams.get(guardada.q)
      : u.pathname.split("/")[guardada.seg];
    if (trozo === null || trozo === undefined) return porDefecto;
    const nums = candidatosCapitulo(trozo);
    const i = Number.isFinite(guardada.num) ? nums.length + guardada.num : -1;
    const elegido = nums[i];
    if (!elegido || elegido.esId || elegido.esParte) return porDefecto || guardada;
  } catch (e) { return porDefecto; }
  return guardada;
}
function urlCapituloSiguiente(urlStr, ref) {
  if (!ref) return "";
  try {
    const u = new URL(urlStr);
    const sumar = (s) => {
      const total = (s.match(/\d+/g) || []).length;
      const objetivo = total + ref.num;
      if (!total || objetivo < 0 || objetivo >= total) return null;
      let k = -1;
      return s.replace(/\d+/g, (m) => (++k === objetivo ? String(parseInt(m, 10) + 1).padStart(m.length, "0") : m));
    };
    if (ref.q !== undefined) {
      const v = u.searchParams.get(ref.q);
      const n = v === null ? null : sumar(v);
      if (n === null) return "";
      u.searchParams.set(ref.q, n);
    } else {
      const segs = u.pathname.split("/");
      const n = segs[ref.seg] === undefined ? null : sumar(segs[ref.seg]);
      if (n === null) return "";
      segs[ref.seg] = n;
      u.pathname = segs.join("/");
    }
    u.hash = "";
    return u.href;
  } catch (e) { return ""; }
}
// Otras webs (páginas fuente): se suma 1 al último número de la dirección del capítulo y se comprueba con el
// patrón de la fuente (así /serie/1/ -> /serie/2/ y /leer/x-12 -> /leer/x-13, pero no se inventa nada raro)
let fuentesCache = [];
// Manhwaweb viene integrado en Descubrir, pero sus series en «Viendo» no
// dependen de una receta importada de la extensión: sin esta fuente virtual
// siguienteCapitulo() devolvía "" y nunca salía el ⏭ (bug v1.9.0). La
// confirmación la hace pwa-api contra su API (seeprevpost), no contra el
// HTML SPA, que responde 200 con la misma cáscara exista o no el capítulo.
const FUENTE_MANHWAWEB = { id: "manhwaweb-integrada", nombre: "Manhwaweb",
  origen: "https://manhwaweb.com", patron: "^/leer(?:_18)?/[^/]+/?$", capitulo: null, activa: true };
function esCapituloManhwaweb(u) {
  try {
    const x = new URL(String(u || ""));
    return /^(?:www\.)?manhwaweb\.com$/i.test(x.hostname) && /^\/leer(?:_18)?\/[^/]+\/?$/.test(x.pathname);
  } catch (e) { return false; }
}
function fuenteDe(u) {
  if (esCapituloManhwaweb(u)) {
    const receta = fuentesCache.find((x) => /manhwaweb\.com$/i.test(String(x.origen || "").replace(/^https?:\/\//i, "")));
    if (receta && receta.activa === false) return undefined; // desactivada a mano en Opciones
    return FUENTE_MANHWAWEB;
  }
  return fuentesCache.find((x) => x.activa !== false && String(u || "").startsWith(x.origen + "/"));
}
function urlSiguienteFuente(u) {
  const f = fuenteDe(u);
  if (!f) return "";
  // El número del capítulo lo marca el usuario en la receta; sin marcar, se usa el último número de la ruta
  const sig = urlCapituloSiguiente(u, refCapituloEfectiva(u, f.capitulo));
  try { return sig && new RegExp(f.patron).test(new URL(sig).pathname) ? sig : ""; } catch (e) { return ""; }
}
function siguienteCapitulo(u) { return fuenteDe(u) ? urlSiguienteFuente(u) : (urlSiguienteCap(u) || urlSiguienteFuente(u)); }

// ¿Existe ya el capítulo siguiente en esa otra web? Lo comprueba background (CAP_EXISTE) y se recuerda:
// confirmado que existe -> 30 días; sin confirmar (no existe o no se sabe) -> solo 60 s, para que un
// falso negativo (p. ej. una web SPA que aún no enlazaba el capítulo) no tape los reintentos.
// Si no está confirmado, el botón no se muestra.
const SIG_FUENTE_CACHE = "sigFuente5";
const SIG_FUENTE_TTL_CONFIRMADO = 30 * 864e5;
const SIG_FUENTE_TTL_SIN_CONFIRMAR = 60e3;
let sigCache = {};
try { sigCache = JSON.parse(localStorage.getItem(SIG_FUENTE_CACHE) || "{}") || {}; } catch (e) { sigCache = {}; }
if (typeof sigCache !== "object" || Array.isArray(sigCache)) sigCache = {};
const enSig = new Set();
// Al abrir la página, cada ⏭ sin confirmar se reevalúa una vez por sesión aunque su
// caché false/null esté fresca; este conjunto evita repetirlo en cada render.
const sigReevaluadasAlAbrir = new Set();
function sigFuenteInfo(sig) {
  const c = sigCache[sig];
  if (!c || typeof c !== "object") return { existe: undefined, fresco: false, url: "" };
  const ttl = c.e === true ? SIG_FUENTE_TTL_CONFIRMADO : SIG_FUENTE_TTL_SIN_CONFIRMAR;
  return { existe: c.e, fresco: Date.now() - c.ts < ttl, url: typeof c.url === "string" ? c.url : "" };
}
function debeSolicitarSigFuente(clave, existe, fresco) {
  if (existe === true) {
    if (fresco) return false; // confirmado: no se reevalúa al abrir
    sigReevaluadasAlAbrir.add(clave); // caducado: se comprueba, y si pasa a sin confirmar no se repite al redibujar
    return true;
  }
  if (!sigReevaluadasAlAbrir.has(clave)) { sigReevaluadasAlAbrir.add(clave); return true; }
  return !fresco;
}
// Diagnóstico visible por fuente (Opciones > Otras páginas fuente): solo conteo y
// fecha del último escaneo que devuelve GET_FUENTES en f.diagnostico; sin él, 0/nunca.
function textoDiagnosticoFuente(f) {
  const d = f?.diagnostico && typeof f.diagnostico === "object" ? f.diagnostico : {};
  const n = Number(d.capsConocidos);
  const conocidos = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
  const bruto = d.ultimoEscaneo;
  const fecha = bruto === null || bruto === undefined || bruto === "" ? null
    : new Date(typeof bruto === "number" || /^\d+$/.test(String(bruto).trim()) ? Number(bruto) : bruto);
  const cuando = fecha && !Number.isNaN(fecha.getTime()) ? fecha.toLocaleString("es-ES") : "nunca";
  return `Capítulos conocidos: ${conocidos} · último escaneo: ${cuando}`;
}
const colaSig = [];
let activasSig = 0;
function solicitarSigFuente(sig, serie, patron, actual) {
  if (enSig.has(sig)) return;
  enSig.add(sig);
  colaSig.push({ sig, serie, patron, actual });
  siguienteSigFuente();
}
function siguienteSigFuente() {
  while (activasSig < 3 && colaSig.length) { activasSig++; consultarSigFuente(colaSig.shift()); }
}
function guardarSigCache() {
  podarCacheCapitulos(sigCache, { maxEntradas: 600, conservar: 500, maxEdadMs: 40 * 864e5 });
  try { localStorage.setItem(SIG_FUENTE_CACHE, JSON.stringify(sigCache)); } catch (e) {}
}
function consultarSigFuente({ sig, serie, patron, actual }) {
  enviarMensaje({ type: "CAP_EXISTE", url: sig, serie, patron, actual })
    .then((r) => {
      const urlExacta = r?.ok && r.existe === true ? urlSegura(r.url) : "";
      sigCache[sig] = { e: r?.ok && typeof r.existe === "boolean" ? r.existe : null, ts: Date.now(),
        ...(urlExacta ? { url: urlExacta } : {}) };
      guardarSigCache();
      (botonesSiguiente.get(sig) || []).forEach((redibujar) => redibujar());
      volverAFiltrarPendientes();
    })
    .catch(() => {
      sigCache[sig] = { e: null, ts: Date.now() }; // sin comprobar: TTL corto y ↻ para reintentar
      guardarSigCache();
      (botonesSiguiente.get(sig) || []).forEach((redibujar) => redibujar());
    })
    .finally(() => { enSig.delete(sig); activasSig--; siguienteSigFuente(); });
}

// Enlace al capítulo siguiente del último guardado (".../media/<serie>/<n>" -> n + 1; la ficha sin número -> 1), o "" si no se puede
function urlSiguienteCap(u) {
  const m = String(u || "").match(/^(https?:\/\/[^?#\s]*\/media\/[^/?#]+)(?:\/(\d+))?\/?(?:[?#].*)?$/i);
  return m ? `${m[1]}/${m[2] ? parseInt(m[2], 10) + 1 : 1}` : ""; // sin número (ficha de la serie): el siguiente es el 1
}


// Estado del capítulo siguiente de una serie, ya resuelto con las cachés:
// { sig, fuenteWeb, inf, estado, mostrar } (estado de estadoSiguienteCapitulo).
function infoSiguienteCapitulo(anime) {
  const sigClave = anime?.status === "-" ? urlSegura(siguienteCapitulo(anime.lastEpisodeUrl)) : "";
  const fuenteWeb = sigClave ? fuenteDe(anime.lastEpisodeUrl) : null;
  const inf = sigClave && !fuenteWeb ? slugYNumero(sigClave) : null;
  const infoFuente = fuenteWeb ? sigFuenteInfo(sigClave) : null;
  // La URL exacta confirmada (Manhwaweb: puede ser decimal o con otro
  // sufijo) manda sobre la provisional construida sumando 1.
  const sig = infoFuente?.existe === true && infoFuente.url ? infoFuente.url : sigClave;
  const { estado, mostrar } = estadoSiguienteCapitulo({
    status: anime?.status,
    sig,
    esFuenteExterna: !!fuenteWeb,
    existeFuente: infoFuente ? infoFuente.existe : undefined,
    max: inf ? capsInfo(inf.slug, inf.n).max : undefined,
    n: inf ? inf.n : undefined,
  });
  return { sig, sigClave, fuenteWeb, inf, estado, mostrar };
}
// Fuerza una nueva comprobación del siguiente capítulo (botón ↻ y menú):
// borra la caché de ese slug/URL y vuelve a consultar, sin abrir nada.
function reintentarComprobacionSiguiente(anime) {
  const info = infoSiguienteCapitulo(anime);
  if (info.estado !== "sin-comprobar") return false;
  if (info.fuenteWeb) {
    delete sigCache[info.sigClave];
    guardarSigCache();
    sigReevaluadasAlAbrir.add(info.sigClave); // ya se pide aquí: que el redibujo no la repita
    solicitarSigFuente(info.sigClave, anime.url, info.fuenteWeb.patron, anime.lastEpisodeUrl);
  } else if (info.inf) {
    delete epsCache[info.inf.slug];
    guardarEpsCache();
    solicitarCapitulos(info.inf.slug);
  } else {
    toast("No se pudo comprobar si hay capítulo nuevo");
    return false;
  }
  toast("Comprobando si hay capítulo nuevo…");
  return true;
}
// Invalida la caché que decidiría el PRÓXIMO capítulo tras abrir `sig`, para
// que se compruebe de nuevo en vez de heredar la confirmación anterior.
function invalidarCacheSiguiente(anime, sig) {
  const inf = slugYNumero(sig);
  if (inf && !fuenteDe(sig)) {
    delete epsCache[inf.slug];
    guardarEpsCache();
    solicitarCapitulos(inf.slug);
    return;
  }
  const proximo = urlSegura(siguienteCapitulo(sig));
  delete sigCache[sig];
  if (proximo) {
    delete sigCache[proximo];
    sigReevaluadasAlAbrir.add(proximo);
    const fuente = fuenteDe(sig);
    if (fuente) solicitarSigFuente(proximo, anime?.url, fuente.patron, sig);
  }
  guardarSigCache();
}
// Abre el siguiente capítulo CONFIRMADO, lo marca como último visto,
// registra actividad, invalida la caché del próximo y refresca avisos.
// `alGuardar(ok)` permite a la card/menú redibujar tras guardar.
function abrirSiguienteCapitulo(anime, sig, alGuardar) {
  if (!sig) return false;
  window.open(sig, "_blank", "noopener");
  const previo = anime.lastEpisodeUrl;
  anime.lastEpisodeUrl = sig;
  registrarActividad(anime);
  invalidarCacheSiguiente(anime, sig);
  actualizarContadorAvisos();
  guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "lastEpisodeUrl", valor: sig })
    .then((ok) => {
      if (!ok) anime.lastEpisodeUrl = previo;
      actualizarContadorAvisos();
      if (alGuardar) alGuardar(ok);
    });
  return true;
}

function esGrupo(a) { return !!a?.isGroup; }
let cacheMiembrosRender = null; // solo durante un render(): ver renderInterno
function miembrosDeGrupo(grupo) {
  const clave = String(grupo.title || "").trim();
  if (cacheMiembrosRender?.has(clave)) return cacheMiembrosRender.get(clave);
  const miembros = todosLosAnimes.filter(a => !esGrupo(a) && String(a.group || "").trim() === clave);
  if (cacheMiembrosRender) cacheMiembrosRender.set(clave, miembros);
  return miembros;
}
function grupoCoincideFiltro(grupo) {
  const miembros = miembrosDeGrupo(grupo);
  if (!filtroEstado) return true;
  return miembros.some(a => a.status === filtroEstado);
}
function grupoTienePendiente(grupo) {
  return miembrosDeGrupo(grupo).some(tieneCapituloPendiente);
}
function elementosPrincipales() {
  const norm = (v) => String(v || "").trim();
  // Grupos con el mismo nombre (creados a la vez en dos dispositivos): se muestra solo uno
  const vistos = new Set();
  const grupos = todosLosAnimes.filter(esGrupo).filter(g => {
    const k = norm(g.title).toLowerCase();
    if (vistos.has(k)) return false;
    vistos.add(k); return true;
  });
  const nombres = new Set(grupos.map(g => norm(g.title)));
  // Una serie cuyo grupo ya no existe (renombrado/borrado en otro dispositivo) se muestra suelta en vez de desaparecer
  const sueltos = todosLosAnimes.filter(a => !esGrupo(a) && (!norm(a.group) || !nombres.has(norm(a.group))));
  return [...grupos, ...sueltos];
}

// Una colección cuenta como UN elemento en los contadores de la lista (chips,
// estadísticas, panel de géneros): por estado suma una vez si algún miembro
// está en ese estado (con miembros en estados mixtos puede sumar en varios
// chips, igual que la card aparece al filtrar por cualquiera de ellos), y su
// nota/géneros son los propios del grupo, no los de cada miembro.
function elementoEnEstado(a, estado) {
  return esGrupo(a) ? miembrosDeGrupo(a).some((m) => m.status === estado) : a.status === estado;
}
function conteoPorEstado(elementos) {
  const conteo = {};
  ESTADOS.forEach((e) => { conteo[e.value] = elementos.filter((a) => elementoEnEstado(a, e.value)).length; });
  return conteo;
}

function pintarBarraAgrupar() {
  const barra = $("barraMover");
  if (!modoAgrupar) { barra.hidden = true; return; }
  barra.innerHTML = "";
  const n = seleccionAgrupar.size;
  const texto = el("span", { className: "grupo-barra-texto", textContent: n < 2 ? `${n} seleccionada${n === 1 ? "" : "s"} · elige al menos 2` : `${n} series seleccionadas` });
  const agrupar = el("button", { className: "btn-mini btn-agrupar-ok", type: "button", textContent: "Agrupar", disabled: n < 2 });
  agrupar.addEventListener("click", crearGrupoDesdeSeleccion);
  const limpiar = el("button", { className: "btn-mini", type: "button", textContent: "Limpiar", disabled: n === 0,
    onclick: () => { seleccionAgrupar.clear(); pintarBarraAgrupar(); render(); } });
  barra.append(texto, agrupar, limpiar);
  barra.hidden = false;
}

async function crearGrupoDesdeSeleccion() {
  const filas = [...seleccionAgrupar];
  if (filas.length < 2) return;
  const nombre = prompt("Nombre del grupo:", "");
  if (!nombre || !nombre.trim()) return;
  const res = await enviarMensaje({ type: "CREATE_GROUP", name: nombre.trim(), rows: filas, listaId: listaCargadaId || undefined });
  if (!res?.ok) { toast(mensajeError(res?.error || "No se pudo crear el grupo")); return; }
  seleccionAgrupar.clear();
  modoAgrupar = false;
  $("btnAgrupar").setAttribute("aria-pressed", "false");
  await cargar();
  toast(`Grupo «${nombre.trim()}» creado`);
}

function renderGrupoItem(grupo) {
  const card = el("div", { className: "card card-grupo" });
  card.dataset.estado = "";
  card.dataset.row = grupo.row;

  // Un grupo puede no tener todavía su portada propia en la fila de la hoja
  // (por ejemplo después de una sincronización antigua). Si algún miembro
  // tiene portada, la usamos como respaldo. Después se carga con el mismo
  // pipeline de portadas que utilizan las series normales.
  const miembroConPortada = miembrosDeGrupo(grupo).find(a => a?.cover);
  const coverGrupo = String(grupo.cover || miembroConPortada?.cover || "").trim();
  const portada = coverGrupo
    ? crearPortada({ ...grupo, cover: coverGrupo }, "portada portada-grupo", observador)
    : el("div", { className: "portada portada-grupo" }, el("div", { className: "sin-portada", textContent: "Grupo" }));
  const score = el("input", { className: "nota", type: "number", inputMode: "decimal", step: "0.1", min: "0.1", max: "10",
    value: textoNotaVisible(grupo), placeholder: "-", title: "Nota propia del grupo" });
  aplicarColorNota(score);
  score.addEventListener("input", () => aplicarColorNota(score));
  score.addEventListener("change", () => {
    let v = String(score.value || "").replace(",", ".").trim();
    if (v !== "") {
      const n = parseFloat(v);
      v = Number.isFinite(n) && n > 0 ? String(Math.min(10, n)) : "";
      score.value = v;
    }
    const previo = grupo.score;
    grupo.score = v;
    aplicarColorNota(score);
    guardar({ type: "UPDATE_ANIME", row: grupo.row, campo: "score", valor: v }, score)
      .then((ok) => { if (!ok) { grupo.score = previo; score.value = textoNotaVisible(grupo); aplicarColorNota(score); } });
  });
  portada.append(score);

  // Modo normal: tocar la portada (con imagen, «Sin portada» o el hueco
  // «Grupo») abre el diálogo del grupo, como el botón del título. La nota
  // sobre la portada sigue editable: los controles no abren el diálogo.
  // En modo agrupar/edición la portada no compite con esos modos (igual que
  // la de una serie en renderItem); el título sigue abriendo el grupo, que
  // es el comportamiento que ya tenían los grupos en esos modos. Sin
  // tabindex/role propios: el botón del título ya es la vía de teclado y
  // un segundo foco por card (con la nota anidada) solo estorbaría.
  if (!modoEdicion && !modoAgrupar) {
    portada.classList.add("portada-enlace");
    portada.setAttribute("aria-label", `Abrir grupo ${grupo.title || ""}`);
  }
  portada.addEventListener("click", (e) => {
    if (modoEdicion || modoAgrupar) return;
    if (e.target.closest("button, select, input, a, label, textarea")) return;
    abrirDialogoGrupo(grupo);
  });

  const info = el("div", { className: "info" });
  const btn = el("button", { className: "titulo titulo-grupo", type: "button", textContent: grupo.title, title: "Abrir grupo" });
  const miembros = miembrosDeGrupo(grupo);
  btn.addEventListener("click", () => abrirDialogoGrupo(grupo));
  const meta = el("div", { className: "grupo-meta", textContent: `${miembros.length} ${miembros.length === 1 ? "serie" : "series"}` });
  info.append(btn, meta);
  if (grupo.genre) info.append(el("button", { className: "genero", type: "button", textContent: parseGeneros(grupo.genre).join(" · ") || "Sin género" }));
  card.append(portada, info);
  return card;
}

// Portadas de los miembros dentro del diálogo (1.35.6). El observador general
// solo vigila #lista. Antes (1.35.4, extensión) todo dependía de un
// IntersectionObserver creado ANTES de append/showModal, con raíz
// .grupo-miembros desconectada y el diálogo cerrado: en la ventana pequeña
// del popup no disparaba para las cards visibles y las portadas solo
// aparecían al maximizar. Ahora las primeras PORTADAS_GRUPO_INMEDIATAS se
// cargan de inmediato (el pipeline ya limita la concurrencia con
// portadaSlots —4 en PWA, 6 en extensión— y
// cachea/deduplica) y solo el resto de un grupo enorme va con observador,
// creado DESPUÉS de showModal con la lista ya en el documento, más un
// respaldo por scroll del contenedor por si el observador no dispara.
let observadorGrupo = null;
const PORTADAS_GRUPO_INMEDIATAS = 24;
function cargarPortadasDialogoGrupo(lista) {
  observadorGrupo?.disconnect();
  observadorGrupo = null;
  const imgs = [...lista.querySelectorAll("img.cover[data-src]")];
  const cargar = (img) => {
    observador.unobserve(img); // fuera de #lista: el observador general nunca la dispararía
    const src = img.dataset.src;
    const enMemoria = srcPortadaEnMemoria(src);
    if (enMemoria) asignarSrcPortada(img, enMemoria);
    else cargarPortada(src).then((r) => { if (r) asignarSrcPortada(img, r); else img.dispatchEvent(new Event("error")); });
  };
  imgs.slice(0, PORTADAS_GRUPO_INMEDIATAS).forEach(cargar);
  const resto = imgs.slice(PORTADAS_GRUPO_INMEDIATAS).filter((img) => !img.getAttribute("src"));
  if (!resto.length) return;
  observadorGrupo = new IntersectionObserver((entradas, obs) => {
    entradas.forEach((e) => { if (e.isIntersecting) { obs.unobserve(e.target); cargar(e.target); } });
  }, { root: lista, rootMargin: "300px" });
  resto.forEach((img) => { observador.unobserve(img); observadorGrupo.observe(img); });
  // Respaldo: al hacer scroll, carga lo que ya entró en la zona visible
  // aunque el observador no haya disparado. La lista se recrea en cada
  // apertura, así que el listener muere con ella.
  lista.addEventListener("scroll", () => {
    const caja = lista.getBoundingClientRect();
    resto.forEach((img) => {
      if (img.getAttribute("src")) return;
      const r = img.getBoundingClientRect();
      if (r.top < caja.bottom + 300 && r.bottom > caja.top - 300) { observadorGrupo?.unobserve(img); cargar(img); }
    });
  }, { passive: true });
}
dlgGrupoEl.addEventListener("close", () => observadorGrupo?.disconnect());
function abrirDialogoGrupo(grupo) {
  const miembros = miembrosDeGrupo(grupo);
  dlgGrupoEl.innerHTML = "";
  const titulo = el("h2", { textContent: grupo.title });
  const contador = el("span", { className: "grupo-contador", textContent: `${miembros.length} ${miembros.length === 1 ? "serie" : "series"}` });
  const cabecera = el("div", { className: "grupo-cabecera" }, titulo, contador);
  const sub = el("p", { className: "ayuda-opciones", textContent: "La nota del grupo es independiente de las notas de cada serie." });
  const lista = el("div", { className: "grupo-miembros" });
  miembros.forEach(a => lista.append(renderItem(a, false, true)));
  if (!miembros.length) lista.append(el("p", { className: "vacio-listas", textContent: "El grupo está vacío." }));

  const nombre = el("input", { type: "text", value: grupo.title, placeholder: "Nombre del grupo", ariaLabel: "Nombre del grupo" });
  const nota = el("input", { type: "number", step: "0.1", min: "0.1", max: "10", value: textoNotaVisible(grupo), placeholder: "-", ariaLabel: "Nota del grupo" });
  const genero = el("input", { type: "text", value: grupo.genre || "", placeholder: "Géneros", ariaLabel: "Géneros del grupo" });
  const portada = el("input", { type: "url", value: grupo.cover || "", placeholder: "URL de portada", ariaLabel: "Portada del grupo" });
  const guardarGrupo = el("button", { className: "btn", type: "button", textContent: "Guardar cambios" });
  guardarGrupo.addEventListener("click", async () => {
    let n = String(nota.value || "").replace(",", ".").trim();
    if (n) {
      const x = parseFloat(n);
      n = Number.isFinite(x) && x > 0 ? String(Math.min(10, x)) : "";
    }
    const r = await enviarMensaje({ type: "UPDATE_GROUP", row: grupo.row, listaId: listaCargadaId || undefined, cambios: { title: nombre.value.trim(), score: n, genre: genero.value.trim(), cover: portada.value.trim() } });
    if (!r?.ok) { toast(mensajeError(r?.error || "No se pudo guardar el grupo")); return; }
    dlgGrupoEl.close();
    await cargar();
    toast("Grupo guardado");
  });

  const editarContenido = el("button", { className: "btn-mini", type: "button", textContent: "Añadir / quitar series…" });
  editarContenido.addEventListener("click", () => editarMiembrosGrupo(grupo));
  const desagrupar = el("button", { className: "btn-mini peligro", type: "button", textContent: "Deshacer grupo" });
  desagrupar.addEventListener("click", async () => {
    if (!confirm(`¿Deshacer «${grupo.title}»? Las ${miembros.length} series volverán a aparecer sueltas.`)) return;
    const r = await enviarMensaje({ type: "UNGROUP", row: grupo.row, listaId: listaCargadaId || undefined });
    if (!r?.ok) { toast(mensajeError(r?.error || "No se pudo deshacer el grupo")); return; }
    dlgGrupoEl.close();
    await cargar();
    toast("Grupo deshecho");
  });

  const campo = (clase, etiqueta, input) => el("label", { className: `campo-ed ${clase}` }, etiqueta, input);
  const campos = el("div", { className: "grupo-campos" },
    campo("ancho", "Nombre", nombre),
    campo("", "Nota", nota),
    campo("", "Géneros", genero),
    campo("ancho", "Portada (URL)", portada)
  );
  const pie = el("div", { className: "grupo-pie" }, desagrupar,
    el("span", { className: "grupo-pie-espacio" }),
    editarContenido, el("button", { className: "btn-mini", type: "button", textContent: "Cerrar", onclick: () => dlgGrupoEl.close() }), guardarGrupo);
  dlgGrupoEl.append(cabecera, sub, campos,
    el("div", { className: "grupo-seccion" }, el("h3", { textContent: "Series del grupo" })),
    lista, pie);
  if (!dlgGrupoEl.open) dlgGrupoEl.showModal();
  cargarPortadasDialogoGrupo(lista); // tras showModal, con la lista ya en el documento
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // sin foco automático en el campo «Nombre»
}

function editarMiembrosGrupo(grupo) {
  observadorGrupo?.disconnect(); // las cards de miembros se sustituyen por la selección
  const disponibles = todosLosAnimes.filter(a => !esGrupo(a));
  dlgGrupoEl.innerHTML = "";
  const checks = new Map();
  const filasEl = new Map();
  const lista = el("div", { className: "grupo-seleccion" });
  const contador = el("span", { className: "grupo-contador" });
  const actualizarContador = () => {
    const n = [...checks.values()].filter(cb => cb.checked).length;
    contador.textContent = `${n} ${n === 1 ? "marcada" : "marcadas"}`;
  };
  disponibles.forEach(a => {
    const cb = el("input", { type: "checkbox", checked: String(a.group || "") === String(grupo.title || "") });
    cb.addEventListener("change", () => { fila.classList.toggle("marcada", cb.checked); actualizarContador(); });
    checks.set(a.row, cb);
    const mini = el("span", { className: "grupo-mini" });
    const coverSegura = a.cover ? urlSegura(String(a.cover).replace(/^http:\/\//i, "https://")) : "";
    if (coverSegura) mini.style.backgroundImage = `url("${coverSegura.replace(/\\/g, "%5C").replace(/"/g, "%22")}")`;
    const fila = el("label", { className: "grupo-fila" + (cb.checked ? " marcada" : "") }, cb, mini, el("span", { className: "grupo-fila-titulo", textContent: a.title }));
    filasEl.set(a.row, { fila, texto: normalizar(a.title) });
    lista.append(fila);
  });
  const buscador = el("input", { type: "search", className: "grupo-buscar", placeholder: "Buscar serie…", ariaLabel: "Buscar serie" });
  buscador.addEventListener("input", () => {
    const q = normalizar(buscador.value.trim());
    filasEl.forEach(({ fila, texto }) => { fila.hidden = !!q && !texto.includes(q); });
  });
  actualizarContador();
  const guardarMiembros = el("button", { className: "btn", type: "button", textContent: "Guardar contenido" });
  guardarMiembros.addEventListener("click", async () => {
    const filas = [...checks.entries()].filter(([,cb]) => cb.checked).map(([row]) => row);
    if (!filas.length) {
      if (!confirm("El grupo quedará vacío y se eliminará. ¿Continuar?")) return;
    }
    const r = await enviarMensaje({ type: "SET_GROUP_MEMBERS", row: grupo.row, filas, listaId: listaCargadaId || undefined });
    if (!r?.ok) { toast(mensajeError(r?.error || "No se pudo actualizar el grupo")); return; }
    dlgGrupoEl.close();
    await cargar();
    toast("Contenido del grupo actualizado");
  });
  dlgGrupoEl.append(
    el("div", { className: "grupo-cabecera" }, el("h2", { textContent: `Editar «${grupo.title}»` }), contador),
    el("p", { className: "ayuda-opciones", textContent: "Marca las series que deben pertenecer al grupo. Las que desmarques vuelven a la lista principal." }),
    buscador, lista,
    el("div", { className: "grupo-pie" }, el("span", { className: "grupo-pie-espacio" }),
      el("button", { className: "btn-mini", type: "button", textContent: "Cancelar", onclick: () => abrirDialogoGrupo(grupo) }), guardarMiembros));
}

// Entrada escalonada de las cards: solo en el primer render con lista no
// vacía (v1.32, puramente visual). Este flag evita repetirla en búsquedas,
// filtros y demás repintados.
let entradaAnimada = false;

function render() {
  const cachePrevia = cacheMiembrosRender;
  cacheMiembrosRender = new Map();
  try { renderInterno(); } finally { cacheMiembrosRender = cachePrevia; }
}
function renderInterno() {
  // Preservar scroll de la lista y foco: render() recrea las cards y sin esto
  // se pierde la posición (y el foco si estaba en un control de una card/chip).
  const scrollPrevio = listaEl.scrollTop;
  const activo = document.activeElement;
  let focoPrevio = null;
  if (activo && listaEl.contains(activo)) {
    const card = activo.closest(".card");
    focoPrevio = { row: card?.dataset.row, clase: activo.className, aria: activo.getAttribute?.("aria-label") };
  } else if (activo && chipsEl.contains(activo)) {
    focoPrevio = { chip: activo.dataset.estado ?? "" };
  }
  const restaurarVista = () => {
    listaEl.scrollTop = scrollPrevio;
    if (!focoPrevio || document.activeElement !== document.body) return;
    let destino = null;
    if (focoPrevio.chip !== undefined) destino = [...chipsEl.children].find((c) => (c.dataset.estado ?? "") === focoPrevio.chip);
    else if (focoPrevio.row !== undefined) {
      const card = listaEl.querySelector(`.card[data-row="${CSS.escape(String(focoPrevio.row))}"]`);
      if (card) destino = [...card.querySelectorAll("input, select, button, a[href]")]
        .find((c) => c.className === focoPrevio.clase && (c.getAttribute?.("aria-label") || null) === (focoPrevio.aria || null));
    }
    destino?.focus({ preventScroll: true });
    listaEl.scrollTop = scrollPrevio;
  };
  botonesSiguiente.clear(); // las cards se recrean: se vuelven a registrar al dibujarlas
  actualizarBotonPendientes();
  const orden = ordenEl.value;
  // Con los avisos activados en la PWA hay que conocer los capítulos de todas las series en «Viendo» (en la extensión lo hace el segundo plano).
  // El orden «Con capítulo nuevo primero» también los necesita para ordenar.
  if (pendientesActivo() || orden === "pendientes" || (ajustes.avisosCaps && !ES_EXTENSION)) prepararPendientes();
  actualizarContadorAvisos();
  const q = normalizar(busquedaEl.value.trim());

  let lista = elementosPrincipales().filter((a) => {
    if (esGrupo(a)) {
      if (!grupoCoincideFiltro(a)) return false;
      if (pendientesActivo() && !grupoTienePendiente(a)) return false;
    } else {
      if (filtroEstado && a.status !== filtroEstado) return false;
      if (pendientesActivo() && !tieneCapituloPendiente(a)) return false;
    }
    if (!pasaGeneros(a, filtroGeneros)) return false;
    if (q && !normalizar(a.title).includes(q)) return false;
    return true;
  });

  if (orden && ORDENES_LISTA.includes(orden)) {
    // Decorate-sort-undecorate: las claves (título normalizado, nota,
    // pendiente, actividad) se calculan una vez por elemento y render, no
    // dentro del comparador; con ~490 series no se congela. Las colecciones
    // ordenan por su representante: título y nota del grupo, pendiente si
    // algún miembro lo está y actividad/fila máximas de los miembros.
    // Una serie sin nota va siempre al final en ambos sentidos de nota
    // (compararOrden), y el desempate es la posición original (estable).
    const conActividad = orden === "recientes" || orden === "pendientes";
    lista = lista.map((a, posicion) => {
      const miembros = esGrupo(a) ? miembrosDeGrupo(a) : null;
      let actividad = null, row = Number(a.row);
      if (miembros) {
        for (const m of miembros) {
          if (Number.isFinite(Number(m.row))) row = Math.max(Number.isFinite(row) ? row : -Infinity, Number(m.row));
          if (conActividad) {
            const ts = actividadDeSerie(m);
            if (ts !== null) actividad = Math.max(actividad ?? 0, ts);
          }
        }
      }
      if (conActividad) {
        const ts = actividadDeSerie(a);
        if (ts !== null) actividad = Math.max(actividad ?? 0, ts);
      }
      return {
        a,
        claves: {
          nota: numeroNota(a),
          pendiente: orden === "pendientes"
            ? (miembros ? miembros.some(tieneCapituloPendiente) : tieneCapituloPendiente(a))
            : false,
          actividad,
          titulo: a.title || "",
          tituloNorm: normalizar(a.title || ""),
          row: Number.isFinite(row) ? row : null,
          posicion,
        },
      };
    }).sort((x, y) => compararOrden(orden, x.claves, y.claves)).map((x) => x.a);
  }

  renderChips();
  renderPanelGeneros();
  observador.disconnect();
  listaEl.innerHTML = "";

  vacioEl.hidden = lista.length > 0;
  if (lista.length === 0) {
    vacioEl.innerHTML = "";
    if (todosLosAnimes.length === 0) {
      vacioEl.textContent = "Todavía no hay animes. Abre un episodio en animeav1.com y aparecerá aquí.";
    } else if (pendientesActivo() && (consultandoCaps > 0 || colaCaps.length > 0)) {
      vacioEl.textContent = "Comprobando los capítulos publicados…";
    } else {
      vacioEl.append("Ningún anime coincide con estos filtros.", el("br"), el("button", {
        className: "btn", textContent: "Quitar filtros",
        onclick: () => { filtroEstado = ""; filtroPendientes = false; filtroGeneros.clear(); ordenEl.value = ""; busquedaEl.value = ""; guardarFiltros(); render(); },
      }));
    }
    restaurarVista();
    return;
  }
  const animarEntrada = !entradaAnimada;
  if (animarEntrada) entradaAnimada = true;
  const fragmento = document.createDocumentFragment();
  lista.forEach((anime, i) => {
    const card = esGrupo(anime) ? renderGrupoItem(anime) : renderItem(anime);
    fragmento.append(card);
    if (animarEntrada && i < 18) {
      card.style.setProperty("--entrada-delay", `${i * 28}ms`);
      card.classList.add("card-entrada");
      // Al terminar se quita la clase: con fill-mode both, la animación
      // seguiría imponiendo transform y bloquearía el lift del hover.
      card.addEventListener("animationend", () => {
        card.classList.remove("card-entrada");
        card.style.removeProperty("--entrada-delay");
      }, { once: true });
    }
  });
  listaEl.append(fragmento);
  restaurarVista();
}

// --- Tarjeta de cada anime --------------------------------------------------

function crearSelect(options, valorActual, incluirVacio, labelVacio) {
  const select = el("select");
  if (incluirVacio) select.append(el("option", { value: "", textContent: labelVacio || "—", selected: !valorActual }));
  options.forEach((opt) => {
    const value = typeof opt === "string" ? opt : opt.value;
    const label = typeof opt === "string" ? opt : opt.label;
    select.append(el("option", { value, textContent: label, selected: value === valorActual }));
  });
  return select;
}

function flashGuardado(elemento) {
  elemento.classList.add("saved-flash");
  setTimeout(() => elemento.classList.remove("saved-flash"), 700);
}

async function guardar(msg, ...elementos) {
  // Fija la lista cargada y la identidad esperada de la fila: si la lista
  // cambió (otra pestaña, refresco), la API rechaza en vez de escribir mal.
  const m = { ...msg };
  if (m.listaId === undefined && listaCargadaId) m.listaId = listaCargadaId;
  if (m.row !== undefined && !m.esperado) {
    const a = todosLosAnimes.find((x) => x.row === m.row);
    if (a) m.esperado = { title: a.title, url: a.url };
  }
  if (Array.isArray(m.cambios) && !m.esperados) {
    m.esperados = m.cambios.map((c) => {
      const a = todosLosAnimes.find((x) => x.row === c.row);
      return a ? { title: a.title, url: a.url } : null;
    });
  }
  const res = await enviarMensaje(m);
  if (res?.ok) elementos.forEach(flashGuardado);
  else toast(res?.error === "SINCRONIZANDO" ? "Sincronizando con la hoja… repite el cambio en un momento" : "No se pudo guardar el cambio: " + mensajeError(res?.error || "error desconocido"));
  if (res?.ok) {
    // Actividad reciente (orden «Recientes primero»): fila(s) tocadas.
    const filas = [m.row, ...(Array.isArray(m.cambios) ? m.cambios.map((c) => c?.row) : [])];
    for (const fila of filas) {
      if (fila === undefined || fila === null) continue;
      const serie = todosLosAnimes.find((x) => x.row === fila);
      if (serie) registrarActividad(serie);
    }
    guardarListaCache();
  }
  return !!res?.ok;
}

// Color de la nota: rojo (0) -> verde (10). Un 11 (fuera de escala) se marca en amarillo.
// Sin nota (vacío) o nota 0 no se colorea: el 0 significa "sin valorar", así que
// nunca debe verse el rojo de "nota pésima".
function aplicarColorNota(input) {
  const n = parseFloat(String(input.value).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) { input.style.backgroundColor = input.style.color = ""; return; }
  if (n > 10) { input.style.backgroundColor = "#facc15"; input.style.color = "#78350f"; return; }
  input.style.backgroundColor = `hsl(${(n / 10) * 120}, 72%, 38%)`;
  input.style.color = "#fff";
}

function renderItem(anime, cargarPortadaInmediata = false, enGrupo = false) {
  const card = el("div", { className: "card" });
  card.dataset.estado = anime.status || "";
  card.dataset.row = anime.row;

  // Portada con nota y acceso al último capítulo
  const portada = el("div", { className: "portada" });
  let img = null;
  const portadaSegura = anime.cover ? urlSegura(String(anime.cover).replace(/^http:\/\//i, "https://")) : "";
  if (portadaSegura) {
    img = el("img", { className: "cover", alt: "", draggable: false, decoding: "async", referrerPolicy: "strict-origin-when-cross-origin" });
    const portadaSrc = portadaSegura;
    img.dataset.src = portadaSrc;
    img.addEventListener("load", () => img.classList.add("lista"));
    img.addEventListener("error", () => {
      if (reintentarPortada(img, portadaSrc)) return;
      // Fallo definitivo: «Sin portada» en vez de un hueco permanente.
      img.remove();
      if (!portada.querySelector(".sin-portada")) portada.prepend(el("div", { className: "sin-portada", textContent: "Sin portada" }));
    });
    img.referrerPolicy = politicaReferer(portadaSrc);
    portada.append(img);
    // v1.8: ni siquiera las portadas en memoria se asignan fuera de
    // pantalla (antes cada repintado decodificaba cientos de imágenes).
    if (cargarPortadaInmediata) cargarPortada(portadaSrc).then((src) => { if (src) asignarSrcPortada(img, src); else img.dispatchEvent(new Event("error")); });
    else observador.observe(img);
  } else {
    portada.append(el("div", { className: "sin-portada", textContent: "Sin portada" }));
  }

  // El 0 significa "sin valorar": se muestra como "-" (placeholder), nunca como nota.
  const inputScore = el("input", { className: "nota", type: "number", inputMode: "decimal", step: "0.1", min: "0.1", max: "10", value: textoNotaVisible(anime), placeholder: "-", title: "Nota (0.1-10). Vacío o 0 = sin valorar", ariaLabel: "Nota (0.1-10), vacío o 0 significa sin valorar" });
  aplicarColorNota(inputScore);
  inputScore.addEventListener("input", () => aplicarColorNota(inputScore));
  inputScore.addEventListener("change", () => {
    let valor = String(inputScore.value || "").replace(",", ".").trim();
    if (valor !== "") {
      const n = parseFloat(valor);
      if (!Number.isFinite(n)) return;
      // Un 0 escrito a mano se interpreta como "sin valorar" y se guarda vacío.
      valor = n > 0 ? String(Math.min(10, n)) : "";
      inputScore.value = valor;
    }
    const previo = anime.score;
    anime.score = valor;
    aplicarColorNota(inputScore);
    guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "score", valor }, inputScore)
      .then((ok) => { if (!ok) { anime.score = previo; inputScore.value = textoNotaVisible(anime); aplicarColorNota(inputScore); } });
  });

  const btnUltimoCap = el("a", { className: "btn-ultimo-cap", target: "_blank", title: "Ir al último capítulo visto", ariaLabel: "Último capítulo visto", textContent: "▶" });
  // «Viendo»: abre el capítulo siguiente al último registrado y lo marca como el último visto
  const btnSiguienteCap = el("a", { className: "btn-ultimo-cap btn-siguiente", target: "_blank", rel: "noopener", title: "Abrir el siguiente capítulo", ariaLabel: "Siguiente capítulo", textContent: "⏭\uFE0E" });
  btnSiguienteCap.addEventListener("click", (e) => {
    e.preventDefault(); // se abre a mano: así el enlace no cambia mientras se procesa el clic
    // Solo se abre si sigue confirmado en el momento del clic.
    const info = infoSiguienteCapitulo(anime);
    if (!info.mostrar) { actualizarBotonUltimoCap(); return; }
    abrirSiguienteCapitulo(anime, info.sig, () => actualizarBotonUltimoCap());
    actualizarBotonUltimoCap();
  });
  // Sin comprobar: ↻ discreto para reintentar la consulta, sin abrir nada.
  const btnReintentarCap = el("button", { className: "btn-ultimo-cap btn-siguiente-sin-confirmar", type: "button",
    title: "No se pudo comprobar si hay capítulo nuevo; reintentar",
    ariaLabel: "No se pudo comprobar si hay capítulo nuevo; reintentar", textContent: "↻" });
  btnReintentarCap.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    reintentarComprobacionSiguiente(anime);
  });
  // Serie terminada y ya vista hasta el último capítulo publicado: sugiere pasarla a «Visto» con un toque
  const chipVisto = el("button", { className: "btn-mini chip-visto", type: "button", textContent: "✔ Terminada: marcar como Visto", title: "Has visto el último capítulo publicado y la serie ya ha terminado" });
  chipVisto.style.display = "none";
  chipVisto.addEventListener("click", () => { selectEstado.value = "✔"; selectEstado.dispatchEvent(new Event("change")); });
  function actualizarBotonUltimoCap() {
    const ultimoSeguro = urlSegura(anime.lastEpisodeUrl);
    const visible = anime.status === "📉" && !!ultimoSeguro;
    if (visible) btnUltimoCap.href = ultimoSeguro; else btnUltimoCap.removeAttribute("href");
    btnUltimoCap.style.display = visible ? "flex" : "none";
    // ⏭ solo si el siguiente está confirmado; ↻ si no se pudo comprobar;
    // nada si se sabe que aún no está publicado (estadoSiguienteCapitulo).
    const info = infoSiguienteCapitulo(anime);
    if (info.fuenteWeb) {
      const clave = info.sigClave;
      const { existe, fresco } = sigFuenteInfo(clave);
      if (!botonesSiguiente.has(clave)) botonesSiguiente.set(clave, new Set());
      botonesSiguiente.get(clave).add(actualizarBotonUltimoCap);
      if (debeSolicitarSigFuente(clave, existe, fresco)) solicitarSigFuente(clave, anime.url, info.fuenteWeb.patron, anime.lastEpisodeUrl);
    } else if (info.inf) {
      const { fresco } = capsInfo(info.inf.slug, info.inf.n);
      if (!botonesSiguiente.has(info.inf.slug)) botonesSiguiente.set(info.inf.slug, new Set());
      botonesSiguiente.get(info.inf.slug).add(actualizarBotonUltimoCap);
      if (!fresco) solicitarCapitulos(info.inf.slug);
    }
    if (info.mostrar) btnSiguienteCap.href = info.sig; else btnSiguienteCap.removeAttribute("href");
    btnSiguienteCap.style.display = info.mostrar ? "flex" : "none";
    btnReintentarCap.style.display = info.estado === "sin-comprobar" ? "flex" : "none";
    // ¿Terminada y vista hasta el último capítulo publicado? (los datos llegan de GET_CAPITULOS y esta función se vuelve a llamar)
    const infV = anime.status === "-" ? infoUltimo(anime.lastEpisodeUrl) : null;
    const cV = infV ? epsCache[infV.slug] : null;
    chipVisto.style.display = cV && cV.emision === "terminada" && Number.isFinite(cV.max) && infV.n > 0 && infV.n >= cV.max ? "" : "none";
  }
  actualizarBotonUltimoCap();
  portada.append(inputScore, btnUltimoCap, btnSiguienteCap, btnReintentarCap);
  // Modo normal: tocar la portada abre la ficha de la serie (como el título).
  // Los controles sobre la portada (nota, ▶ último, ⏭ siguiente) no navegan;
  // en modo agrupar manda la capa de selección y en modo edición, la de edición.
  if (!modoEdicion && !modoAgrupar) {
    portada.classList.add("portada-enlace");
  }
  portada.addEventListener("click", (e) => {
    if (modoEdicion || modoAgrupar) return;
    if (e.target.closest("button, select, input, a, label, textarea")) return;
    const destino = urlSegura(anime.url);
    if (!destino) { toast("Esta serie no tiene un enlace válido"); return; }
    window.open(destino, "_blank", "noopener");
  });

  // Info
  const info = el("div", { className: "info" });
  const enlaceSeguro = urlSegura(anime.url);
  const link = el("a", { className: "titulo", href: enlaceSeguro || "#", textContent: anime.title || "(sin título)" });
  if (enlaceSeguro) { link.target = "_blank"; link.rel = "noopener noreferrer"; }

  const selectEstado = crearSelect(ESTADOS, anime.status, false);
  selectEstado.className = "estado";
  selectEstado.title = selectEstado.ariaLabel = "Estado";
  selectEstado.addEventListener("change", async () => {
    const previo = anime.status;
    anime.status = selectEstado.value;
    card.dataset.estado = selectEstado.value;
    actualizarBotonUltimoCap();
    if (await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "status", valor: selectEstado.value }, selectEstado)) render();
    else { anime.status = previo; selectEstado.value = previo; card.dataset.estado = previo; actualizarBotonUltimoCap(); }
  });

  const gsAnime = parseGeneros(anime.genre);
  const selectGenero = el("button", { className: "genero", type: "button", textContent: gsAnime.join(" · ") || "Sin género" });
  selectGenero.ariaLabel = "Géneros";
  selectGenero.addEventListener("click", () => abrirDialogoGeneros(anime));

  info.append(link, selectEstado, selectGenero, chipVisto);

  // Modo edición: sin campos inline en la card. Un distintivo ✏️ y una capa
  // transparente sobre toda la card abren dlgEditar con los datos de la serie
  // (así la nota, el estado y el género inline no se tocan sin querer).
  // En modo agrupar manda la capa de selección, no esta.
  let capaEdicion = null;
  if (modoEdicion && !modoAgrupar) {
    card.classList.add("editable");
    portada.append(el("span", { className: "badge-edicion", textContent: "✏️", ariaHidden: "true" }));
    capaEdicion = el("button", { className: "capa-edicion", type: "button" });
    capaEdicion.setAttribute("aria-label", `Editar ${anime.title || "serie"}`);
    capaEdicion.addEventListener("click", () => abrirDialogoEditar(anime));
  }

  if (modoAgrupar && !esGrupo(anime)) {
    // Toda la tarjeta es el área de selección: una capa transparente la cubre y recoge el toque
    // (así la nota, el estado y los enlaces no se tocan sin querer). La marca ✓ va en la esquina
    // inferior de la portada, lejos de la nota (arriba a la izquierda).
    card.classList.add("agrupable");
    const marca = el("span", { className: "grupo-marca", textContent: "✓", ariaHidden: "true" });
    portada.append(marca);
    const capa = el("button", { className: "grupo-capa", type: "button" });
    capa.setAttribute("role", "checkbox");
    capa.setAttribute("aria-label", `Seleccionar ${anime.title} para agrupar`);
    const pintar = () => {
      const sel = seleccionAgrupar.has(anime.row);
      card.classList.toggle("agrupada", sel);
      capa.setAttribute("aria-checked", String(sel));
    };
    capa.addEventListener("click", () => {
      if (seleccionAgrupar.has(anime.row)) seleccionAgrupar.delete(anime.row); else seleccionAgrupar.add(anime.row);
      pintar();
      pintarBarraAgrupar();
    });
    pintar();
    card.append(capa);
  }
  card.append(portada, info);
  if (capaEdicion) card.append(capaEdicion);
  return card;
}

// --- Diálogo de edición de una serie (modo edición) -------------------------
// Mismos mensajes y semántica que el antiguo bloque inline de la card:
// UPDATE_ANIME (cover/score/status/lastEpisodeUrl), UPDATE_TITLE_URL
// (título+enlace juntos), moverSerie y DELETE_SERIE. Autosave al
// cambiar cada campo; al cerrar se vuelcan los textos pendientes.

let animeEditando = null;
let edOmitirVolcado = false; // cierre tras mover/eliminar: no guardar textos de una serie que ya no está

function textoGenerosEditar(anime) {
  const gs = parseGeneros(anime.genre);
  const btn = $("edGenerosBtn");
  btn.textContent = gs.join(" · ") || "Sin género";
  btn.title = gs.join(", ") || "Añadir géneros";
}

function pintarPortadaEditar(anime) {
  const img = $("edPortadaImg");
  const segura = anime.cover ? urlSegura(String(anime.cover).replace(/^http:\/\//i, "https://")) : "";
  if (!segura) { img.hidden = true; img.removeAttribute("src"); return; }
  img.hidden = false;
  img.src = segura;
  cargarPortada(segura).then((src) => { if (src && animeEditando === anime) img.src = src; });
}

async function guardarPortadaEditar(anime, valor, elemento) {
  if (valor === String(anime.cover || "")) return;
  const previo = anime.cover;
  anime.cover = valor;
  const ok = elemento
    ? await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "cover", valor }, elemento)
    : await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "cover", valor });
  if (!ok) {
    anime.cover = previo;
    if (animeEditando === anime) $("edPortadaUrl").value = previo || "";
  }
  if (animeEditando === anime) pintarPortadaEditar(anime);
}

async function guardarTituloEnlaceEditar(anime, titulo, enlace, ...elementos) {
  if (titulo === String(anime.title || "") && enlace === String(anime.url || "")) return;
  const previo = { title: anime.title, url: anime.url };
  anime.title = titulo;
  anime.url = enlace;
  const ok = await guardar({ type: "UPDATE_TITLE_URL", row: anime.row, title: titulo, url: enlace, esperado: previo }, ...elementos);
  if (!ok) {
    anime.title = previo.title;
    anime.url = previo.url;
    if (animeEditando === anime) { $("edTitulo").value = previo.title || ""; $("edEnlace").value = previo.url || ""; }
  }
  if (animeEditando === anime) $("edEncabezado").textContent = `Editar «${anime.title || "(sin título)"}»`;
}

async function guardarUltimoEditar(anime, valor, elemento) {
  if (valor === String(anime.lastEpisodeUrl || "")) return;
  const previo = anime.lastEpisodeUrl;
  anime.lastEpisodeUrl = valor;
  const ok = elemento
    ? await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "lastEpisodeUrl", valor }, elemento)
    : await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "lastEpisodeUrl", valor });
  if (!ok) {
    anime.lastEpisodeUrl = previo;
    if (animeEditando === anime) $("edUltimo").value = previo || "";
  }
}

// Vuelca los campos de texto que difieran de lo guardado (sin duplicar lo que
// ya guardó su evento change: la comparación con la serie lo evita).
async function volcarTextosEditar(anime, valores) {
  await guardarTituloEnlaceEditar(anime, valores.titulo, valores.enlace);
  await guardarPortadaEditar(anime, valores.portada);
  await guardarUltimoEditar(anime, valores.ultimo);
}

function valoresTextosEditar() {
  return {
    titulo: $("edTitulo").value.trim(),
    enlace: $("edEnlace").value.trim(),
    portada: $("edPortadaUrl").value.trim(),
    ultimo: $("edUltimo").value.trim(),
  };
}

function abrirDialogoEditar(anime) {
  animeEditando = anime;
  edOmitirVolcado = false;
  $("edEncabezado").textContent = `Editar «${anime.title || "(sin título)"}»`;
  $("edTitulo").value = anime.title || "";
  $("edEnlace").value = anime.url || "";
  $("edPortadaUrl").value = anime.cover || "";
  $("edUltimo").value = anime.lastEpisodeUrl || "";
  const nota = $("edNota");
  nota.value = textoNotaVisible(anime);
  aplicarColorNota(nota);
  const estado = $("edEstado");
  estado.innerHTML = "";
  ESTADOS.forEach((e) => estado.append(el("option", { value: e.value, textContent: e.label, selected: e.value === anime.status })));
  textoGenerosEditar(anime);
  // Mover a otra lista (copia con todos sus datos al destino y la quita de esta)
  const destinos = listasCache.filter((l) => !l.activa);
  const mover = $("edMover");
  mover.innerHTML = "";
  mover.append(el("option", { value: "", textContent: "Mover a…" }));
  destinos.forEach((l) => mover.append(el("option", { value: l.id, textContent: l.name })));
  mover.value = "";
  mover.hidden = !destinos.length;
  $("edMoverCampo").hidden = !destinos.length;
  $("edElegirCampo").hidden = !destinos.length;
  $("edElegirVarias").checked = seleccionMover.has(anime.row);
  // Eliminar vale en local, nube y Sheets (en la hoja se limpian solo las
  // columnas de la app tras verificar la fila; ver pwa-api.js). Un grupo se
  // deshace desde su diálogo, no se elimina como serie.
  $("edEliminar").hidden = esGrupo(anime);
  pintarPortadaEditar(anime);
  if (!dlgEditarEl.open) dlgEditarEl.showModal();
  $("edCerrar").focus({ preventScroll: true }); // sin abrir el teclado al entrar
}

$("edPortadaImg").addEventListener("error", (e) => { e.currentTarget.hidden = true; });
$("edCerrar").addEventListener("click", () => dlgEditarEl.close());
dlgEditarEl.addEventListener("close", async () => {
  const anime = animeEditando;
  const valores = valoresTextosEditar(); // foto de los campos antes de que se reutilice el diálogo
  const omitir = edOmitirVolcado;
  animeEditando = null;
  edOmitirVolcado = false;
  if (anime && !omitir) await volcarTextosEditar(anime, valores);
  render();
});
$("edTitulo").addEventListener("change", () => {
  if (animeEditando) guardarTituloEnlaceEditar(animeEditando, $("edTitulo").value.trim(), $("edEnlace").value.trim(), $("edTitulo"), $("edEnlace"));
});
$("edEnlace").addEventListener("change", () => {
  if (animeEditando) guardarTituloEnlaceEditar(animeEditando, $("edTitulo").value.trim(), $("edEnlace").value.trim(), $("edTitulo"), $("edEnlace"));
});
$("edPortadaUrl").addEventListener("change", (e) => {
  if (animeEditando) guardarPortadaEditar(animeEditando, e.currentTarget.value.trim(), e.currentTarget);
});
$("edUltimo").addEventListener("change", (e) => {
  if (animeEditando) guardarUltimoEditar(animeEditando, e.currentTarget.value.trim(), e.currentTarget);
});
$("edNota").addEventListener("input", (e) => aplicarColorNota(e.currentTarget));
$("edNota").addEventListener("change", (e) => {
  const anime = animeEditando;
  if (!anime) return;
  let valor = String(e.currentTarget.value || "").replace(",", ".").trim();
  if (valor !== "") {
    const n = parseFloat(valor);
    if (!Number.isFinite(n)) return;
    valor = n > 0 ? String(Math.min(10, n)) : ""; // un 0 es «sin valorar»
    e.currentTarget.value = valor;
  }
  const previo = anime.score;
  anime.score = valor;
  aplicarColorNota(e.currentTarget);
  guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "score", valor }, e.currentTarget)
    .then((ok) => { if (!ok) { anime.score = previo; e.currentTarget.value = textoNotaVisible(anime); aplicarColorNota(e.currentTarget); } });
});
$("edEstado").addEventListener("change", async (e) => {
  const anime = animeEditando;
  if (!anime) return;
  const previo = anime.status;
  anime.status = e.currentTarget.value;
  if (await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "status", valor: e.currentTarget.value }, e.currentTarget)) render();
  else { anime.status = previo; e.currentTarget.value = previo; }
});
$("edGenerosBtn").addEventListener("click", () => {
  const anime = animeEditando;
  if (!anime) return;
  dlgGenerosEl.addEventListener("close", () => { if (animeEditando === anime) textoGenerosEditar(anime); }, { once: true });
  abrirDialogoGeneros(anime);
});
$("edMover").addEventListener("change", async (e) => {
  const anime = animeEditando;
  const dest = listasCache.filter((l) => !l.activa).find((l) => l.id === e.currentTarget.value);
  e.currentTarget.value = "";
  if (!anime || !dest) return;
  await volcarTextosEditar(anime, valoresTextosEditar()); // que la copia lleve los textos pendientes
  if (await moverSerie(anime, dest, e.currentTarget)) {
    edOmitirVolcado = true;
    dlgEditarEl.close();
  }
});
$("edElegirVarias").addEventListener("change", (e) => {
  const anime = animeEditando;
  if (!anime) return;
  if (e.currentTarget.checked) seleccionMover.set(anime.row, anime); else seleccionMover.delete(anime.row);
  pintarBarraMover();
});
$("edEliminar").addEventListener("click", async () => {
  const anime = animeEditando;
  if (!anime) return;
  if (!confirm(textoConfirmarEliminar(anime))) return;
  const serieSnapshot = { ...fotoSerie(anime), listaId: listaCargadaId };
  const r = await enviarMensaje({ type: "DELETE_SERIE", row: anime.row, title: anime.title, url: anime.url, listaId: listaCargadaId || undefined });
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
  todosLosAnimes = todosLosAnimes.filter((a) => a.row !== anime.row);
  seleccionMover.delete(anime.row);
  registrarDeshacer(`Serie eliminada: «${anime.title}»`, () => deshacerEliminar(serieSnapshot));
  guardarListaCache();
  pintarBarraMover();
  edOmitirVolcado = true;
  dlgEditarEl.close(); // su cierre repinta la lista
});

// --- Diálogo de géneros: asignar varios a un anime y añadir / renombrar / quitar --

// Aplica fn a los géneros de cada anime y guarda todos los cambios de una vez
async function cambiarGeneroEnHoja(fn) {
  const cambios = [];
  todosLosAnimes.forEach((a) => {
    const ant = parseGeneros(a.genre), nue = fn(ant);
    if (nue.join("|") !== ant.join("|")) cambios.push({ a, valor: nue.join(", ") });
  });
  if (cambios.length) {
    const res = await enviarMensaje({
      type: "UPDATE_GENRES_BULK", listaId: listaCargadaId || undefined,
      cambios: cambios.map((c) => ({ row: c.a.row, valor: c.valor })),
      esperados: cambios.map((c) => ({ title: c.a.title, url: c.a.url })),
    });
    if (!res?.ok) { toast("No se pudo guardar el cambio"); return false; }
    cambios.forEach((c) => { c.a.genre = c.valor; });
  }
  return true;
}

function abrirDialogoGeneros(anime) {
  const sel = new Set(anime ? parseGeneros(anime.genre) : []);

  async function renombrar(g) {
    const n = limpiarGenero(prompt(`Nuevo nombre para «${g}» (se cambia en todos los animes):`, g));
    if (!n || n === g) return;
    if (!(await cambiarGeneroEnHoja((a) => unico(a.map((x) => (x === g ? n : x)))))) return;
    catalogo = unico(catalogo.map((x) => (x === g ? n : x))); guardarCatalogo();
    if (filtroGeneros.delete(g)) filtroGeneros.add(n);
    if (sel.delete(g)) sel.add(n);
    guardarFiltros(); pintar(); render();
  }

  async function quitar(g) {
    const usos = todosLosAnimes.filter((a) => parseGeneros(a.genre).includes(g)).length;
    if (!confirm(`¿Quitar «${g}»?` + (usos ? ` Se eliminará de ${usos} anime(s).` : ""))) return;
    if (!(await cambiarGeneroEnHoja((a) => a.filter((x) => x !== g)))) return;
    catalogo = catalogo.filter((x) => x !== g); guardarCatalogo();
    filtroGeneros.delete(g); sel.delete(g);
    guardarFiltros(); pintar(); render();
  }

  function pintar() {
    dlgGenerosEl.innerHTML = "";
    const lista = el("div", { className: "gen-lista" });
    catalogo.forEach((g) => {
      const fila = el("div", { className: "gen-fila" });
      if (anime) {
        const cb = el("input", { type: "checkbox", checked: sel.has(g) });
        cb.addEventListener("change", () => { if (cb.checked) sel.add(g); else sel.delete(g); });
        fila.append(el("label", { className: "gen-nombre" }, cb, g));
      } else fila.append(el("span", { className: "gen-nombre", textContent: g }));
      fila.append(
        el("button", { className: "btn-mini", type: "button", textContent: "✎", title: "Renombrar", onclick: () => renombrar(g) }),
        el("button", { className: "btn-mini peligro", type: "button", textContent: "✕", title: "Quitar", onclick: () => quitar(g) })
      );
      lista.append(fila);
    });

    const nuevo = el("input", { type: "text", placeholder: "Nuevo género", ariaLabel: "Nuevo género" });
    const anadir = () => {
      const n = limpiarGenero(nuevo.value);
      if (!n) return;
      if (!catalogo.includes(n)) catalogo.push(n);
      if (anime) sel.add(n);
      guardarCatalogo(); pintar(); render();
    };
    nuevo.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); anadir(); } });

    const pie = el("div", { className: "gen-pie" });
    if (anime) {
      pie.append(
        el("button", { className: "btn", type: "button", textContent: "Cancelar", onclick: () => dlgGenerosEl.close() }),
        el("button", { className: "btn", type: "button", textContent: "Guardar", onclick: async () => {
          const valor = catalogo.filter((g) => sel.has(g)).join(", ");
          if (valor !== anime.genre) {
            if (!(await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "genre", valor }))) return;
            anime.genre = valor;
          }
          dlgGenerosEl.close(); render();
        } })
      );
    } else pie.append(el("button", { className: "btn", type: "button", textContent: "Cerrar", onclick: () => dlgGenerosEl.close() }));

    dlgGenerosEl.append(
      el("h2", { textContent: anime ? `Géneros: ${anime.title || "(sin título)"}` : "Gestionar géneros" }),
      lista,
      el("div", { className: "gen-add" }, nuevo, el("button", { className: "btn", type: "button", textContent: "Añadir", onclick: anadir })),
      pie
    );
  }
  pintar();
  if (!dlgGenerosEl.open) dlgGenerosEl.showModal();
}

// --- Minijuego de posicionamiento ----------------------------------------------
const dlgPosicionarEl = $("dlgPosicionar");
let posicionState = null;

function notaNumero(a) {
  const n = parseFloat(String(a?.score ?? "").replace(",", "."));
  return Number.isFinite(n) ? (n <= 0 ? null : Math.min(10, Math.max(0, n))) : null;
}
function notaRedondeada(n) { return Math.round(Math.min(10, Math.max(0.1, n)) * 10) / 10; }
function mediana(nums) {
  const a = nums.slice().sort((x,y) => x-y);
  if (!a.length) return 5;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m-1] + a[m]) / 2;
}
function posicionTitulo(a) { return a?.title || "(sin título)"; }

let posObservadores = [];
function limpiarObservadoresPos() { posObservadores.forEach((o) => o.disconnect()); posObservadores = []; }
function nuevoObservadorPos(raiz) { const o = observadorPortadas(raiz); posObservadores.push(o); return o; }
function pantallaNueva() {
  limpiarObservadoresPos();
  dlgPosicionarEl.onkeydown = null;
  dlgPosicionarEl.innerHTML = "";
}
dlgPosicionarEl.addEventListener("close", () => { dlgPosicionarEl.onkeydown = null; limpiarObservadoresPos(); });

function elementosPosicionables() {
  if (ajustes.tratarGruposComoUno) return elementosPrincipales();
  return todosLosAnimes.filter(a => a && !a.isGroup && a.row != null && a.title);
}

function abrirPosicionador() {
  // Respeta «Tratar grupos como un solo elemento» desde la apertura: antes se
  // cargaban el grupo Y sus miembros a la vez, contando la colección varias veces.
  const validas = elementosPosicionables().filter(a => a && a.row != null && a.title);
  if (validas.length < 2) { toast("Necesitas al menos 2 series para posicionar"); return; }
  posicionState = { validas };
  renderPosicionInicio();
  if (!dlgPosicionarEl.open) { dlgPosicionarEl.showModal(); dlgPosicionarEl.focus({ preventScroll: true }); }
}

let posicionFiltros = { q: "", genero: "", estado: "", orden: "" };

function renderPosicionInicio() {
  const validas = posicionState.validas;
  pantallaNueva();
  const sinNota = validas.filter(a => notaNumero(a) == null);
  const generos = unico(validas.flatMap(a => parseGeneros(a.genre))).sort((a,b) => a.localeCompare(b, "es"));
  const buscador = el("input", { className: "pos-busqueda", type: "search", placeholder: "Buscar por nombre…", ariaLabel: "Buscar serie" });
  buscador.value = posicionFiltros.q;
  const estado = el("select", { className: "pos-filtro", ariaLabel: "Filtrar por estado" });
  estado.append(el("option", { value: "", textContent: "Todos los estados" }));
  ESTADOS.forEach(e => estado.append(el("option", { value: e.value, textContent: e.label })));
  estado.value = posicionFiltros.estado;
  const genero = el("select", { className: "pos-filtro", ariaLabel: "Filtrar por género" });
  genero.append(el("option", { value: "", textContent: "Todos los géneros" }));
  generos.forEach(g => genero.append(el("option", { value: g, textContent: g })));
  genero.value = posicionFiltros.genero;
  const orden = el("select", { className: "pos-filtro", ariaLabel: "Ordenar series" });
  [["", "Orden recomendado"],["title-asc", "Nombre: A → Z"],["title-desc", "Nombre: Z → A"],["score-desc", "Nota: mayor a menor"],["score-asc", "Nota: menor a mayor"],["unrated", "Sin valorar primero"]].forEach(([value,label]) => orden.append(el("option", { value, textContent: label })));
  orden.value = posicionFiltros.orden;
  const tratarGrupos = el("label", { className: "marcar-mover" },
    el("input", { type: "checkbox", checked: !!ajustes.tratarGruposComoUno }),
    "Tratar grupos como un solo elemento"
  );
  tratarGrupos.firstChild.addEventListener("change", () => {
    ajustes.tratarGruposComoUno = tratarGrupos.firstChild.checked;
    localStorage.setItem("ajustes", JSON.stringify(ajustes));
    posicionState.validas = elementosPosicionables();
    renderPosicionInicio();
  });
  const lista = el("div", { className: "pos-selector-grid" });
  const mensaje = el("div", { className: "pos-lista-vacia", hidden: true });
  const cuenta = el("span", {});
  let obsLista = null;
  function obtenerLista() {
    const q = normalizar(posicionFiltros.q);
    let arr = validas.filter(a => (!q || normalizar(a.title).includes(q))
      && (!posicionFiltros.estado || elementoEnEstado(a, posicionFiltros.estado))
      && (!posicionFiltros.genero || parseGeneros(a.genre).includes(posicionFiltros.genero)));
    const nota = a => notaNumero(a);
    arr.sort((a,b) => {
      if (posicionFiltros.orden === "title-asc") return posicionTitulo(a).localeCompare(posicionTitulo(b), "es");
      if (posicionFiltros.orden === "title-desc") return posicionTitulo(b).localeCompare(posicionTitulo(a), "es");
      if (posicionFiltros.orden === "score-desc") return (nota(b) ?? -1) - (nota(a) ?? -1);
      if (posicionFiltros.orden === "score-asc") return (nota(a) ?? 11) - (nota(b) ?? 11);
      if (posicionFiltros.orden === "unrated") return (nota(a) == null ? 0 : 1) - (nota(b) == null ? 0 : 1) || posicionTitulo(a).localeCompare(posicionTitulo(b), "es");
      return (nota(a) == null ? 0 : 1) - (nota(b) == null ? 0 : 1) || (nota(b) ?? 0) - (nota(a) ?? 0) || posicionTitulo(a).localeCompare(posicionTitulo(b), "es");
    });
    return arr;
  }
  function pintarLista() {
    if (obsLista) obsLista.disconnect();
    obsLista = nuevoObservadorPos(lista); // las portadas se cargan solo al acercarse a la zona visible
    lista.innerHTML = "";
    const arr = obtenerLista();
    cuenta.textContent = `${arr.length} serie${arr.length === 1 ? "" : "s"}`;
    mensaje.hidden = arr.length > 0;
    lista.scrollTop = 0;
    if (!arr.length) { mensaje.textContent = "No hay series que coincidan con estos filtros."; return; }
    arr.forEach(a => {
      const card = el("button", { className: "pos-selector-card", type: "button", title: `Posicionar ${posicionTitulo(a)}` });
      const portada = crearPortada(a, "pos-selector-portada", obsLista);
      const info = el("div", { className: "pos-selector-info" });
      info.append(el("strong", { textContent: posicionTitulo(a) }));
      const n = notaNumero(a); info.append(el("span", { className: "pos-selector-nota", textContent: n == null ? "Sin valorar" : `⭐ ${n.toFixed(1)}` }));
      const gs = parseGeneros(a.genre); if (gs.length) info.append(el("small", { textContent: gs.slice(0,2).join(" · ") }));
      card.append(portada, info); card.addEventListener("click", () => iniciarPosicionamiento(Number(a.row))); lista.append(card);
    });
  }
  let t = null;
  buscador.addEventListener("input", () => { posicionFiltros.q = buscador.value; clearTimeout(t); t = setTimeout(pintarLista, 120); });
  buscador.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const primera = obtenerLista()[0];
    if (primera) iniciarPosicionamiento(Number(primera.row));
  });
  estado.addEventListener("change", () => { posicionFiltros.estado = estado.value; pintarLista(); });
  genero.addEventListener("change", () => { posicionFiltros.genero = genero.value; pintarLista(); });
  orden.addEventListener("change", () => { posicionFiltros.orden = orden.value; pintarLista(); });
  pintarLista();
  const cerrar = el("button", { className: "btn-mini", type: "button", textContent: "Cerrar" });
  cerrar.addEventListener("click", () => dlgPosicionarEl.close());
  dlgPosicionarEl.append(
    el("div", { className: "pos-head" }, el("div", { className: "pos-mark", textContent: "⚖" }), el("div", {}, el("h2", { textContent: "Posicionar serie" }), el("p", { textContent: "Elige una serie y compárala con otras para calcular su nota." })), el("button", { className: "btn-mini", type: "button", textContent: "Separar notas iguales", title: "Ordenar series que tienen la misma nota", onclick: abrirSeparadorEmpates })),
    el("div", { className: "pos-selector-toolbar" }, buscador, estado, genero, orden),
    tratarGrupos,
    lista, mensaje,
    el("div", { className: "pos-help" }, el("strong", { textContent: `${sinNota.length} sin valorar` }), " · ", cuenta, " · Pulsa una tarjeta (o Enter en el buscador) para comenzar. También puedes recolocar una serie ya valorada."),
    el("div", { className: "pos-actions" }, cerrar)
  );
  setTimeout(() => { if (dlgPosicionarEl.open) buscador.focus({ preventScroll: true }); }, 30);
}

function iniciarPosicionamiento(row) {
  const candidate = posicionState.validas.find(a => Number(a.row) === Number(row));
  if (!candidate) return;

  const rated = posicionState.validas.filter(a => a !== candidate && notaNumero(a) != null);
  const original = notaNumero(candidate);
  const inicial = original ?? (rated.length ? mediana(rated.map(notaNumero)) : 5);
  const grupos = crearGrupos(rated);

  posicionState = {
    ...posicionState,
    candidate,
    grupos,
    lo: 0,
    hi: Math.max(-1, grupos.length - 1),
    igualGrupo: null,
    rival: null,
    rivalIdx: null,
    comparaciones: 0,
    saltados: [],
    historial: [],
    inicial
  };

  // Sin referencias no hay nada que comparar: la nota neutra es 5.0.
  if (!rated.length) {
    sFinalizarPosicionamientoSinComparar();
    return;
  }
  precalentarPortadas([candidate]);
  mostrarComparacion();
}

// Un grupo por cada nota distincta, ordenados de mejor a peor. Solo entran las
// series ya valoradas: las notas de los grupos son anclas y no se tocan nunca,
// así que basta con la nota de cada serie tal como está en la hoja.
function crearGrupos(items) {
  const mapa = new Map();
  items.forEach(a => {
    const n = notaNumero(a);
    if (n == null) return;
    const key = notaRedondeada(n).toFixed(1);
    if (!mapa.has(key)) mapa.set(key, { key, score: notaRedondeada(n), items: [] });
    mapa.get(key).items.push(a);
  });
  return Array.from(mapa.values()).sort((a,b) => b.score - a.score);
}

// Búsqueda binaria: se compara contra el grupo central del intervalo [lo, hi]
// (si está agotado por "saltar", el más cercano). Es una función pura para poder
// adivinar también las comparaciones siguientes y precargar sus portadas.
function elegirRivalPara(s, lo, hi, saltados = s.saltados) {
  if (lo > hi || !s.grupos.length) return null;
  const centro = Math.floor((lo + hi) / 2);
  for (let d = 0; d <= hi - lo; d++) {
    const idxs = d === 0 ? [centro] : [centro - d, centro + d];
    for (const idx of idxs) {
      if (idx < lo || idx > hi) continue;
      const items = s.grupos[idx].items;
      // Casi siempre no hay saltados: entonces no hace falta filtrar ni copiar el
      // grupo entero, que en una lista grande son cientos de elementos por sondeo.
      const libres = saltados.length ? items.filter(a => !saltados.includes(a.row)) : items;
      // Se prefiere una serie con portada: la comparación es mucho más fácil de juzgar.
      if (libres.length) return { idx, item: libres.find(a => a.cover) || libres[0] };
    }
  }
  return null;
}

// Nota estimada con lo que ya se sabe: el candidato está por debajo de grupos[lo-1]
// y por encima de grupos[hi+1]. El valor se calcula con la misma función que decide
// la nota final, para que lo que se muestra en vivo y lo que se guarda coincidan
// (también cuando no cabe ninguna décima entre las vecinas, caso en el que el
// punto medio redondeado no sería la nota real).
function estimacionActual(s) {
  if (s.igualGrupo != null) { const n = s.grupos[s.igualGrupo].score; return { sup: n, inf: n, nota: n }; }
  const sup = s.lo > 0 ? s.grupos[s.lo - 1].score : 10;
  const inf = s.hi + 1 < s.grupos.length ? s.grupos[s.hi + 1].score : 0.1;
  return { sup, inf, nota: calcularNotaPosicion(s) };
}

function precalentarSiguientes(s) {
  const r = s.rivalIdx;
  if (r == null || !s.rival) return;
  const sig = [
    elegirRivalPara(s, s.lo, r - 1),                               // si el candidato gusta más
    elegirRivalPara(s, r + 1, s.hi),                               // si gusta menos
    elegirRivalPara(s, s.lo, s.hi, [...s.saltados, s.rival.row])   // si se salta este rival
  ];
  precalentarPortadas(sig.filter(Boolean).map(x => x.item));
}

function calcularNotaPosicion(s) {
  // La posición se decide exclusivamente por las comparaciones. Las notas de
  // las referencias son anclas: nunca se mueven para "fabricar" huecos.
  if (s.igualGrupo != null) {
    return notaRedondeada(s.grupos[s.igualGrupo].score);
  }
  // Sin comparaciones no hay información: se mantiene la nota de partida.
  if (s.comparaciones === 0) return notaRedondeada(s.inicial);

  // Hueco libre en el que cae la serie: por encima de `inferior` y por debajo de
  // `superior`. Da igual que el intervalo esté resuelto (lo > hi) o que quedara
  // sin resolver por series saltadas: en ambos casos dentro del hueco no queda
  // ninguna referencia, y solo se sabe que la serie cae ahí.
  const superior = s.lo > 0 ? s.grupos[s.lo - 1].score : null;
  const inferior = s.hi + 1 < s.grupos.length ? s.grupos[s.hi + 1].score : null;
  const sup = superior ?? 10;
  const inf = inferior ?? 0.1;   // el 0 está reservado para "sin valorar"

  // Si cabe alguna décima se sitúa en el centro del hueco, que es la estimación
  // de menor error máximo. Esto incluye los extremos de la lista: con la serie
  // por encima o por debajo de todas las valoradas, el hueco va de la nota
  // vecina al extremo de la escala, en lugar de saltar a 10 o 0.1 y afirmar "la
  // mejor de todas" o "la peor de todas" a partir de una sola comparación.
  const media = notaRedondeada((sup + inf) / 2);
  if (media > inf && media < sup) return media;

  // No cabe ninguna décima entre las dos vecinas (son décimas contiguas), así
  // que hay que repetir la nota de una de ellas. Si ese lado no tiene ninguna
  // serie valorada con la que empatar, se repite el extremo de la escala, que no
  // genera ningún empate real.
  if (inferior == null) return notaRedondeada(inf);
  if (superior == null) return notaRedondeada(sup);

  // Con vecinas reales a ambos lados el empate es inevitable. Se repite la de
  // abajo: atar con la serie que el usuario acaba de decir que es peor
  // contradiría la respuesta que acaba de dar.
  return notaRedondeada(inf);
}

function posicionTerminada(s) {
  if (s.igualGrupo != null) return true;
  return s.lo > s.hi;
}

// Foto del estado de la búsqueda antes de cada respuesta, para poder deshacer.
function instantaneaPos(s) {
  return { lo: s.lo, hi: s.hi, igualGrupo: s.igualGrupo, saltados: s.saltados.slice(), comparaciones: s.comparaciones };
}

function deshacerPosicionamiento() {
  const s = posicionState;
  if (!s?.historial?.length) return;
  Object.assign(s, s.historial.pop(), { rival: null });
  mostrarComparacion();
}

function pantallaComparacion(o) {
  pantallaNueva();
  const tit = (d) => posicionTitulo(d.anime);
  const lado = (d, fn) => {
    const b = el("button", { className: "pos-serie", type: "button", title: `Prefiero «${tit(d)}»` },
      crearPortada(d.anime, "pos-portada"),
      el("strong", { textContent: tit(d) }),
      el("small", { textContent: d.sub || "" }));
    b.addEventListener("click", fn);
    return b;
  };
  const voto = (clase, icono, texto, fn) => {
    const b = el("button", { className: `pos-voto ${clase}`, type: "button", title: texto }, el("span", { textContent: icono }), el("strong", { textContent: texto }));
    b.addEventListener("click", fn);
    return b;
  };
  const deshacer = el("button", { className: "btn-mini", type: "button", textContent: "↶ Deshacer", title: "Volver a la comparación anterior (Z)", disabled: !o.onDeshacer });
  if (o.onDeshacer) deshacer.addEventListener("click", o.onDeshacer);
  const acciones = el("div", { className: "pos-foot-actions" }, deshacer);
  if (o.onSaltar) {
    const sk = el("button", { className: "btn-mini", type: "button", textContent: "Saltar →", title: "No he visto esta serie (S)" });
    sk.addEventListener("click", o.onSaltar);
    acciones.append(sk);
  }
  acciones.append(el("button", { className: "btn-mini", type: "button", textContent: "Cancelar", onclick: () => dlgPosicionarEl.close() }));

  dlgPosicionarEl.append(
    el("div", { className: "pos-topline" }, el("span", { textContent: o.etiqueta }), el("span", { textContent: o.progreso })),
    o.cabecera,
    el("div", { className: "pos-comparacion" }, lado(o.izq, o.onIzq), el("div", { className: "pos-vs", textContent: "VS" }), lado(o.der, o.onDer)),
    el("p", { className: "pos-question", textContent: "¿Cuál te gusta más?" }),
    el("div", { className: "pos-votos" },
      voto("pos-mas", "←", `Prefiero «${tit(o.izq)}»`, o.onIzq),
      voto("pos-igual", "=", o.textoIgual || "Me gustan igual", o.onIgual),
      voto("pos-menos", "→", `Prefiero «${tit(o.der)}»`, o.onDer)),
    el("div", { className: "pos-foot" }, el("span", { textContent: "Atajos: ← → elegir · = igual · Z deshacer" + (o.onSaltar ? " · S saltar" : "") }), acciones)
  );

  dlgPosicionarEl.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === "arrowleft") o.onIzq();
    else if (k === "arrowright") o.onDer();
    else if (k === "arrowdown" || k === "=" || k === "e") o.onIgual();
    else if ((k === "z" || k === "backspace") && o.onDeshacer) o.onDeshacer();
    else if (k === "s" && o.onSaltar) o.onSaltar();
    else return;
    e.preventDefault();
  };
  dlgPosicionarEl.focus({ preventScroll: true });
}

function saltarRivalPosicion() {
  const s = posicionState; if (!s?.rival) return;
  s.historial.push(instantaneaPos(s));
  if (!s.saltados.includes(s.rival.row)) s.saltados.push(s.rival.row);  // no repetir el mismo rival
  s.rival = null;
  mostrarComparacion();
}

function mostrarComparacion() {
  const s = posicionState;
  const r = s.igualGrupo != null ? null : elegirRivalPara(s, s.lo, s.hi);
  if (!r) return finalizarPosicionamiento();
  s.rival = r.item;
  s.rivalIdx = r.idx;
  precalentarSiguientes(s);

  const est = estimacionActual(s);
  const restantes = Math.max(1, Math.ceil(Math.log2(s.hi - s.lo + 2)));
  const total = s.comparaciones + restantes;
  const progreso = `${s.comparaciones} ${s.comparaciones === 1 ? "comparación" : "comparaciones"}`;
  const cabecera = el("div", { className: "pos-estimacion" },
    el("span", { textContent: "NOTA ESTIMADA" }),
    el("strong", { textContent: est.nota.toFixed(1) }),
    el("small", { textContent: `Entre ${est.inf.toFixed(1)} y ${est.sup.toFixed(1)} · unas ${restantes} ${restantes === 1 ? "comparación" : "comparaciones"} más` }),
    el("div", { className: "pos-barra" }, el("i", { style: `width:${Math.round((s.comparaciones / total) * 100)}%` }))
  );

  // Se recuerda la nota que tenía el candidato: sin ella no se puede responder
  // "igual que antes", que es la comparación más rápida cuando la nota ya era
  // correcta y solo se quiere confirmar.
  const previa = notaNumero(s.candidate);
  const notaRival = notaNumero(s.rival);
  const subIzq = `Estimación: ${est.nota.toFixed(1)}`
    + (previa != null && notaRedondeada(previa) !== est.nota ? ` · antes ${previa.toFixed(1)}` : "");

  pantallaComparacion({
    etiqueta: "POSICIONAR",
    progreso,
    cabecera,
    izq: { anime: s.candidate, sub: subIzq },
    der: { anime: s.rival, sub: `Nota: ${notaRival == null ? "-" : notaRival.toFixed(1)}` },
    onIzq: () => responderPosicionamiento("más"),
    onIgual: () => responderPosicionamiento("igual"),
    onDer: () => responderPosicionamiento("menos"),
    onSaltar: saltarRivalPosicion,
    onDeshacer: s.historial.length ? deshacerPosicionamiento : null
  });
}

async function responderPosicionamiento(tipo) {
  const s = posicionState; if (!s?.rival) return;
  const grupoIdx = s.rivalIdx;
  s.historial.push(instantaneaPos(s));
  s.comparaciones++;

  if (tipo === "igual") {
    s.igualGrupo = grupoIdx;
  } else if (tipo === "más") {
    // El candidato queda por encima del grupo comparado.
    s.hi = grupoIdx - 1;
  } else {
    // El candidato queda por debajo del grupo comparado.
    s.lo = grupoIdx + 1;
  }

  s.rival = null;
  if (posicionTerminada(s)) await finalizarPosicionamiento();
  else mostrarComparacion();
}

function sFinalizarPosicionamientoSinComparar() {
  // Sin referencias no hay nada que comparar: se conserva la nota actual de
  // la serie o, si no tenía, la neutra (5.0). Ambas ya están en s.inicial.
  if (!posicionState?.candidate) return;
  finalizarPosicionamiento();
}

async function finalizarPosicionamiento() {
  const s = posicionState;
  if (!s?.candidate) return;

  // Solo se modifica la nota de la serie posicionada. Las referencias son
  // anclas: no se reajustan para fabricar huecos en la escala.
  const anime = s.candidate;
  const antes = notaNumero(anime);
  const textoAntes = antes == null ? "Sin nota" : antes.toFixed(1);
  const nueva = calcularNotaPosicion(s);

  const otras = s.validas.filter(a => a !== anime && notaNumero(a) != null);
  const nVecina = (a) => notaRedondeada(notaNumero(a));
  const comparten = otras.filter(a => nVecina(a) === nueva).length;
  const porEncima = otras.filter(a => nVecina(a) > nueva);
  const porDebajo = otras.filter(a => nVecina(a) < nueva);
  // El puesto se cuenta sobre las notas ya redondeadas a una décima, que es lo que
  // se muestra y lo que usa crearGrupos(): comparar el valor sin redondear daría un
  // puesto distinto del que ve el usuario (p. ej. 8.04 contaría sobre 8.0).
  const puesto = porEncima.length + 1;
  // Vecina más próxima a cada lado, para comprobar de un vistazo que la nota
  // elegida encaja con las comparaciones hechas, sin tener que comparar otra vez.
  const arriba = porEncima.sort((a, b) => nVecina(a) - nVecina(b))[0] || null;
  const abajo = porDebajo.sort((a, b) => nVecina(b) - nVecina(a))[0] || null;
  const citar = (a) => `«${posicionTitulo(a)}» (${nVecina(a).toFixed(1)})`;
  const encaje = `Quedaría por encima de ${arriba ? citar(arriba) : "todas"}`
    + ` y por debajo de ${abajo ? citar(abajo) : "todas"}.`;
  const resumen = "Solo cambia la nota de esta serie; las demás no se modifican."
    + (comparten ? ` Comparte nota con ${comparten} ${comparten === 1 ? "serie" : "series"}; puedes usar «Separar notas iguales» para ordenarlas.` : "");

  const aplicar = (volverAElegir) => {
    const previo = anime.score;
    anime.score = nueva.toFixed(1);
    if (volverAElegir) abrirPosicionador(); else dlgPosicionarEl.close();
    render();
    guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "score", valor: anime.score })
      .then(ok => {
        if (ok) toast("Posicionamiento guardado");
        else { anime.score = previo; render(); toast("No se pudo guardar el posicionamiento: se ha deshecho el cambio"); }
      })
      .catch(() => { anime.score = previo; render(); toast("No se pudo guardar el posicionamiento: se ha deshecho el cambio"); });
  };

  const guardarBtn = el("button", { className: "btn pos-primary", type: "button", textContent: "Guardar y terminar" });
  guardarBtn.addEventListener("click", () => aplicar(false));
  const otraBtn = el("button", { className: "btn", type: "button", textContent: "Guardar y posicionar otra" });
  otraBtn.addEventListener("click", () => aplicar(true));
  const corregirBtn = s.historial.length
    ? el("button", { className: "btn-mini", type: "button", textContent: "↶ Corregir última respuesta", onclick: deshacerPosicionamiento })
    : null;

  pantallaNueva();
  dlgPosicionarEl.append(
    el("div", { className: "pos-resultado" },
      el("div", { className: "pos-check", textContent: "✓" }),
      el("h2", { textContent: "¡Serie posicionada!" }),
      el("div", { className: "pos-resultado-titulo", textContent: posicionTitulo(s.candidate) }),
      el("div", { className: "pos-nota-final", textContent: `${textoAntes} → ${nueva.toFixed(1)}` }),
      el("p", { textContent: `${s.comparaciones} ${s.comparaciones === 1 ? "comparación" : "comparaciones"} · puesto ${puesto} de ${otras.length + 1} series valoradas.` }),
      el("p", { textContent: encaje })
    ),
    el("div", { className: "pos-cambios-panel" },
      el("h3", { textContent: "Nota de esta serie" }),
      el("p", { className: "pos-cambios-resumen", textContent: resumen })
    ),
    el("div", { className: "pos-actions" },
      corregirBtn,
      el("button", { className: "btn-mini", type: "button", textContent: "Cancelar", onclick: () => dlgPosicionarEl.close() }),
      otraBtn,
      guardarBtn
    )
  );
  dlgPosicionarEl.focus({ preventScroll: true });
}

// --- Separador de empates ------------------------------------------------------
// Ordena únicamente las series que comparten una misma décima. La nota sigue
// siendo una nota decimal real: al terminar, las series se reparten entre las
// décimas libres que hay entre las notas vecinas, sin cruzar a otras series.
let empateState = null;

// Series que participan en "Separar notas iguales": se excluyen las marcadas como
// "Sin ver" y las que todavía no tienen fila ni título. El resto de estados (Visto,
// Viendo, Por ver, Dropeado, etc.) sí participa.
// Esta lista NO debe derivarse de posicionState.validas: esa se construye para el
// posicionador y no filtra por estado, así que arrastraría series "Sin ver".
function seriesParaSeparar() {
  // Mismo criterio que el posicionador: con «grupos como uno» participa la
  // colección (con su nota propia) y no cada miembro; sin él, los miembros.
  const base = ajustes.tratarGruposComoUno ? elementosPrincipales() : todosLosAnimes.filter(a => a && !a.isGroup);
  return base.filter(a => a && a.status !== "✖" && a.row != null && a.title);
}

function abrirSeparadorEmpates() {
  const validas = seriesParaSeparar();
  const mapa = new Map();
  validas.forEach(a => {
    const n = notaNumero(a);
    if (n == null) return;
    const key = notaRedondeada(n).toFixed(1);
    if (!mapa.has(key)) mapa.set(key, { score: notaRedondeada(n), items: [] });
    mapa.get(key).items.push(a);
  });
  const grupos = Array.from(mapa.values()).filter(g => g.items.length >= 2).sort((a,b) => b.score - a.score);
  if (!grupos.length) {
    toast("No hay notas repetidas que separar");
    return;
  }
  mostrarSelectorEmpate(grupos);
}

function mostrarSelectorEmpate(grupos) {
  pantallaNueva();
  const lista = el("div", { className: "pos-selector-grid" });
  const obs = nuevoObservadorPos(lista);
  grupos.forEach(g => {
    const card = el("button", { className: "pos-selector-card", type: "button", title: `Separar las ${g.items.length} series con ${g.score.toFixed(1)}` });
    const portada = crearPortada(g.items.find(a => a.cover) || g.items[0], "pos-selector-portada", obs);
    const info = el("div", { className: "pos-selector-info" });
    info.append(el("strong", { textContent: `Nota ${g.score.toFixed(1)}` }), el("span", { className: "pos-selector-nota", textContent: `${g.items.length} series` }), el("small", { textContent: "Pulsa para ordenar este empate" }));
    card.append(portada, info);
    card.addEventListener("click", () => iniciarSeparacionEmpate(g.score));
    lista.append(card);
  });
  const cerrar = el("button", { className: "btn-mini", type: "button", textContent: "Cerrar", onclick: () => dlgPosicionarEl.close() });
  const volver = el("button", { className: "btn-mini", type: "button", textContent: "← Posicionar serie", onclick: abrirPosicionador });
  dlgPosicionarEl.append(
    el("div", { className: "pos-head" }, el("div", { className: "pos-mark", textContent: "↕" }), el("div", {}, el("h2", { textContent: "Separar notas iguales" }), el("p", { textContent: "Compara las series que tienen la misma décima y conviértelas en un orden real con notas decimales." }))),
    el("p", { className: "pos-help", textContent: "Ordenas el grupo con el menor número de comparaciones posible. Después se reparten las décimas libres que hay entre las notas vecinas, sin cruzar otras series; si no caben todas, algunas seguirán empatadas." }),
    lista,
    el("div", { className: "pos-actions" }, volver, cerrar)
  );
  if (!dlgPosicionarEl.open) dlgPosicionarEl.showModal();
}

function iniciarSeparacionEmpate(score) {
  const validas = seriesParaSeparar();
  const grupo = validas.filter(a => { const n = notaNumero(a); return n != null && notaRedondeada(n) === score; });
  if (grupo.length < 2) return;
  empateState = {
    score,
    items: grupo,
    sorted: [],
    comparaciones: 0,
    historial: [],
    // Unión de series que el usuario ha marcado como "iguales" (union-find).
    padre: new Map(grupo.map(a => [a.row, a.row]))
  };
  // Merge sort interactivo: óptimo en número de comparaciones en el peor caso.
  prepararMergeEmpate();
}

function empateRaiz(s, row) {
  let pasos = 0;
  while (s.padre.get(row) !== row && pasos++ < 10000) {
    s.padre.set(row, s.padre.get(s.padre.get(row)));
    row = s.padre.get(row);
  }
  return row;
}
function empateUnir(s, rowA, rowB) {
  const ra = empateRaiz(s, rowA), rb = empateRaiz(s, rowB);
  if (ra !== rb) s.padre.set(rb, ra);
}

function prepararMergeEmpate() {
  const s = empateState;
  s.runs = s.items.map(a => [a]);
  s.nextRuns = [];
  s.runIndex = 0;
  s.left = null;
  s.right = null;
  s.phase = "merge";
  siguienteMergeEmpate();
}

function siguienteMergeEmpate() {
  const s = empateState;
  if (!s) return;
  if (s.runs.length <= 1) return finalizarSeparacionEmpate();
  if (!s.currentLeft) {
    if (s.runIndex >= s.runs.length) {
      s.runs = s.nextRuns;
      s.nextRuns = [];
      s.runIndex = 0;
      if (s.runs.length <= 1) return finalizarSeparacionEmpate();
    }
    s.currentLeft = s.runs[s.runIndex];
    s.currentRight = s.runs[s.runIndex + 1] || [];
    s.merged = [];
    s.leftIndex = 0;
    s.rightIndex = 0;
    s.runIndex += 2;
  }
  if (s.leftIndex >= s.currentLeft.length) {
    s.merged.push(...s.currentRight.slice(s.rightIndex));
    s.nextRuns.push(s.merged);
    s.currentLeft = null;
    s.currentRight = null;
    return siguienteMergeEmpate();
  }
  if (s.rightIndex >= s.currentRight.length) {
    s.merged.push(...s.currentLeft.slice(s.leftIndex));
    s.nextRuns.push(s.merged);
    s.currentLeft = null;
    s.currentRight = null;
    return siguienteMergeEmpate();
  }
  const a = s.currentLeft[s.leftIndex];
  const b = s.currentRight[s.rightIndex];
  mostrarComparacionEmpate(a, b);
}

// Foto del estado del merge antes de cada respuesta, para poder deshacer.
function instantaneaEmpate(s) {
  const c = (x) => (x ? x.slice() : x);
  return {
    runs: s.runs.map(c), nextRuns: s.nextRuns.map(c), runIndex: s.runIndex,
    currentLeft: c(s.currentLeft),
    currentRight: c(s.currentRight),
    merged: c(s.merged),
    leftIndex: s.leftIndex, rightIndex: s.rightIndex,
    comparaciones: s.comparaciones, padre: new Map(s.padre)
  };
}

function deshacerEmpate() {
  const s = empateState;
  if (!s?.historial?.length) return;
  Object.assign(s, s.historial.pop());
  // siguienteMergeEmpate() en vez de mostrarComparacionEmpate() directamente: la
  // primera vuelve a interpretar el estado restaurado y cierra el reparto si ya no
  // quedan comparaciones; la segunda da por hecho que currentLeft/Right existen.
  siguienteMergeEmpate();
}

function mostrarComparacionEmpate(a, b) {
  const s = empateState;
  precalentarPortadas([s.currentLeft[s.leftIndex + 1], s.currentRight[s.rightIndex + 1]].filter(Boolean));
  const cabecera = el("div", { className: "pos-estimacion" },
    el("span", { textContent: `TODAS TENÍAN ${s.score.toFixed(1)}` }),
    el("strong", { textContent: String(s.items.length) }),
    el("small", { textContent: "La nota se mantendrá decimal; se redistribuirán décimas al terminar." })
  );
  pantallaComparacion({
    etiqueta: "SEPARAR EMPATE",
    progreso: `${s.comparaciones} ${s.comparaciones === 1 ? "comparación" : "comparaciones"}`,
    cabecera,
    izq: { anime: a, sub: "Empate actual" },
    der: { anime: b, sub: "Empate actual" },
    textoIgual: "Me gustan igual",
    onIzq: () => responderEmpate("a"),
    onIgual: () => responderEmpate("igual"),
    onDer: () => responderEmpate("b"),
    onDeshacer: s.historial.length ? deshacerEmpate : null
  });
}

function responderEmpate(tipo) {
  const s = empateState;
  if (!s || !s.currentLeft || !s.currentRight) return;
  const a = s.currentLeft[s.leftIndex];
  const b = s.currentRight[s.rightIndex];
  if (!a || !b) return;
  s.historial.push(instantaneaEmpate(s));
  s.comparaciones++;
  if (tipo === "a") {
    s.merged.push(a); s.leftIndex++;
  } else if (tipo === "b") {
    s.merged.push(b); s.rightIndex++;
  } else {
    // Iguales: se recuerda el vínculo para que acaben con la misma nota.
    empateUnir(s, a.row, b.row);
    s.merged.push(a); s.leftIndex++;
    s.merged.push(b); s.rightIndex++;
  }
  siguienteMergeEmpate();
}

// Agrupa la lista ya ordenada en "escalones": las series marcadas como iguales
// y contiguas comparten escalón y, por tanto, nota final.
function agruparEscalonesEmpate(s) {
  const escalones = [];
  s.sorted.forEach((a, i) => {
    if (i > 0 && empateRaiz(s, a.row) === empateRaiz(s, s.sorted[i - 1].row)) escalones[escalones.length - 1].push(a);
    else escalones.push([a]);
  });
  return escalones;
}

// Reparte las décimas para N escalones SIN salir del hueco que dejan las
// series vecinas: la nota inmediatamente inferior y la inmediatamente superior
// al empate (de otras series) son un muro que no se cruza. Si caben, se elige
// el bloque consecutivo más centrado en la nota original; si no caben, se
// reparten por todo el hueco y algunos escalones seguirán empatados.
// Devuelve las notas en décimas, del mejor escalón al peor.
function calcularRepartoEmpate(s, nEscalones) {
  const filasGrupo = new Set(s.items.map(a => a.row));
  const base = Math.round(s.score * 10);
  let vecinaInf = 0, vecinaSup = 101;
  // Las vecinas se buscan en TODA la lista, no solo en seriesParaSeparar(): una
  // serie "Sin ver" también ocupa su sitio en el orden y con su nota, así que su
  // nota es un muro igual de real. Excluirla partiría el hueco en dos y dejaría
  // menos décimas libres de las que hay.
  todosLosAnimes.forEach(a => {
    if (!a || filasGrupo.has(a.row)) return;
    const n = notaNumero(a);
    if (n == null) return;
    const t = Math.round(n * 10);
    if (t < base && t > vecinaInf) vecinaInf = t;
    if (t > base && t < vecinaSup) vecinaSup = t;
  });
  const desde = Math.max(1, vecinaInf);
  const hasta = Math.min(100, vecinaSup);
  const ancho = hasta - desde + 1;
  const asignacion = [];

  if (nEscalones <= ancho) {
    let mejorInicio = desde, mejorCoste = Infinity;
    for (let inicio = desde; inicio + nEscalones - 1 <= hasta; inicio++) {
      const coste = Math.abs(inicio + (nEscalones - 1) / 2 - base);
      if (coste < mejorCoste) { mejorCoste = coste; mejorInicio = inicio; }
    }
    for (let i = 0; i < nEscalones; i++) asignacion.push(mejorInicio + nEscalones - 1 - i);
    return { asignacion, comprimido: false, desde, hasta, ancho };
  }
  for (let i = 0; i < nEscalones; i++) asignacion.push(hasta - Math.floor(i * ancho / nEscalones));
  return { asignacion, comprimido: true, desde, hasta, ancho };
}

function finalizarSeparacionEmpate() {
  const s = empateState;
  if (!s) return;
  if (s.currentLeft) {
    s.merged.push(...s.currentLeft.slice(s.leftIndex), ...s.currentRight.slice(s.rightIndex));
    s.nextRuns.push(s.merged);
    s.currentLeft = null;
    s.currentRight = null;
  }
  if (s.runs.length > 1) return siguienteMergeEmpate();
  s.sorted = s.runs[0] || [];

  const escalones = agruparEscalonesEmpate(s);
  const reparto = calcularRepartoEmpate(s, escalones.length);
  const cambios = [];
  escalones.forEach((grupo, i) => grupo.forEach(anime => cambios.push({ anime, nueva: reparto.asignacion[i] / 10, original: s.score })));
  const aCambiar = cambios.filter(c => Math.abs(c.nueva - c.original) >= 0.05);

  const acciones = el("div", { className: "pos-actions" });
  const corregir = s.historial.length
    ? el("button", { className: "btn-mini", type: "button", textContent: "↶ Corregir última respuesta", onclick: deshacerEmpate })
    : null;
  const cerrar = el("button", { className: "btn-mini", type: "button", textContent: aCambiar.length ? "Cancelar" : "Cerrar", onclick: () => dlgPosicionarEl.close() });

  pantallaNueva();

  // Con 2+ escalones calcularRepartoEmpate() siempre mueve alguno, así que aquí
  // solo se llega cuando el usuario marcó todas las series como iguales.
  if (!aCambiar.length) {
    acciones.append(...[corregir, cerrar].filter(Boolean));
    dlgPosicionarEl.append(
      el("div", { className: "pos-resultado" }, el("div", { className: "pos-check", textContent: "=" }), el("h2", { textContent: "Sin cambios de nota" }), el("p", { textContent: "Has indicado que todas te gustan lo mismo, así que conservan la misma nota." })),
      acciones
    );
    return;
  }

  const filas = cambios.map(c => el("div", { className: "pos-cambio" }, el("span", { className: "pos-cambio-nombre", textContent: posicionTitulo(c.anime) }), el("span", { className: "pos-cambio-notas", textContent: `${c.original.toFixed(1)} → ${c.nueva.toFixed(1)}` })));
  const guardarBtnEmpate = el("button", { className: "btn pos-primary", type: "button", textContent: "Guardar orden" });
  guardarBtnEmpate.addEventListener("click", () => {
    aCambiar.forEach(c => { c.previo = c.anime.score; c.anime.score = c.nueva.toFixed(1); });
    dlgPosicionarEl.close();
    render();
    Promise.all(aCambiar.map(c => guardar({ type: "UPDATE_ANIME", row: c.anime.row, campo: "score", valor: c.anime.score })))
      .then(resultados => {
        let fallos = 0;
        resultados.forEach((ok, i) => { if (!ok) { aCambiar[i].anime.score = aCambiar[i].previo; fallos++; } });
        if (fallos) { render(); toast(`${fallos} nota(s) no se pudieron guardar y se han deshecho`); }
        else toast(`${aCambiar.length} series ordenadas por nota`);
      })
      .catch(() => { aCambiar.forEach(c => { c.anime.score = c.previo; }); render(); toast("No se pudieron guardar las notas: se ha deshecho el cambio"); });
  });
  acciones.append(...[guardarBtnEmpate, corregir, cerrar].filter(Boolean));

  const aviso = reparto.comprimido
    ? el("p", { className: "pos-cambios-resumen", textContent: `Solo caben ${reparto.ancho} décimas entre ${(reparto.desde / 10).toFixed(1)} y ${(reparto.hasta / 10).toFixed(1)} para ${escalones.length} posiciones, así que algunas series seguirán con la misma nota. Compartir nota con una serie vecina está permitido; cruzarla no.` })
    : (escalones.length < s.items.length
      ? el("p", { className: "pos-cambios-resumen", textContent: "Las series que marcaste como iguales comparten nota." })
      : null);

  dlgPosicionarEl.append(
    el("div", { className: "pos-resultado" }, el("div", { className: "pos-check", textContent: "✓" }), el("h2", { textContent: "Empate ordenado" }), el("p", { textContent: `${s.comparaciones} ${s.comparaciones === 1 ? "comparación" : "comparaciones"}. Las notas siguen usando una sola decimal y no cruzan a otras series, aunque pueden compartir nota con ellas.` })),
    el("div", { className: "pos-cambios-panel" }, el("h3", { textContent: `Nuevo orden de ${s.score.toFixed(1)}` }), aviso, el("div", { className: "pos-cambios-lista" }, ...filas)),
    acciones
  );
}

// --- Cabecera: modo edición y herramientas -------------------------------------

$("btnEdicion").addEventListener("click", (e) => {
  modoEdicion = !modoEdicion;
  e.currentTarget.setAttribute("aria-pressed", String(modoEdicion));
  if (modoEdicion && modoAgrupar) { // modos excluyentes, como al activar agrupar
    modoAgrupar = false;
    seleccionAgrupar.clear();
    $("btnAgrupar").setAttribute("aria-pressed", "false");
    pintarBarraAgrupar();
  }
  toast(modoEdicion ? "Modo edición: toca una serie para editarla" : "Modo edición desactivado");
  pintarBarraMover();
  render();
});

$("btnAgrupar").addEventListener("click", (e) => {
  modoAgrupar = !modoAgrupar;
  seleccionAgrupar.clear();
  e.currentTarget.setAttribute("aria-pressed", String(modoAgrupar));
  if (modoAgrupar) {
    modoEdicion = false;
    $("btnEdicion").setAttribute("aria-pressed", "false");
    toast("Selecciona las series que quieras agrupar");
  } else {
    toast("Selección de grupos cerrada");
  }
  pintarBarraAgrupar();
  render();
});

// --- Otras páginas fuente (BETA): las recetas se crean en la extensión y se pegan aquí ------------
const fuentesStatusEl = $("fuentesStatus");
async function cargarFuentes() {
  const r = await enviarMensaje({ type: "GET_FUENTES" });
  const nuevas = r?.fuentes || [];
  const clave = (a) => JSON.stringify(a.map((x) => [x.origen, x.patron, x.activa, x.capitulo]));
  const cambio = clave(nuevas) !== clave(fuentesCache);
  fuentesCache = nuevas;
  if (cambio && todosLosAnimes.length) render(); // el botón ⏭ de las series de otras webs depende de estas fuentes
  const listas = (await enviarMensaje({ type: "GET_LISTAS" }))?.listas || [];
  const cont = $("fuentesLista");
  cont.innerHTML = "";
  if (!nuevas.length) cont.append(el("p", { className: "ayuda-opciones", textContent: "Aún no hay ninguna página fuente en esta app." }));
  for (const f of nuevas) {
    const selLista = el("select", { ariaLabel: `Lista para ${f.nombre}`, title: "Lista donde se registran las series de esta web" });
    selLista.append(el("option", { value: "", textContent: "Lista abierta" }));
    for (const l of listas) selLista.append(el("option", { value: l.id, textContent: l.name }));
    if (f.listaId && !listas.some((l) => l.id === f.listaId)) selLista.append(el("option", { value: f.listaId, textContent: "(lista borrada)" }));
    selLista.value = f.listaId || "";
    selLista.addEventListener("change", async () => {
      const x = await enviarMensaje({ type: "ACTUALIZAR_FUENTE", id: f.id, lista: selLista.value });
      if (!x?.ok) { selLista.value = f.listaId || ""; toast(mensajeError(x?.error || "error desconocido")); } else { f.listaId = selLista.value; toast("Lista asignada"); }
    });
    const sw = el("input", { type: "checkbox", id: `fuente_${f.id}` });
    sw.checked = f.activa !== false;
    sw.addEventListener("change", async () => {
      const x = await enviarMensaje({ type: "ACTUALIZAR_FUENTE", id: f.id, activa: sw.checked });
      if (!x?.ok) { sw.checked = !sw.checked; toast(mensajeError(x?.error || "error desconocido")); } else cargarFuentes();
    });
    const borrar = el("button", { className: "btn-mini peligro", type: "button", textContent: "Borrar" });
    borrar.addEventListener("click", async () => {
      if (!confirm(`¿Quitar la página fuente «${f.nombre}»? Las series ya registradas se quedan en tu lista.`)) return;
      const x = await enviarMensaje({ type: "BORRAR_FUENTE", id: f.id });
      if (!x?.ok) { toast(mensajeError(x?.error || "error desconocido")); return; }
      cargarFuentes();
    });
    cont.append(el("div", { className: "ajuste ajuste-fuente" },
      el("label", { className: "ajuste-nombre", htmlFor: `fuente_${f.id}` }, f.nombre, el("small", { textContent: f.origen }), el("small", { className: "ayuda-opciones diagnostico-fuente", textContent: textoDiagnosticoFuente(f) })),
      el("label", { className: "switch" }, sw, el("span", { className: "switch-track" })),
      selLista, borrar));
  }
}
$("fuentesPortapapeles").addEventListener("click", async () => {
  try { $("fuentesPegar").value = await navigator.clipboard.readText(); } catch (e) { fuentesStatusEl.textContent = "No se pudo leer el portapapeles: pega el texto a mano en el cuadro."; return; }
  $("fuentesImportar").click();
});
$("fuentesImportar").addEventListener("click", async () => {
  const texto = $("fuentesPegar").value.trim();
  if (!texto) { fuentesStatusEl.textContent = "Pega primero lo copiado en la extensión."; return; }
  const r = await enviarMensaje({ type: "IMPORTAR_FUENTES", texto });
  if (!r?.ok) { fuentesStatusEl.textContent = mensajeError(r?.error || "error desconocido"); return; }
  $("fuentesPegar").value = "";
  fuentesStatusEl.textContent = `Importada${r.total === 1 ? "" : "s"} ${r.total} página${r.total === 1 ? "" : "s"} fuente. Si alguna debe ir a otra lista, elígela abajo.`;
  toast("Páginas fuente importadas");
  cargarFuentes();
});

// --- Opciones: pestañas y buscador de ajustes ------------------------------------------------
// Cada ajuste lleva la clase item-op (y palabras clave en data-k). Sin texto en el buscador se ve una sola pestaña;
// al escribir se buscan los ajustes de todas las pestañas a la vez y las pestañas se ocultan.
const PESTANAS_OPCIONES = ["apariencia", "series", "datos", "fuentes"];
let pestanaOpciones = "apariencia";
try { const g = localStorage.getItem("opcionesPestana"); if (PESTANAS_OPCIONES.includes(g)) pestanaOpciones = g; } catch (e) {}
const normalizarBusqueda = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function seleccionarPestanaOpciones(nombre, guardar = true) {
  if (!PESTANAS_OPCIONES.includes(nombre)) nombre = "apariencia";
  pestanaOpciones = nombre;
  if (guardar) { try { localStorage.setItem("opcionesPestana", nombre); } catch (e) {} }
  document.querySelectorAll("#herramientas .opciones-tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.pestana === nombre)));
  document.querySelectorAll("#herramientas .opciones-panel").forEach((p) => { p.hidden = p.dataset.pestana !== nombre; });
}
function filtrarOpciones() {
  const panel = $("herramientas"), q = normalizarBusqueda($("opcionesBuscar").value.trim());
  panel.querySelector(".opciones-barra").classList.toggle("buscando", !!q);
  panel.querySelectorAll(".sin-coincidencia").forEach((e) => e.classList.remove("sin-coincidencia"));
  if (!q) { seleccionarPestanaOpciones(pestanaOpciones, false); $("opcionesVacio").hidden = true; return; }
  const palabras = q.split(/\s+/);
  let total = 0;
  panel.querySelectorAll(".opciones-panel").forEach((p) => { p.hidden = false; });
  panel.querySelectorAll(".seccion-opciones").forEach((sec) => {
    const titulo = normalizarBusqueda(sec.querySelector(".seccion-opciones-titulo")?.textContent);
    let visibles = 0;
    sec.querySelectorAll(".item-op").forEach((it) => {
      const ok = !it.hidden && palabras.every((w) => normalizarBusqueda(it.textContent + " " + (it.dataset.k || "")).includes(w) || titulo.includes(w));
      it.classList.toggle("sin-coincidencia", !ok);
      if (ok) visibles++;
    });
    sec.classList.toggle("sin-coincidencia", !visibles);
    total += visibles;
  });
  panel.querySelectorAll(".opciones-panel").forEach((p) => p.classList.toggle("sin-coincidencia", !p.querySelector(".seccion-opciones:not(.sin-coincidencia)")));
  $("opcionesVacio").hidden = total > 0;
}
document.querySelectorAll("#herramientas .opciones-tab").forEach((t) => t.addEventListener("click", () => {
  seleccionarPestanaOpciones(t.dataset.pestana);
  $("herramientas").scrollTop = 0;
}));
$("opcionesBuscar").addEventListener("input", filtrarOpciones);
$("opcionesBuscar").addEventListener("keydown", (e) => { if (e.key === "Escape" && $("opcionesBuscar").value) { e.preventDefault(); $("opcionesBuscar").value = ""; filtrarOpciones(); } });
seleccionarPestanaOpciones(pestanaOpciones, false);

function setHerramientas(abierto, pestana) {
  if (abierto) cargarFuentes();
  if (abierto) { if (pestana) seleccionarPestanaOpciones(pestana); if ($("opcionesBuscar").value) { $("opcionesBuscar").value = ""; filtrarOpciones(); } }
  $("herramientas").hidden = !abierto;
  $("btnHerramientas").setAttribute("aria-expanded", String(abierto));
}
$("btnHerramientas").addEventListener("click", () => setHerramientas($("herramientas").hidden));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || document.querySelector("dialog[open]")) return; // con un diálogo abierto, Escape es suyo
  if (!panelGenerosEl.hidden) { panelGenerosEl.hidden = true; renderPanelGeneros(); filtroGeneroEl.focus(); }
  else if (!agregarPanelEl.hidden) { setAgregarPanel(false); $("btnAgregar").focus(); }
  else if (!listasPanelEl.hidden) { setListasPanel(false); $("btnListas").focus(); }
  else if (!$("herramientas").hidden) { setHerramientas(false); $("btnHerramientas").focus(); }
});
const btnPosicionarEl = $("btnPosicionar");
if (btnPosicionarEl) btnPosicionarEl.addEventListener("click", abrirPosicionador);

// --- Menú contextual de series y colecciones (personalizable) -----------------
// Clic derecho, pulsación larga táctil o Shift+F10 sobre una card. Las
// acciones que se enseñan y su orden salen de prefs.menus.anime; abrir/editar
// son críticas y no se pueden quitar del menú, y todo lo demás sigue teniendo
// su alternativa en la propia card o en el diálogo de edición. Sobre campos
// de texto/selects manda el menú nativo. Si prefs desactiva los menús
// (menus.anime: false) no se intercepta nada y vuelve el menú del navegador.
const menuCtxEl = $("menuContextual");
let menuCtxAbierto = false;
let menuCtxFocoPrevio = null;
let menuCtxSuprimirClick = false;

function cerrarMenuContextual(restaurarFoco = false) {
  if (!menuCtxEl || menuCtxEl.hidden) { menuCtxAbierto = false; return; }
  menuCtxEl.hidden = true;
  menuCtxEl.innerHTML = "";
  menuCtxAbierto = false;
  if (menuCtxEl.parentElement !== document.body) document.body.append(menuCtxEl);
  const foco = menuCtxFocoPrevio;
  menuCtxFocoPrevio = null;
  if (restaurarFoco && foco?.isConnected) foco.focus({ preventScroll: true });
}

function abrirMenuContextual(items, x, y, dialogo) {
  if (!menuCtxEl || !items.length) return;
  cerrarMenuContextual();
  menuCtxFocoPrevio = document.activeElement;
  menuCtxEl.innerHTML = "";
  for (const item of items) {
    const boton = el("button", {
      className: "menu-ctx-item" + (item.peligro ? " peligro" : ""), type: "button", textContent: item.etiqueta,
    });
    boton.setAttribute("role", "menuitem");
    boton.dataset.accionMenu = item.id;
    boton.addEventListener("click", () => { cerrarMenuContextual(); item.accion(); });
    menuCtxEl.append(boton);
  }
  // Dentro de un <dialog> modal el menú tiene que vivir en el propio diálogo
  // (capa superior); si no, queda bajo el backdrop y no se puede tocar.
  (dialogo || document.body).append(menuCtxEl);
  menuCtxEl.hidden = false;
  menuCtxAbierto = true;
  const ancho = menuCtxEl.offsetWidth, alto = menuCtxEl.offsetHeight;
  menuCtxEl.style.left = `${Math.max(8, Math.min(x, innerWidth - ancho - 8))}px`;
  menuCtxEl.style.top = `${Math.max(8, Math.min(y, innerHeight - alto - 8))}px`;
  menuCtxEl.querySelector(".menu-ctx-item")?.focus({ preventScroll: true });
}

function copiarTextoMenu(texto, aviso) {
  if (!navigator.clipboard?.writeText) { toast("No se pudo copiar en este navegador"); return; }
  navigator.clipboard.writeText(texto).then(() => toast(aviso), () => toast("No se pudo copiar"));
}

function textoConfirmarEliminar(anime) {
  return esListaSinSheet()
    ? `¿Eliminar «${anime.title}» de esta lista? Podrás deshacerlo justo después.`
    : `¿Eliminar «${anime.title}» de esta lista? Se borrarán sus datos de la hoja de Google (solo las columnas de la app; el resto de la fila no se toca) y podrás deshacerlo justo después.`;
}
async function eliminarSerieMenu(anime) {
  if (!confirm(textoConfirmarEliminar(anime))) return;
  const serieSnapshot = { ...fotoSerie(anime), listaId: listaCargadaId };
  const r = await enviarMensaje({ type: "DELETE_SERIE", row: anime.row, title: anime.title, url: anime.url, listaId: listaCargadaId || undefined });
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
  todosLosAnimes = todosLosAnimes.filter((a) => a.row !== anime.row);
  seleccionMover.delete(anime.row);
  registrarDeshacer(`Serie eliminada: «${anime.title}»`, () => deshacerEliminar(serieSnapshot));
  guardarListaCache();
  pintarBarraMover();
  render();
}

function construirItemsMenu(anime) {
  if (esGrupo(anime)) {
    const miembros = miembrosDeGrupo(anime);
    const definiciones = {
      "abrir": { etiqueta: "Abrir colección", accion: () => abrirDialogoGrupo(anime) },
      "editar-contenido": { etiqueta: "Añadir / quitar series…", accion: () => { abrirDialogoGrupo(anime); editarMiembrosGrupo(anime); } },
      "copiar-nombre": { etiqueta: "Copiar nombre", accion: () => copiarTextoMenu(anime.title || "", "Nombre copiado") },
      "desagrupar": { etiqueta: "Deshacer grupo", peligro: true, accion: async () => {
        if (!confirm(`¿Deshacer «${anime.title}»? Las ${miembros.length} series volverán a aparecer sueltas.`)) return;
        const r = await enviarMensaje({ type: "UNGROUP", row: anime.row, listaId: listaCargadaId || undefined });
        if (!r?.ok) { toast(mensajeError(r?.error || "No se pudo deshacer el grupo")); return; }
        if (dlgGrupoEl.open) dlgGrupoEl.close();
        await cargar();
        toast("Grupo deshecho");
      } },
    };
    return idsMenuVisibles("coleccion", prefsAnime.menus, MENU_COLECCION_IDS)
      .map((id) => ({ id, ...definiciones[id] }));
  }
  const enlace = urlSegura(anime.url);
  // «Siguiente» solo si está confirmado; sin comprobar se ofrece
  // «Comprobar capítulo nuevo» (mismo id de menú, respeta prefs.menus).
  const infoSig = infoSiguienteCapitulo(anime);
  const siguiente = infoSig.mostrar ? infoSig.sig : "";
  const ultimo = urlSegura(anime.lastEpisodeUrl);
  const disponibles = [];
  if (enlace) disponibles.push("abrir");
  if (siguiente || infoSig.estado === "sin-comprobar") disponibles.push("siguiente");
  if (ultimo) disponibles.push("ultimo");
  disponibles.push("editar", "generos", "estado");
  if (listasCache.some((l) => !l.activa)) disponibles.push("mover");
  if (!modoAgrupar) disponibles.push("agrupar");
  if (enlace) disponibles.push("copiar-enlace");
  disponibles.push("eliminar"); // local, nube y Sheets (borrado verificado)
  const definiciones = {
    "abrir": { etiqueta: "Abrir ficha", accion: () => window.open(enlace, "_blank", "noopener") },
    "siguiente": siguiente
      ? { etiqueta: "Abrir siguiente capítulo", accion: () => {
          const info = infoSiguienteCapitulo(anime);
          if (!info.mostrar) { reintentarComprobacionSiguiente(anime); return; }
          abrirSiguienteCapitulo(anime, info.sig, () => render());
        } }
      : { etiqueta: "Comprobar capítulo nuevo", accion: () => reintentarComprobacionSiguiente(anime) },
    "ultimo": { etiqueta: "Ir al último capítulo visto", accion: () => window.open(ultimo, "_blank", "noopener") },
    "editar": { etiqueta: "Editar serie…", accion: () => abrirDialogoEditar(anime) },
    "generos": { etiqueta: "Géneros…", accion: () => abrirDialogoGeneros(anime) },
    "estado": { etiqueta: anime.status === "✔" ? "Marcar como Viendo" : "Marcar como Visto", accion: async () => {
      const previo = anime.status;
      anime.status = previo === "✔" ? "-" : "✔";
      if (await guardar({ type: "UPDATE_ANIME", row: anime.row, campo: "status", valor: anime.status })) render();
      else anime.status = previo;
    } },
    "mover": { etiqueta: "Mover a otra lista…", accion: () => abrirDialogoEditar(anime) },
    "agrupar": { etiqueta: "Agrupar con otras…", accion: () => {
      modoAgrupar = true;
      modoEdicion = false;
      $("btnAgrupar").setAttribute("aria-pressed", "true");
      $("btnEdicion").setAttribute("aria-pressed", "false");
      seleccionAgrupar.add(anime.row);
      pintarBarraAgrupar();
      render();
      toast("Selecciona las series que quieras agrupar");
    } },
    "copiar-enlace": { etiqueta: "Copiar enlace", accion: () => copiarTextoMenu(enlace, "Enlace copiado") },
    "eliminar": { etiqueta: "Eliminar de la lista", peligro: true, accion: () => eliminarSerieMenu(anime) },
  };
  return idsMenuVisibles("serie", prefsAnime.menus, disponibles)
    .map((id) => ({ id, ...definiciones[id] }));
}

function animeDeCard(card) {
  return todosLosAnimes.find((a) => String(a.row) === String(card?.dataset.row));
}
function abrirMenuDeCard(card, x, y) {
  const anime = animeDeCard(card);
  if (!anime) return false;
  const items = construirItemsMenu(anime);
  if (!items.length) return false;
  const dialogo = card.closest("dialog[open]");
  abrirMenuContextual(items, x, y, dialogo);
  return true;
}
const esControlMenu = (t) => !!t?.closest?.("input, select, textarea, [contenteditable=\"true\"]");

function manejarContextMenu(e) {
  if (!prefsAnime.menus.activado || esControlMenu(e.target)) return;
  const card = e.target.closest?.(".card");
  if (!card) return;
  if (abrirMenuDeCard(card, e.clientX, e.clientY)) e.preventDefault();
}
listaEl.addEventListener("contextmenu", manejarContextMenu);
dlgGrupoEl.addEventListener("contextmenu", manejarContextMenu);

// Pulsación larga táctil (en móvil no hay clic derecho fiable).
let pulsacionLarga = null;
function cancelarPulsacionLarga() {
  if (pulsacionLarga) clearTimeout(pulsacionLarga.temporizador);
  pulsacionLarga = null;
}
function manejarPulsacionLarga(e) {
  if (e.pointerType !== "touch" || !prefsAnime.menus.activado || esControlMenu(e.target)) return;
  const card = e.target.closest?.(".card");
  if (!card) return;
  cancelarPulsacionLarga();
  const { clientX: x, clientY: y, pointerId } = e;
  pulsacionLarga = { pointerId, x, y, temporizador: setTimeout(() => {
    pulsacionLarga = null;
    if (abrirMenuDeCard(card, x, y)) {
      menuCtxSuprimirClick = true;
      setTimeout(() => { menuCtxSuprimirClick = false; }, 700);
      try { navigator.vibrate?.(10); } catch (err) {}
    }
  }, 550) };
}
for (const zona of [listaEl, dlgGrupoEl]) {
  zona.addEventListener("pointerdown", manejarPulsacionLarga, { passive: true });
  zona.addEventListener("pointermove", (e) => {
    if (pulsacionLarga && e.pointerId === pulsacionLarga.pointerId
      && Math.hypot(e.clientX - pulsacionLarga.x, e.clientY - pulsacionLarga.y) > 12) cancelarPulsacionLarga();
  }, { passive: true });
  zona.addEventListener("pointerup", cancelarPulsacionLarga, { passive: true });
  zona.addEventListener("pointercancel", cancelarPulsacionLarga, { passive: true });
  zona.addEventListener("keydown", (e) => {
    if (!prefsAnime.menus.activado) return;
    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    const card = e.target.closest?.(".card");
    if (!card) return;
    const caja = card.getBoundingClientRect();
    if (abrirMenuDeCard(card, caja.left + 12, caja.top + 12)) e.preventDefault();
  });
}
document.addEventListener("click", (e) => {
  if (menuCtxSuprimirClick) { e.preventDefault(); e.stopPropagation(); menuCtxSuprimirClick = false; }
}, true);
document.addEventListener("pointerdown", (e) => {
  if (menuCtxAbierto && !menuCtxEl.contains(e.target)) cerrarMenuContextual();
}, true);
addEventListener("resize", () => cerrarMenuContextual());
document.addEventListener("scroll", (e) => {
  if (menuCtxAbierto && e.target !== menuCtxEl) cerrarMenuContextual();
}, true);
menuCtxEl?.addEventListener("keydown", (e) => {
  const items = [...menuCtxEl.querySelectorAll(".menu-ctx-item")];
  const i = items.indexOf(document.activeElement);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cerrarMenuContextual(true); }
  else if (e.key === "Tab") cerrarMenuContextual();
  else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
  else if (e.key === "Home") { e.preventDefault(); items[0]?.focus(); }
  else if (e.key === "End") { e.preventDefault(); items[items.length - 1]?.focus(); }
});

// --- Atajos de teclado configurables (prefs.atajos) ----------------------------
// Por defecto: Ctrl+←/→ panel anterior/siguiente (lo ejecuta panel-bridge,
// aquí no se duplica) y Ctrl+, personalización. El resto solo actúa si prefs
// lo define. Nunca interfieren al escribir en inputs/selects/textarea ni con
// un diálogo abierto; Escape queda reservado para cerrar paneles/diálogos.
function ejecutarAtajoTeclado(accion) {
  switch (accion) {
    case "anterior": case "siguiente":
      if (enCarcasaAnime) {
        try {
          parent.postMessage({ source: "anime-biblioteca", type: "ir-relativo", panel: "anime", delta: accion === "anterior" ? -1 : 1 }, location.origin);
        } catch (e) {}
      }
      break;
    case "personalizacion": pedirPersonalizacion(); break;
    case "buscar": busquedaEl.focus(); busquedaEl.select(); break;
    case "agregar": setAgregarPanel(agregarPanelEl.hidden); break;
    case "listas": setListasPanel(listasPanelEl.hidden); break;
    case "edicion": $("btnEdicion").click(); break;
    case "agrupar": $("btnAgrupar").click(); break;
    case "posicionar": abrirPosicionador(); break;
    case "estadisticas": renderEstadisticas(); if (!dlgStatsEl.open) dlgStatsEl.showModal(); break;
    case "opciones": setHerramientas($("herramientas").hidden); break;
    case "pendientes": filtroPendientesEl.click(); break;
    case "vista":
      if (prefsAnime.layout) toast("La vista la controla «Personalizar app».");
      else {
        ajustes.vista = ajustes.vista === "lista" ? "cuadricula" : "lista";
        guardarAjustes();
        toast(ajustes.vista === "lista" ? "Vista en lista" : "Vista en cuadrícula");
      }
      break;
  }
}
window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.repeat || e.isComposing || menuCtxAbierto) return;
  if (!prefsAnime.teclado) return; // gestos.teclado desactivado en prefs
  const combo = comboDeEvento(e);
  if (!combo || combo === "escape") return;
  const accion = resolverAtajos(prefsAnime.atajos).porCombo[combo];
  if (!accion) return;
  // Anterior/siguiente/personalización los ejecuta panel-bridge dentro de
  // la carcasa (con el combo que diga prefs, respetando gestos.teclado y
  // el atajo quitado): aquí no se duplican. Fuera de la carcasa sí, para
  // que Ctrl+, al menos avise de dónde vive la personalización.
  if (enCarcasaAnime && ["anterior", "siguiente", "personalizacion"].includes(accion)) return;
  if (esControlMenu(e.target)) return; // escribiendo: el atajo no roba teclas
  if (document.querySelector("dialog[open]")) return;
  if ((combo === "space" || combo === "enter") && e.target.closest?.("button, a")) return;
  e.preventDefault();
  ejecutarAtajoTeclado(accion);
});


// --- Añadir anime por enlace ---------------------------------------------------

function setAgregarPanel(abierto) {
  agregarPanelEl.hidden = !abierto;
  $("agregarManual").hidden = configActual?.tipo !== "local"; // la entrada manual es de las listas locales
  $("btnAgregar").setAttribute("aria-expanded", String(abierto));
  if (abierto) {
    agregarStatusEl.textContent = "";
    agregarUrlEl.value = "";
    setTimeout(() => agregarUrlEl.focus(), 0);
  }
}
$("btnAgregar").addEventListener("click", () => setAgregarPanel(agregarPanelEl.hidden));

// --- Lista local: añadir una serie escribiendo los datos a mano ---------------------
const mEstadoEl = $("manualEstado");
ESTADOS.forEach((e) => mEstadoEl.append(el("option", { value: e.value, textContent: e.label })));
mEstadoEl.value = "@"; // Por ver
async function agregarManual() {
  const title = $("manualTitulo").value.trim();
  if (!title) { agregarStatusEl.textContent = mensajeError("FALTA_TITULO"); return; }
  const generos = unico($("manualGenero").value.split(",").map(limpiarGenero).filter(Boolean));
  const serie = {
    title, url: $("manualUrl").value.trim(), status: mEstadoEl.value, genre: generos.join(", "),
    score: $("manualNota").value, cover: $("manualPortada").value.trim(),
  };
  const duplicado = buscarDuplicado({ url: serie.url, title });
  if (duplicado && !confirm(`Ya tienes «${duplicado.anime.title}» en esta lista. ¿Añadir «${title}» de todos modos?`)) {
    agregarStatusEl.textContent = `No se ha añadido nada: ya tienes «${duplicado.anime.title}» en esta lista.`;
    return;
  }
  $("manualBtn").disabled = true;
  const res = await enviarMensaje({ type: "ADD_SERIE_LOCAL", serie, listaId: listaCargadaId || undefined });
  $("manualBtn").disabled = false;
  if (!res?.ok) { agregarStatusEl.textContent = mensajeError(res?.error || "error desconocido"); return; }
  ["manualTitulo", "manualUrl", "manualGenero", "manualNota", "manualPortada"].forEach((id) => { $(id).value = ""; });
  agregarStatusEl.textContent = `Añadido: ${title}`;
  toast("Serie añadida");
  cargar();
}
$("manualBtn").addEventListener("click", agregarManual);
$("manualTitulo").addEventListener("keydown", (e) => { if (e.key === "Enter") agregarManual(); });

const dlgSerieEl = $("dlgSerie");

// Pregunta si el anime que se va a añadir es otra temporada/parte de uno ya registrado.
// Devuelve { decision: "misma", candidato } | { decision: "otra" } | null (cerrado sin responder).
function preguntarMismaSerie({ nuevaFila, candidatos }) {
  return new Promise((resolve) => {
    let respondido = false;
    const fin = (valor) => { respondido = true; dlgSerieEl.close(); resolve(valor); };
    dlgSerieEl.innerHTML = "";
    dlgSerieEl.onclose = () => { if (!respondido) resolve(null); };

    const opciones = el("div", { className: "serie-opciones" });
    candidatos.forEach((c) => {
      const b = el("button", { className: "serie-opcion", type: "button" },
        crearPortada({ cover: c.cover, title: c.title }, "serie-portada"),
        el("span", { textContent: `Sí, es «${c.title}»` }));
      b.addEventListener("click", () => fin({ decision: "misma", candidato: c }));
      opciones.append(b);
    });
    const otra = el("button", { className: "btn pos-primary", type: "button", textContent: "No, es otra serie (registrar aparte)" });
    otra.addEventListener("click", () => fin({ decision: "otra" }));
    const cerrar = el("button", { className: "btn-mini", type: "button", textContent: "Cancelar", onclick: () => dlgSerieEl.close() });

    const p = el("p", {});
    p.append("Vas a añadir ", el("strong", { textContent: nuevaFila.title }),
      candidatos.length > 1 ? ". ¿Es alguna de estas, que ya tienes en tu lista?" : ". ¿Es la misma que esta, que ya tienes en tu lista?");
    dlgSerieEl.append(el("h2", { textContent: "¿Es la misma serie?" }), p, opciones, el("div", { className: "serie-acciones" }, cerrar, otra));
    dlgSerieEl.showModal();
  });
}

async function agregarAnime() {
  const url = agregarUrlEl.value.trim();
  if (!url) { agregarStatusEl.textContent = "Pega primero el enlace."; return; }
  // Aviso de duplicado antes de registrar: misma URL, o el slug de la URL
  // convertido en título (guiones -> espacios) con coincidencia exacta de
  // título normalizado (sin parecido: otra temporada no debe frenar el alta).
  const slugCrudo = url.match(/\/media\/([^/?#]+)/i)?.[1]
    || url.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").filter(Boolean).pop() || "";
  let slugTitulo = slugCrudo;
  try { slugTitulo = decodeURIComponent(slugCrudo); } catch (e) {}
  slugTitulo = slugTitulo.replace(/[-_]+/g, " ").trim();
  const duplicadoPorTitulo = slugTitulo ? buscarDuplicado({ title: slugTitulo }) : null;
  const duplicado = buscarDuplicado({ url })
    || (duplicadoPorTitulo?.motivo === "titulo" ? duplicadoPorTitulo : null);
  if (duplicado && !confirm(`Ya tienes «${duplicado.anime.title}» en esta lista. ¿Seguir de todos modos? Si es la misma serie, se marcará como viendo.`)) {
    agregarStatusEl.textContent = `No se ha añadido nada: ya tienes «${duplicado.anime.title}» en esta lista.`;
    return;
  }
  const listaIdDestino = listaCargadaId || configActual?.listaId || undefined;
  agregarBtnEl.disabled = true;
  agregarStatusEl.textContent = "Buscando título y portada…";
  let res = await enviarMensaje({ type: "REGISTER_ANIME", url, listaId: listaIdDestino });

  if (res?.ok && res.pregunta) {
    agregarStatusEl.textContent = "Esperando tu respuesta…";
    const r = await preguntarMismaSerie(res.pregunta);
    if (!r) {
      agregarBtnEl.disabled = false;
      agregarStatusEl.textContent = "No se ha añadido nada. Vuelve a pegar el enlace cuando quieras decidir.";
      return;
    }
    res = await enviarMensaje({
      type: "RESOLVER_SECUELA",
      decision: r.decision,
      slug: res.pregunta.slug,
      existingUrl: r.candidato?.url || "",
      existingTitle: r.candidato?.title || "",
      nuevaFila: res.pregunta.nuevaFila,
      listaId: res.pregunta.listaId || listaIdDestino
    });
  }

  agregarBtnEl.disabled = false;
  if (!res || !res.ok) { agregarStatusEl.textContent = mensajeError(res?.error || "error desconocido"); return; }
  agregarStatusEl.textContent = (res.vinculada ? `Marcada como viendo: ${res.title}` : `Añadido: ${res.title}`) + (res.listaNombre ? ` (en «${res.listaNombre}»)` : "");
  agregarUrlEl.value = "";
  toast(res.vinculada ? "Serie actualizada" : "Anime añadido");
  cargar();
}
// --- Compartir desde Android: «Compartir → AnimeAV1 Tracker» en un capítulo de animeav1.com ---------
// El manifest registra la app como destino de «Compartir» (share_target) y Android la abre con
// ?title=...&text=...&url=...; el enlace puede venir en cualquiera de los tres. Se registra igual que
// al pegarlo en «Añadir»: serie nueva, o «viendo» + último capítulo si ya estaba (con la pregunta
// «¿Es la misma serie?» si parece otra temporada).
async function procesarCompartido() {
  let p;
  try { p = new URL(location.href).searchParams; } catch (e) { return; }
  const textos = ["url", "text", "title"].map((k) => p.get(k) || "");
  let guardado = "";
  try { guardado = sessionStorage.getItem("compartidoPendiente") || ""; } catch (e) {}
  if (!textos.some(Boolean) && !guardado) return;
  try { history.replaceState(null, "", location.pathname); } catch (e) {} // recargar no debe volver a registrarlo
  const todo = textos.some(Boolean) ? textos.join(" ") : guardado;
  let enlace = todo.match(/https?:\/\/(?:www\.)?animeav1\.com\/media\/[^\s"'<>]+/i)?.[0];
  if (!enlace) { // enlace de una página fuente añadida en Opciones (beta)
    const fuentes = (await enviarMensaje({ type: "GET_FUENTES" }))?.fuentes || [];
    enlace = (todo.match(/https?:\/\/[^\s"'<>]+/gi) || []).find((u) => fuentes.some((f) => f.activa !== false && u.startsWith(f.origen + "/")));
  }
  if (!enlace) { toast("Ese enlace no es de animeav1.com ni de una página fuente añadida"); return; }
  if (!configActual) {
    try { sessionStorage.setItem("compartidoPendiente", enlace); } catch (e) {}
    toast("Primero conecta una hoja o crea una lista local: el enlace queda guardado y se registrará al abrir una lista.");
    return;
  }
  // Nada se registra sin confirmación: un enlace compartido por un tercero no
  // debe añadir una serie ni sobrescribir el último capítulo por su cuenta.
  // (Los parámetros ya se limpiaron de la URL, también si se cancela.)
  const destino = configActual.titulo || "tu lista actual";
  if (!confirm("¿Registrar este enlace en «" + destino + "»?\n\n" + enlace + "\n\nSe añadirá como serie nueva o, si ya estaba, se marcará como «Viendo» con ese capítulo.")) {
    try { sessionStorage.removeItem("compartidoPendiente"); } catch (e) {}
    setAgregarPanel(true);
    agregarUrlEl.value = enlace; // no se pierde: queda listo en «Añadir»
    toast("No se ha registrado nada: el enlace queda en Añadir");
    return;
  }
  setAgregarPanel(true);
  agregarUrlEl.value = enlace;
  await agregarAnime();
  if (!agregarUrlEl.value) { try { sessionStorage.removeItem("compartidoPendiente"); } catch (e) {} }
  else { try { sessionStorage.setItem("compartidoPendiente", enlace); } catch (e) {} }
}

// Atajos de la PWA instalada (manifest shortcuts): ?atajo=pendientes | ?atajo=anadir
let atajoPendiente = null;
try {
  const q = new URLSearchParams(location.search);
  if (q.get("atajo")) {
    atajoPendiente = q.get("atajo");
    q.delete("atajo");
    const resto = q.toString();
    history.replaceState(null, "", location.pathname + (resto ? "?" + resto : "") + location.hash);
  }
} catch (e) {}
function procesarAtajo() {
  if (!atajoPendiente) return;
  const atajo = atajoPendiente;
  atajoPendiente = null;
  if (atajo === "pendientes") {
    filtroEstado = "-"; filtroPendientes = true; guardarFiltros(); render();
  } else if (atajo === "anadir") {
    setAgregarPanel(true);
  }
}

agregarBtnEl.addEventListener("click", agregarAnime);
agregarUrlEl.addEventListener("keydown", (e) => { if (e.key === "Enter") agregarAnime(); });

// --- Varias listas guardadas (la tuya, la de un amigo…) --------------------------

function setListasPanel(abierto) {
  listasPanelEl.hidden = !abierto;
  $("btnListas").setAttribute("aria-expanded", String(abierto));
  if (abierto) {
    listaStatusEl.textContent = "";
    listaNombreEl.value = "";
    listaUrlEl.value = "";
    listaLocalStatusEl.textContent = "";
    listaLocalNombreEl.value = "";
    cargarListasPanel();
    cargarNubePanel();
  }
}
$("btnListas").addEventListener("click", () => setListasPanel(listasPanelEl.hidden));

// --- Nombre de la lista en la cabecera y accesos directos (fijados) ------------------------
const tituloListaEl = $("tituloLista");
const atajosListasEl = $("atajosListas");
function listasFijadas() {
  try { const a = JSON.parse(localStorage.getItem("listasFijadas") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function guardarListasFijadas(a) { try { localStorage.setItem("listasFijadas", JSON.stringify(a)); } catch (e) {} }
function alternarListaFijada(id) {
  const a = listasFijadas(), i = a.indexOf(id);
  if (i >= 0) a.splice(i, 1); else a.push(id);
  guardarListasFijadas(a);
}
// Orden de las listas (solo en este dispositivo): se cambia con ▲▼ en Listas y vale para el selector de la cabecera
function ordenListasGuardado() {
  try { const a = JSON.parse(localStorage.getItem("ordenListas") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function ordenarListas(listas) {
  const o = ordenListasGuardado();
  const pos = (id) => { const i = o.indexOf(id); return i < 0 ? 1e6 : i; };
  return listas.map((l, i) => [l, i]).sort((a, b) => pos(a[0].id) - pos(b[0].id) || a[1] - b[1]).map((x) => x[0]);
}
function moverOrdenLista(listas, id, d) {
  const ids = ordenarListas(listas).map((l) => l.id);
  const i = ids.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  try { localStorage.setItem("ordenListas", JSON.stringify(ids)); } catch (e) {}
}
let listasCache = []; // listas guardadas (para «Mover a…» en el modo edición)
async function refrescarCabeceraListas() {
  const res = await enviarMensaje({ type: "GET_LISTAS" });
  const listas = ordenarListas(res?.ok ? (res.listas || []) : []);
  listasCache = listas;
  const activa = listas.find((l) => l.activa);
  tituloListaEl.textContent = activa?.name || "Mis animes";
  tituloListaEl.title = tituloListaEl.textContent;
  const previas = listasFijadas();
  const fijadas = previas.filter((id) => listas.some((l) => l.id === id));
  if (fijadas.length !== previas.length) guardarListasFijadas(fijadas); // se olvidan las listas borradas
  // Selector de la cabecera: las listas fijadas; si no hay ninguna fijada, todas
  const mostrar = fijadas.length ? fijadas : listas.map((l) => l.id);
  atajosListasEl.textContent = "";
  for (const id of mostrar) {
    const l = listas.find((x) => x.id === id);
    const b = el("button", { className: "atajo-lista" + (l.activa ? " activo" : ""), type: "button", textContent: l.name, title: l.activa ? "Lista en uso" : `Cambiar a «${l.name}»` });
    b.setAttribute("aria-pressed", String(!!l.activa));
    b.addEventListener("click", () => { if (!l.activa) cambiarAListaGuardada(l, b); });
    atajosListasEl.append(b);
  }
  atajosListasEl.hidden = listas.length < 2;
  const act = atajosListasEl.querySelector(".activo");
  if (act && act.scrollIntoView) act.scrollIntoView({ inline: "center", block: "nearest" });
}
// La rueda del ratón desliza el selector hacia los lados
atajosListasEl.addEventListener("wheel", (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && atajosListasEl.scrollWidth > atajosListasEl.clientWidth) { atajosListasEl.scrollLeft += e.deltaY; e.preventDefault(); }
}, { passive: false });

let cambiandoLista = false;
// Mueve una serie a otra lista: primero se añade al destino (con nota, estado, género, portada y último
// capítulo) y solo si sale bien se quita de la lista actual. Si ya está en el destino, no se mueve.
const seleccionMover = new Map(); // fila -> serie elegida en el modo edición para moverla junto a otras
function pintarBarraMover() {
  const barra = $("barraMover");
  if (!modoEdicion) seleccionMover.clear();
  barra.textContent = "";
  if (!seleccionMover.size) { barra.hidden = true; return; }
  const destinos = listasCache.filter((l) => !l.activa);
  const n = seleccionMover.size;
  const sel = el("select", { className: "mover-lista", ariaLabel: "Mover las series elegidas a otra lista", title: "Mover las series elegidas a otra lista" });
  sel.append(el("option", { value: "", textContent: "Mover a…" }));
  destinos.forEach((l) => sel.append(el("option", { value: l.id, textContent: l.name })));
  sel.addEventListener("change", () => {
    const dest = destinos.find((l) => l.id === sel.value);
    sel.value = "";
    if (dest) moverVarias([...seleccionMover.values()], dest, sel);
  });
  const limpiar = el("button", { className: "btn-mini", type: "button", textContent: "Quitar selección" });
  limpiar.addEventListener("click", () => { seleccionMover.clear(); pintarBarraMover(); render(); });
  barra.append(el("span", { textContent: `${n} serie${n > 1 ? "s" : ""} elegida${n > 1 ? "s" : ""}` }), sel, limpiar);
  barra.hidden = false;
}

// Mover varias: primero se añaden todas al destino y solo las que llegaron
// se quitan de esta lista. Cancelar = cancelar la confirmación o «Quitar
// selección» en la barra; al terminar se puede deshacer el lote entero y
// cada serie vuelve a su posición original.
async function moverVarias(animes, dest, selectEl) {
  if (moviendoSerie || !animes.length) return;
  const origenId = listaCargadaId;
  if (!confirm(`¿Mover ${animes.length} serie${animes.length > 1 ? "s" : ""} a «${dest.name}»? Se quitarán de esta lista. Podrás deshacerlo justo después.`)) return;
  moviendoSerie = true;
  if (selectEl) selectEl.disabled = true;
  const movidas = [], repetidas = [], fallos = [], sinQuitar = [];
  const fotos = new Map(animes.map((a) => [a, fotoSerie(a)])); // posición de origen para deshacer
  const filasDestino = new Map();
  try {
    const cat = leerCatalogoGuardado(dest.id) || GENEROS_BASE.slice();
    let catCambio = false;
    for (const a of animes) {
      toast(`Moviendo ${movidas.length + repetidas.length + fallos.length + 1} de ${animes.length}…`);
      const { posicion, ...serie } = fotos.get(a); // la posición es del origen, no del destino
      const r = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie, listaId: dest.id });
      if (r?.ok) { movidas.push(a); filasDestino.set(a, r.row); parseGeneros(a.genre).forEach((g) => { if (!cat.includes(g)) { cat.push(g); catCambio = true; } }); }
      else if (String(r?.error || "").includes("YA_EXISTE")) repetidas.push(a);
      else fallos.push(a);
    }
    if (catCambio) guardarCatalogoDe(dest.id, cat);
    for (const a of movidas) {
      const d = await enviarMensaje({ type: "DELETE_SERIE", row: a.row, title: a.title, url: a.url, listaId: origenId || undefined });
      if (!d?.ok) sinQuitar.push(a);
    }
    const quitadas = movidas.filter((a) => !sinQuitar.includes(a));
    const partes = [`${quitadas.length} movida${quitadas.length === 1 ? "" : "s"} a «${dest.name}»`];
    if (repetidas.length) partes.push(`${repetidas.length} ya estaba${repetidas.length === 1 ? "" : "n"} allí`);
    if (sinQuitar.length) partes.push(`${sinQuitar.length} copiada${sinQuitar.length === 1 ? "" : "s"} sin poder quitar`);
    if (fallos.length) partes.push(`${fallos.length} con error`);
    seleccionMover.clear();
    if (listaCargadaId === origenId) {
      // En Sheets el borrado ya no desplaza filas: basta quitarlas en memoria.
      const filasQuitadas = new Set(quitadas.map((a) => a.row));
      todosLosAnimes = todosLosAnimes.filter((x) => !filasQuitadas.has(x.row));
      render();
      guardarListaCache();
    }
    if (quitadas.length) {
      const lote = quitadas.map((a) => ({ foto: fotos.get(a), rowDestino: filasDestino.get(a) }));
      registrarDeshacer(partes.join(" · "), () => deshacerMoverVarias(lote, dest, origenId));
    } else toast(partes.join(" · "));
  } finally {
    moviendoSerie = false;
    if (selectEl) selectEl.disabled = false;
    pintarBarraMover();
  }
}

// Deshacer una eliminación: se vuelve a añadir la serie con todos sus datos
// en su posición original (índice/vecinos y fila si sigue libre).
async function deshacerEliminar(serieSnapshot) {
  const { listaId, ...serie } = serieSnapshot;
  const r = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie, listaId: listaId || undefined });
  if (!r?.ok) { toast(`No se pudo deshacer la eliminación: ${mensajeError(r?.error || "error desconocido")}`); return false; }
  if (listaCargadaId === listaId) await cargar();
  toast("Serie restaurada en su posición");
  return true;
}

// Deshacer un movimiento: primero vuelve a la lista de origen en su posición
// (si ya estaba allí, YA_EXISTE y se sigue) y después se quita del destino.
// Si lo segundo falla, la serie queda en ambas listas y se avisa.
async function deshacerMover(serie, dest, rowDestino, origenId) {
  if (!origenId) { toast("No se pudo deshacer el movimiento: no se sabe cuál es la lista de origen"); return false; }
  const a = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie, listaId: origenId });
  if (!a?.ok && !String(a?.error || "").includes("YA_EXISTE")) {
    toast(`No se pudo deshacer el movimiento: ${mensajeError(a?.error || "error desconocido")}`);
    return false;
  }
  const d = await enviarMensaje({ type: "DELETE_SERIE", row: rowDestino, title: serie.title, url: serie.url, listaId: dest.id });
  if (listaCargadaId === origenId) await cargar();
  if (!d?.ok) toast(`«${serie.title}» volvió a esta lista, pero no se pudo quitar de «${dest.name}»: puede estar duplicada en ambas listas`);
  else toast(`Movimiento deshecho: «${serie.title}» volvió a su posición`);
  return !!d?.ok;
}

// Deshacer mover varias: mismo orden seguro que el individual (primero
// vuelven todas al origen en su posición, luego se quitan del destino).
async function deshacerMoverVarias(lote, dest, origenId) {
  if (!origenId) { toast("No se pudo deshacer el movimiento: no se sabe cuál es la lista de origen"); return false; }
  const ordenado = lote.slice().sort((x, y) => (x.foto.posicion?.indice ?? 0) - (y.foto.posicion?.indice ?? 0));
  const vueltas = [], fallos = [], duplicadas = [];
  for (const item of ordenado) {
    const a = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie: item.foto, listaId: origenId });
    if (a?.ok || String(a?.error || "").includes("YA_EXISTE")) vueltas.push(item);
    else fallos.push(item);
  }
  for (const item of vueltas) {
    const d = await enviarMensaje({ type: "DELETE_SERIE", row: item.rowDestino, title: item.foto.title, url: item.foto.url, listaId: dest.id });
    if (!d?.ok) duplicadas.push(item);
  }
  if (listaCargadaId === origenId) await cargar();
  const partes = [`${vueltas.length - duplicadas.length} serie${vueltas.length - duplicadas.length === 1 ? "" : "s"} de vuelta en su posición`];
  if (duplicadas.length) partes.push(`${duplicadas.length} no se pudo${duplicadas.length === 1 ? "" : "n"} quitar de «${dest.name}» (puede${duplicadas.length === 1 ? "" : "n"} estar duplicada${duplicadas.length === 1 ? "" : "s"})`);
  if (fallos.length) partes.push(`${fallos.length} no se pudo${fallos.length === 1 ? "" : "n"} restaurar y sigue${fallos.length === 1 ? "" : "n"} en «${dest.name}»`);
  toast(partes.join(" · "), 5000);
  return !fallos.length && !duplicadas.length;
}

let moviendoSerie = false;
async function moverSerie(anime, dest, selectEl) {
  if (moviendoSerie) return false;
  const origenId = listaCargadaId;
  if (!confirm(`¿Mover «${anime.title}» a «${dest.name}»? Se quitará de esta lista. Podrás deshacerlo justo después.`)) return false;
  moviendoSerie = true;
  if (selectEl) selectEl.disabled = true;
  try {
    const foto = fotoSerie(anime);
    const { posicion, ...serie } = foto; // al destino va sin posición de origen
    const a = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie, listaId: dest.id });
    if (!a?.ok) { toast(String(a?.error || "").includes("YA_EXISTE") ? `Ya está en «${dest.name}»: no se mueve` : mensajeError(a?.error || "error desconocido")); return false; }
    // El género pasa al catálogo de la lista destino si aún no lo tiene
    try {
      const cat = leerCatalogoGuardado(dest.id) || GENEROS_BASE.slice();
      const nuevos = parseGeneros(anime.genre).filter((g) => !cat.includes(g));
      if (nuevos.length) guardarCatalogoDe(dest.id, cat.concat(nuevos));
    } catch (e) {}
    const d = await enviarMensaje({ type: "DELETE_SERIE", row: anime.row, title: anime.title, url: anime.url, listaId: origenId || undefined });
    if (!d?.ok) { toast("Se copió a «" + dest.name + "», pero no se pudo quitar de esta lista: " + mensajeError(d?.error || "error desconocido")); return false; }
    const rowDestino = a.row;
    if (listaCargadaId === origenId) {
      todosLosAnimes = todosLosAnimes.filter((x) => x.row !== anime.row);
      render();
      guardarListaCache();
    }
    registrarDeshacer(`Movida a «${dest.name}»: «${anime.title}»`, () => deshacerMover(foto, dest, rowDestino, origenId));
    return true;
  } finally {
    moviendoSerie = false;
    if (selectEl) selectEl.disabled = false;
  }
}

async function cambiarAListaGuardada(l, usarBtn) {
  if (cambiandoLista) return;
  cambiandoLista = true;
  usarBtn.disabled = true;
  const r = await enviarMensaje({ type: "SWITCH_LISTA", id: l.id });
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); usarBtn.disabled = false; cambiandoLista = false; return; }
  toast(`Viendo: ${r.name}`);
  setListasPanel(false);
  todosLosAnimes = [];
  await cargar();
  cambiandoLista = false;
  // Refresca también el formulario de "Herramientas" para que muestre la hoja activa
  $("configTools").innerHTML = "";
  $("configTools").append(crearFormConfig({ bienvenida: false }), crearBotonCuenta());
}

async function borrarListaGuardada(l) {
  if (l.tipo === "nube") return quitarListaNube(l);
  const aviso = l.tipo === "local"
    ? `¿Borrar la lista local «${l.name}»? Se eliminarán sus series de la extensión y no se puede deshacer. Si quieres conservarlas, exporta antes un .json.`
    : `¿Quitar «${l.name}» de tus listas guardadas? (no borra la hoja de Google, solo el acceso rápido)`;
  if (!confirm(aviso)) return;
  const r = await enviarMensaje({ type: "DELETE_LISTA", id: l.id });
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
  try { localStorage.removeItem(claveCatalogoDe(l.id)); } catch (e) {}
  if (r.eraActiva || l.activa) {
    todosLosAnimes = [];
    listaCargadaId = null;
    seleccionMover.clear();
    try { localStorage.removeItem("listaCache"); } catch (e) {}
    await cargar();
  }
  cargarListasPanel();
}

// --- Listas locales: exportar / importar .json --------------------------------------
function descargarJson(nombreArchivo, objeto) {
  const blob = new Blob([JSON.stringify(objeto, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: nombreArchivo });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportarLista(l, btn) {
  btn.disabled = true;
  let datos;
  {
    // Siempre por la API: la hoja activa también incluye grupos y datos
    // frescos; si hay datos corruptos, error en vez de un archivo vacío.
    const r = await enviarMensaje({ type: (l.tipo === "local" || l.tipo === "nube") ? "EXPORT_LISTA_LOCAL" : "EXPORT_LISTA", id: l.id });
    if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); btn.disabled = false; return; }
    datos = r.datos;
  }
  const generos = l.activa ? catalogo : (leerCatalogoGuardado(l.id) || GENEROS_BASE);
  const archivo = (l.name.replace(/[\\/:*?"<>|]+/g, "").trim() || "lista") + ".json";
  descargarJson(archivo, { app: "AnimeAV1 Tracker", formato: 1, exportado: new Date().toISOString(), nombre: datos.nombre, generos, series: datos.series });
  toast("Lista exportada");
  btn.disabled = false;
}

const listaLocalNombreEl = $("listaLocalNombre");
const listaLocalStatusEl = $("listaLocalStatus");
const listaLocalArchivoEl = $("listaLocalArchivo");

async function crearListaLocal() {
  const name = listaLocalNombreEl.value.trim();
  if (!name) { listaLocalStatusEl.textContent = "Ponle un nombre a la lista."; return; }
  const res = await enviarMensaje({ type: "ADD_LISTA_LOCAL", name });
  if (!res?.ok) { listaLocalStatusEl.textContent = mensajeError(res?.error || "error desconocido"); return; }
  listaLocalNombreEl.value = "";
  listaLocalStatusEl.textContent = `Lista local creada: ${res.name}. Pulsa «Usar» para abrirla.`;
  toast("Lista local creada");
  cargarListasPanel();
}

const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
const IMPORT_MAX_SERIES = 5000;
async function leerArchivoImportacion(archivo) {
  if (archivo.size > IMPORT_MAX_BYTES) throw new Error("JSON_DEMASIADO_GRANDE");
  let datos;
  try { datos = JSON.parse(await archivo.text()); } catch (e) { throw new Error("JSON_INVALIDO"); }
  const series = Array.isArray(datos) ? datos : datos?.series;
  if (!Array.isArray(series)) throw new Error("JSON_INVALIDO");
  if (series.length > IMPORT_MAX_SERIES) throw new Error("JSON_DEMASIADO_GRANDE");
  return datos;
}
async function importarListaLocal(archivo) {
  listaLocalStatusEl.textContent = "Leyendo archivo…";
  let datos;
  try { datos = await leerArchivoImportacion(archivo); }
  catch (e) { listaLocalStatusEl.textContent = mensajeError(e.message); return; }
  const series = Array.isArray(datos) ? datos : datos?.series;
  const analisis = analizarImportacion(datos, []);
  const name = listaLocalNombreEl.value.trim() || String(datos?.nombre || "").trim() || archivo.name.replace(/\.json$/i, "");
  if (!confirm(`Crear la lista «${name}» importando:\n\n· ${analisis.nuevas.length} serie(s)/grupo(s) válida(s)\n· ${analisis.existentes} duplicada(s) en el archivo se saltarán\n· ${analisis.invalidas} inválida(s) se saltarán` +
      (analisis.gruposFaltantes ? `\n· ${analisis.gruposFaltantes} serie(s) apuntan a un grupo que no viene en el archivo` : ""))) {
    listaLocalStatusEl.textContent = "Importación cancelada: no se ha creado nada.";
    return;
  }
  const res = await enviarMensaje({ type: "ADD_LISTA_LOCAL", name, series });
  if (!res?.ok) { listaLocalStatusEl.textContent = mensajeError(res?.error || "error desconocido"); return; }
  // Catálogo de géneros de la lista nueva: los del archivo y los que usan sus series
  const delArchivo = Array.isArray(datos?.generos) ? datos.generos.map((g) => String(g).replace(/,/g, " ").trim()).filter(Boolean) : [];
  const enUso = series.flatMap((x) => parseGeneros(x?.genre));
  const generos = unico([...delArchivo, ...enUso]);
  if (generos.length) guardarCatalogoDe(res.id, generos);
  listaLocalNombreEl.value = "";
  listaLocalStatusEl.textContent = `Importada: ${res.name} (${res.series ?? res.total} series, ${res.grupos || 0} grupos, ${res.duplicadas || 0} duplicadas y ${res.invalidas || 0} inválidas saltadas). Pulsa «Usar» para abrirla.`;
  toast("Lista importada");
  cargarListasPanel();
}

// Analiza un .json exportado contra las series que ya hay: separa las nuevas
// de las que ya existen (por URL o título normalizados, también repetidas
// dentro del propio archivo) y de las inválidas (sin título). No escribe nada.
function anilistIdDe(x) {
  const directo = Number(x?.anilistId ?? x?.idAniList ?? x?.anilist_id);
  if (Number.isInteger(directo) && directo > 0) return directo;
  const m = String(x?.url || x?.siteUrl || "").match(/anilist\.co\/anime\/(\d+)/i);
  return m ? Number(m[1]) : null;
}
function analizarImportacion(datos, existentes = todosLosAnimes) {
  const series = Array.isArray(datos) ? datos : (Array.isArray(datos?.series) ? datos.series : null);
  const nuevas = [];
  let yaExistentes = 0, invalidas = 0, grupos = 0;
  if (!series) return { nuevas, existentes: 0, invalidas: 0, grupos: 0, gruposFaltantes: 0 };
  const urls = new Set(), titulos = new Set(), anilist = new Set(), nombresGrupo = new Set();
  for (const a of Array.isArray(existentes) ? existentes : []) {
    if (!a) continue;
    if (a.isGroup) { nombresGrupo.add(normalizarTituloSerie(a.title)); continue; }
    const u = normalizarUrlSerie(a.url); if (u) urls.add(u);
    const t = normalizarTituloSerie(a.title); if (t) titulos.add(t);
    const id = anilistIdDe(a); if (id) anilist.add(id);
  }
  const gruposEnArchivo = new Set(series.filter((x) => x?.isGroup).map((x) => normalizarTituloSerie(x.title)));
  let gruposFaltantes = 0;
  const ordenadas = [...series].sort((a, b) => Number(!!b?.isGroup) - Number(!!a?.isGroup));
  for (const x of ordenadas) {
    const title = typeof x?.title === "string" ? x.title.trim() : "";
    if (!x || typeof x !== "object" || Array.isArray(x) || !title || title.length > 5000) { invalidas++; continue; }
    const camposTexto = ["url", "siteUrl", "genre", "status", "cover", "lastEpisodeUrl", "group"];
    if (camposTexto.some((c) => x[c] !== undefined && x[c] !== null && typeof x[c] !== "string")) { invalidas++; continue; }
    if (String(x.url || "").length > 2000 || String(x.cover || "").length > 2000 || String(x.genre || "").length > 300) { invalidas++; continue; }
    if (x.url && !String(x.url).startsWith("group:") && !urlSegura(x.url)) { invalidas++; continue; }
    if (x.cover && !urlSegura(x.cover)) { invalidas++; continue; }
    if (x.isGroup) {
      const t = normalizarTituloSerie(title);
      if (nombresGrupo.has(t)) { yaExistentes++; continue; }
      nombresGrupo.add(t);
      grupos++;
      nuevas.push(x);
      continue;
    }
    const u = normalizarUrlSerie(x.url || x.siteUrl), t = normalizarTituloSerie(title), id = anilistIdDe(x);
    if ((id && anilist.has(id)) || (u && urls.has(u)) || (t && titulos.has(t))) { yaExistentes++; continue; }
    if (u) urls.add(u);
    if (t) titulos.add(t);
    if (id) anilist.add(id);
    if (x.group && !nombresGrupo.has(normalizarTituloSerie(x.group)) && !gruposEnArchivo.has(normalizarTituloSerie(x.group))) gruposFaltantes++;
    nuevas.push(x);
  }
  return { nuevas, existentes: yaExistentes, invalidas, grupos, gruposFaltantes };
}

// Importa un .json en la lista activa añadiendo solo las series nuevas, una a
// una. Nunca borra ni sustituye: lo que ya está se salta.
let importandoEnActiva = false;
async function importarEnActiva(archivo) {
  if (importandoEnActiva) return;
  importandoEnActiva = true;
  const btn = $("importarActivaBtn");
  if (btn) btn.disabled = true;
  try {
    listaLocalStatusEl.textContent = "Leyendo archivo…";
    let datos;
    try { datos = await leerArchivoImportacion(archivo); }
    catch (e) { listaLocalStatusEl.textContent = mensajeError(e.message); return; }
    const listaIdDestino = listaCargadaId;
    if (!listaIdDestino) { listaLocalStatusEl.textContent = "Abre primero la lista destino."; return; }
    const analisis = analizarImportacion(datos, todosLosAnimes);
    const activa = listasCache.find((l) => l.id === listaIdDestino);
    const destino = activa ? `«${activa.name}»` : "la lista activa";
    if (!confirm(`Importar en ${destino}:\n\n· ${analisis.nuevas.length} serie(s)/grupo(s) nueva(s) se añadirán (${analisis.grupos} grupo(s))\n· ${analisis.existentes} ya existente(s) o duplicada(s) se saltarán\n· ${analisis.invalidas} inválida(s) se saltarán` +
        (analisis.gruposFaltantes ? `\n· ${analisis.gruposFaltantes} serie(s) apuntan a un grupo que no existe` : "") +
        `\n\nNo se borrará nada de la lista.`)) {
      listaLocalStatusEl.textContent = "Importación cancelada: no se ha añadido nada.";
      return;
    }
    let anadidas = 0, saltadas = analisis.existentes, errores = 0, avisos = 0;
    for (let i = 0; i < analisis.nuevas.length; i++) {
      listaLocalStatusEl.textContent = `Importando ${i + 1} de ${analisis.nuevas.length}…`;
      const x = analisis.nuevas[i];
      const serie = { title: String(x.title).trim(), url: x.url, siteUrl: x.siteUrl, anilistId: x.anilistId, score: x.score, status: x.status, genre: x.genre, cover: x.cover, lastEpisodeUrl: x.lastEpisodeUrl, group: x.group, isGroup: x.isGroup, groupId: x.groupId };
      const r = await enviarMensaje({ type: "ADD_SERIE_COMPLETA", serie, listaId: listaIdDestino });
      if (r?.ok) { anadidas++; avisos += (r.avisos || []).length; }
      else if (String(r?.error || "").includes("YA_EXISTE")) saltadas++;
      else errores++;
    }
    if (listaCargadaId === listaIdDestino) await cargar();
    const resumen = `Importación terminada en ${destino}: ${anadidas} añadida(s), ${saltadas} ya existente(s) saltada(s), ${analisis.invalidas} inválida(s) saltada(s)`
      + (errores ? `, ${errores} con error` : "")
      + (avisos ? `, ${avisos} aviso(s) de campos que ese formato no puede guardar` : "") + ".";
    listaLocalStatusEl.textContent = resumen;
    toast(resumen, 4500);
  } finally {
    importandoEnActiva = false;
    if (btn) btn.disabled = false;
  }
}

$("listaLocalCrearBtn").addEventListener("click", crearListaLocal);
listaLocalNombreEl.addEventListener("keydown", (e) => { if (e.key === "Enter") crearListaLocal(); });
$("listaLocalImportarBtn").addEventListener("click", () => listaLocalArchivoEl.click());
listaLocalArchivoEl.addEventListener("change", () => {
  const archivo = listaLocalArchivoEl.files[0];
  listaLocalArchivoEl.value = ""; // permite volver a elegir el mismo archivo
  if (archivo) importarListaLocal(archivo);
});
const importarActivaArchivoEl = $("importarActivaArchivo");
$("importarActivaBtn").addEventListener("click", () => importarActivaArchivoEl.click());
importarActivaArchivoEl.addEventListener("change", () => {
  const archivo = importarActivaArchivoEl.files[0];
  importarActivaArchivoEl.value = ""; // permite volver a elegir el mismo archivo
  if (archivo) importarEnActiva(archivo);
});

const menusListaAbiertos = new Set(); // ids de listas con el menú del engranaje desplegado
const SVG_ENGRANAJE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m19.4 15 .1.1-1.8 3.1-.2-.1a3 3 0 0 1-3.3.2l-.1-.1a3 3 0 0 0-4.2 0l-.1.1a3 3 0 0 1-3.3-.2l-.2.1-1.8-3.1.1-.1a3 3 0 0 0 .3-3.3v-.2a3 3 0 0 0-.3-3.3l-.1-.1 1.8-3.1.2.1a3 3 0 0 1 3.3-.2l.1.1a3 3 0 0 0 4.2 0l.1-.1a3 3 0 0 1 3.3.2l.2-.1 1.8 3.1-.1.1a3 3 0 0 0-.3 3.3v.2a3 3 0 0 0 .3 3.3Z"/></svg>';

async function cargarListasPanel() {
  listasContenidoEl.innerHTML = "";
  refrescarCabeceraListas();
  const res = await enviarMensaje({ type: "GET_LISTAS" });
  const listas = ordenarListas(res?.listas || []);
  if (listas.length === 0) {
    listasContenidoEl.append(el("p", { className: "vacio-listas", textContent: "Todavía no has guardado ninguna lista." }));
    return;
  }
  listas.forEach((l, idx) => {
    const subir = el("button", { className: "btn-mini mover-orden", type: "button", textContent: "▲ Subir", title: "Subir en el selector", ariaLabel: "Subir", disabled: idx === 0 });
    const bajar = el("button", { className: "btn-mini mover-orden", type: "button", textContent: "▼ Bajar", title: "Bajar en el selector", ariaLabel: "Bajar", disabled: idx === listas.length - 1 });
    subir.addEventListener("click", () => { moverOrdenLista(listas, l.id, -1); cargarListasPanel(); });
    bajar.addEventListener("click", () => { moverOrdenLista(listas, l.id, 1); cargarListasPanel(); });
    const usarBtn = el("button", { className: "btn-mini", type: "button", textContent: l.activa ? "En uso" : "Usar", disabled: l.activa });
    usarBtn.addEventListener("click", () => cambiarAListaGuardada(l, usarBtn));
    const exportarBtn = el("button", { className: "btn-mini", type: "button", textContent: "Exportar", title: "Guardar esta lista en un archivo .json" });
    exportarBtn.addEventListener("click", () => exportarLista(l, exportarBtn));
    const renombrarBtn = el("button", { className: "btn-mini", type: "button", textContent: "✎ Nombre", title: "Cambiar el nombre de la lista", ariaLabel: "Cambiar el nombre de la lista" });
    renombrarBtn.addEventListener("click", async () => {
      const nuevo = prompt("Nuevo nombre de la lista", l.name);
      if (nuevo === null || !nuevo.trim() || nuevo.trim() === l.name) return;
      const r = await enviarMensaje({ type: "RENAME_LISTA", id: l.id, name: nuevo });
      if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
      toast("Nombre cambiado");
      cargarListasPanel();
      if (typeof cargarFuentes === "function") cargarFuentes(); // los nombres de lista también salen en Otras páginas fuente
      if (l.activa) { configActual = (await enviarMensaje({ type: "GET_CONFIG" }))?.config || configActual; $("configTools").innerHTML = ""; $("configTools").append(crearFormConfig({ bienvenida: false }), crearBotonCuenta()); }
    });
    const borrarBtn = el("button", { className: "btn-mini peligro", type: "button", textContent: l.tipo === "local" ? "Borrar" : "Quitar" });
    borrarBtn.addEventListener("click", () => borrarListaGuardada(l));
    // Lista de Sheets o local → subir una copia a la nube; lista de la nube propia → compartir
    let nubeBtn = null, cajaCompartir = null, enlaceBtn = null, cajaEnlace = null;
    if (l.tipo === "nube") {
      if (l.rol === "propietario") {
        nubeBtn = el("button", { className: "btn-mini", type: "button", textContent: "Compartir", title: "Dar acceso a otras cuentas de Google" });
        cajaCompartir = el("div", { className: "nube-compartir", hidden: true });
        nubeBtn.addEventListener("click", () => { if (cajaCompartir.hidden) abrirCompartir(l, cajaCompartir); else cajaCompartir.hidden = true; });
        enlaceBtn = el("button", { className: "btn-mini", type: "button", textContent: "🌐 Enlace público", title: "Generar un enlace de solo lectura para enseñar la lista sin que el otro tenga cuenta" });
        cajaEnlace = el("div", { className: "nube-compartir", hidden: true });
        enlaceBtn.addEventListener("click", () => { if (cajaEnlace.hidden) abrirEnlacePublico(l, cajaEnlace); else cajaEnlace.hidden = true; });
      }
    } else {
      nubeBtn = el("button", { className: "btn-mini", type: "button", textContent: "A la nube", title: "Subir una copia de esta lista a la nube (la original no cambia)" });
      nubeBtn.addEventListener("click", () => subirListaANube(l, nubeBtn));
    }
    const etiquetaNube = l.tipo !== "nube" ? null : el("span", { className: "etiqueta-local", textContent: l.rol === "propietario" ? "Nube" : (l.rol === "lectura" ? "Nube · solo lectura" : "Nube · compartida") });
    // v1.8: cada lista tiene un solo origen (local, hoja o nube); ya no
    // se sincronizan entre sí. Convertir = copiar («A la nube» crea una
    // lista nueva y la original no cambia).
    const etiquetaOrigen = el("span", { className: "etiqueta-local", textContent: l.tipo === "nube" ? "☁ Nube" : l.tipo === "local" ? "📱 Local" : "📄 Hoja de Google" });
    const fijada = listasFijadas().includes(l.id);
    const fijarBtn = el("button", { className: "btn-mini btn-fijar", type: "button", textContent: fijada ? "📌 Fijada" : "📌 Fijar", title: fijada ? "Quitar de la barra de listas" : "Fijar en la barra de listas (si fijas alguna, solo se muestran las fijadas)", ariaLabel: fijada ? "Quitar acceso directo" : "Fijar acceso directo" });
    fijarBtn.setAttribute("aria-pressed", String(fijada));
    fijarBtn.addEventListener("click", () => { alternarListaFijada(l.id); cargarListasPanel(); });
    let conflictosBtn = null;
    if (l.tipo === "nube" && l.conflictosNube > 0) {
      conflictosBtn = el("button", { className: "btn-mini", type: "button", textContent: `⚠ Conflictos (${l.conflictosNube})`, title: "Descargar las versiones que perdieron en un conflicto de sincronización" });
      conflictosBtn.addEventListener("click", async () => {
        const r = await enviarMensaje({ type: "GET_CONFLICTOS_NUBE", id: l.id });
        if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
        descargarJson("conflictos-" + (l.name.replace(/[\\/:*?"<>|]+/g, "").trim() || "lista") + ".json",
          { app: "AnimeAV1 Tracker", formato: 1, exportado: new Date().toISOString(), nombre: r.nombre, pendientes: r.pendientes, conflictos: r.conflictos, remotosSaltados: r.remotosSaltados });
        toast("Conflictos descargados");
      });
    }
    const menu = el("div", { className: "lista-menu", hidden: !menusListaAbiertos.has(l.id) },
      subir, bajar, renombrarBtn, fijarBtn, nubeBtn, enlaceBtn, conflictosBtn, (l.tipo === "local" || l.tipo === "nube" || l.activa) ? exportarBtn : null);
    const engranaje = el("button", { className: "icon-btn btn-engranaje", type: "button", title: "Más opciones de la lista", ariaLabel: "Más opciones de la lista" });
    engranaje.innerHTML = SVG_ENGRANAJE;
    engranaje.setAttribute("aria-expanded", String(!menu.hidden));
    engranaje.addEventListener("click", () => {
      menu.hidden = !menu.hidden;
      if (menu.hidden) menusListaAbiertos.delete(l.id); else menusListaAbiertos.add(l.id);
      engranaje.setAttribute("aria-expanded", String(!menu.hidden));
    });
    listasContenidoEl.append(el("div", { className: "lista-bloque" },
      el("div", { className: "lista-item" },
        el("div", { className: "lista-info" },
          el("span", { className: "nombre", textContent: l.name }),
          el("div", { className: "lista-etiquetas" },
            etiquetaOrigen,
            etiquetaNube,
            l.corrupto ? el("span", { className: "etiqueta-local", textContent: "⚠ Datos dañados" }) : null,
            l.pendientesNube ? el("span", { className: "etiqueta-local", textContent: `${l.pendientesNube} sin enviar` }) : null,
            l.conflictosNube ? el("span", { className: "etiqueta-local", textContent: `${l.conflictosNube} conflicto(s)` }) : null,
            l.activa ? el("span", { className: "etiqueta-activa", textContent: "Activa" }) : null)),
        el("div", { className: "lista-acciones" }, usarBtn, borrarBtn, engranaje)),
      menu,
      cajaCompartir,
      cajaEnlace));
  });
}

async function guardarListaNueva() {
  const name = listaNombreEl.value.trim();
  const url = listaUrlEl.value.trim();
  if (!name) { listaStatusEl.textContent = "Ponle un nombre a la lista."; return; }
  if (!url) { listaStatusEl.textContent = "Pega el enlace de la hoja."; return; }
  listaGuardarBtnEl.disabled = true;
  listaStatusEl.textContent = "Comprobando acceso…";
  const res = await enviarMensaje({ type: "ADD_LISTA", name, url });
  listaGuardarBtnEl.disabled = false;
  if (!res?.ok) { listaStatusEl.textContent = mensajeError(res?.error || "error desconocido"); return; }
  listaStatusEl.textContent = `Guardada: ${res.name}`;
  listaNombreEl.value = ""; listaUrlEl.value = "";
  toast("Lista guardada");
  cargarListasPanel();
}
listaGuardarBtnEl.addEventListener("click", guardarListaNueva);
[listaNombreEl, listaUrlEl].forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") guardarListaNueva(); }));


// --- Listas en la nube (Cloudflare D1) -----------------------------------------------
const nubeSesionEl = $("nubeSesion");
const nubeAccionesEl = $("nubeAcciones");
const nubeNombreEl = $("nubeNombre");
const nubeStatusEl = $("nubeStatus");
const nubeListasEl = $("nubeListas");

// Aviso sobre la última sincronización al abrir una lista de la nube (la lista se muestra igualmente)
// Resultado de la sincronización que se lanzó al abrir la lista (la lista ya se ha enseñado con lo guardado):
// si llegaron cambios de otros dispositivos se repinta, y si falló se avisa.
async function esperarSyncNube(id) {
  const r = await enviarMensaje({ type: "NUBE_ESPERAR_SYNC", id });
  if (!r?.ok || !r.nube) return;
  avisoNube(r.nube);
  if (r.nube.ok && r.nube.conflictos > 0)
    toastAccion("Conflicto de sincronización: otro dispositivo guardó antes. Tu versión queda guardada.", "Descargar conflictos", async () => {
      const c = await enviarMensaje({ type: "GET_CONFLICTOS_NUBE", id });
      if (c?.ok) descargarJson("conflictos.json", { app: "AnimeAV1 Tracker", formato: 1, exportado: new Date().toISOString(), nombre: c.nombre, pendientes: c.pendientes, conflictos: c.conflictos, remotosSaltados: c.remotosSaltados });
    }, 8000);
  if (r.nube.ok && (r.nube.cambios > 0 || r.nube.conflictos > 0) && configActual?.listaId === id) cargar({ sinSync: true });
}

// Cambios de otros dispositivos: se miran al volver a la ventana y cada 30 s mientras está a la vista
let ultimoRefrescoNube = 0;
async function refrescarNubeSiToca(alVolver) {
  if (document.visibilityState !== "visible" || configActual?.tipo !== "nube" || !configActual.listaId) return;
  if (Date.now() - ultimoRefrescoNube < (alVolver ? 4000 : 25000)) return;
  const a = document.activeElement;
  if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return; // no molestar mientras se escribe
  if (seleccionMover.size) return;                              // ni en mitad de mover series
  ultimoRefrescoNube = Date.now();
  const id = configActual.listaId;
  const r = await enviarMensaje({ type: "NUBE_SINCRONIZAR", id });
  if (r?.ok && r.cambios > 0 && configActual?.listaId === id) cargar({ sinSync: true });
}
document.addEventListener("visibilitychange", () => refrescarNubeSiToca(true));
window.addEventListener("focus", () => refrescarNubeSiToca(true));
setInterval(() => refrescarNubeSiToca(false), 30000);

function avisoNube(n) {
  if (!n || n.ok) return;
  const e = String(n.error || "");
  if (/NUBE_SESION_CADUCADA/.test(e)) {
    mostrarSync("Sesión de la nube caducada: mostrando lo guardado en este dispositivo.", { texto: "Iniciar sesión", accion: () => setListasPanel(true) });
  } else if (/NUBE_LISTA_NO_EXISTE/.test(e)) {
    mostrarSync("Esta lista ya no existe en la nube (la borraron o dejó de estar compartida contigo). Lo que tienes guardado aquí sigue en este dispositivo.", { texto: "Quitar de este dispositivo", accion: () => quitarListaDeEsteDispositivo(n.id) });
  } else if (/NUBE_SIN_CONEXION/.test(e)) {
    mostrarSync("Sin conexión: tus cambios se enviarán a la nube cuando vuelva internet.", { texto: "Reintentar", accion: cargar });
  } else {
    mostrarSync("No se pudo sincronizar con la nube: " + mensajeError(e), { texto: "Reintentar", accion: cargar });
  }
}

// Si el error es de sesión, enseña el botón de Google; en cualquier caso muestra el mensaje
function errorNube(r, destino) {
  const e = String(r?.error || "error desconocido");
  const msg = mensajeError(e);
  if (destino) destino.textContent = msg; else toast(msg);
  if (/NUBE_SESION_CADUCADA/.test(e)) cargarNubePanel();
}

async function cargarNubePanel() {
  nubeStatusEl.textContent = "";
  nubeListasEl.innerHTML = "";
  nubeSesionEl.innerHTML = "";
  const est = await enviarMensaje({ type: "NUBE_ESTADO" });
  if (!est?.sesion) {
    nubeAccionesEl.hidden = true;
    const cont = el("div", { className: "nube-boton-google" });
    // La sesión de la lista (Sheets) y la de listas en la nube (D1) son
    // autorizaciones distintas: si la lista ya sincroniza, no se dice
    // «inicia sesión» como si no hubiera ninguna.
    const listaConSesion = !["sin-sesion", "cargando", "error"].includes(estadoSyncBase);
    nubeSesionEl.append(el("p", { className: "nube-ayuda", textContent: listaConSesion
      ? "Tu lista ya está sincronizada con tu cuenta. Para ver y usar además las listas en la nube, autoriza ese acceso con Google:"
      : "Inicia sesión con Google para usar las listas en la nube." }), cont);
    window.PWA_NUBE.renderBoton(
      cont,
      () => { toast("Sesión iniciada"); cargarNubePanel(); cargarListasPanel(); },
      (e) => { nubeStatusEl.textContent = mensajeError(e?.message || e); }
    );
    return;
  }
  const salir = el("button", { className: "btn-mini", type: "button", textContent: "Cerrar sesión" });
  salir.addEventListener("click", async () => { await enviarMensaje({ type: "NUBE_CERRAR_SESION" }); cargarNubePanel(); });
  nubeSesionEl.append(el("div", { className: "lista-item" }, el("span", { className: "nombre", textContent: "Sesión: " + est.sesion.email }), salir));
  nubeAccionesEl.hidden = false;
  listarNube();
}

async function listarNube() {
  nubeListasEl.innerHTML = "";
  const r = await enviarMensaje({ type: "NUBE_LISTAR" });
  if (!r?.ok) { errorNube(r, nubeStatusEl); return; }
  if (!r.listas.length) {
    nubeListasEl.append(el("p", { className: "vacio-listas", textContent: "Todavía no tienes listas en la nube." }));
    return;
  }
  r.listas.forEach((l) => {
    const rol = l.rol === "propietario" ? "" : (l.rol === "lectura" ? " · compartida, solo lectura" : " · compartida contigo");
    let accion;
    if (l.enDispositivo) accion = el("span", { className: "etiqueta-activa", textContent: "En este dispositivo" });
    else {
      accion = el("button", { className: "btn-mini", type: "button", textContent: "Añadir a este dispositivo" });
      accion.addEventListener("click", async () => {
        accion.disabled = true;
        const a = await enviarMensaje({ type: "NUBE_ANADIR", id: l.id });
        if (!a?.ok) { accion.disabled = false; errorNube(a); return; }
        toast(`«${a.name}» añadida (${a.total} series)`);
        cargarListasPanel(); listarNube();
      });
    }
    nubeListasEl.append(el("div", { className: "lista-item" },
      el("div", { className: "lista-info" }, el("span", { className: "nombre", textContent: l.nombre + rol })),
      el("div", { className: "lista-acciones" }, accion)));
  });
}

$("nubeCrearBtn").addEventListener("click", async () => {
  const name = nubeNombreEl.value.trim();
  if (!name) { nubeStatusEl.textContent = "Ponle un nombre a la lista."; return; }
  $("nubeCrearBtn").disabled = true;
  const r = await enviarMensaje({ type: "NUBE_CREAR", name });
  $("nubeCrearBtn").disabled = false;
  if (!r?.ok) { errorNube(r, nubeStatusEl); return; }
  nubeNombreEl.value = "";
  nubeStatusEl.textContent = `Creada: ${r.name}`;
  toast("Lista creada en la nube");
  cargarListasPanel(); listarNube();
});
nubeNombreEl.addEventListener("keydown", (e) => { if (e.key === "Enter") $("nubeCrearBtn").click(); });

// v1.8: aviso único tras desvincular automáticamente las listas que
// estaban sincronizadas Hoja↔Nube. Ninguna copia se ha borrado.
let avisoIndependientesMostrado = false;
function avisoListasIndependientes() {
  if (avisoIndependientesMostrado) return;
  let nombres = null;
  try { nombres = JSON.parse(localStorage.getItem("avisoListasIndependientes180") || "null"); } catch (e) {}
  if (!Array.isArray(nombres) || !nombres.length) return;
  avisoIndependientesMostrado = true;
  try { localStorage.removeItem("avisoListasIndependientes180"); } catch (e) {}
  toast(`Tus listas ${nombres.map((n) => `«${n}»`).join(" y ")} ya no se sincronizan entre hoja y nube: cada una vive solo en su origen y la otra copia sigue intacta donde estaba, como lista separada. Actualiza la app también en tus otros dispositivos para que no vuelvan a sincronizarlas.`, 9000);
}

async function subirListaANube(l, btn) {
  if (!confirm(`¿Subir una copia de «${l.name}» a la nube? La lista original no se modifica. Después podrás usarla desde otros dispositivos y compartirla.`)) return;
  btn.disabled = true;
  toast("Subiendo…");
  const r = await enviarMensaje({ type: "NUBE_SUBIR", id: l.id });
  btn.disabled = false;
  if (!r?.ok) { errorNube(r); return; }
  toast(r.error
    ? `Copia creada (${r.total} series), pero no se pudo enviar todo: ${mensajeError(r.error)}`
    : `Copia en la nube creada (${r.total} series)`);
  // v1.8: la copia es una lista independiente; la original no se toca.
  cargarListasPanel(); cargarNubePanel();
}

// Quitar una lista de la nube de ESTE dispositivo; si eres el propietario, opcionalmente borrarla para todos
// Quita del dispositivo una lista de la nube que ya no existe allí (sin preguntar por borrarla de la nube)
async function quitarListaDeEsteDispositivo(id) {
  if (!confirm("¿Quitar esta lista de este dispositivo?\nYa no existe en la nube, así que las series que tengas guardadas solo aquí se perderán. Si quieres conservarlas, exporta antes un .json desde Tus listas.")) return;
  let r = await enviarMensaje({ type: "DELETE_LISTA", id });
  if (!r?.ok && String(r?.error || "").startsWith("NUBE_PENDIENTES")) {
    const n = String(r.error).split(":")[1] || "algunos";
    if (!confirm(`Hay ${n} cambio(s) sin enviar que se perderán de este dispositivo. ¿Quitarla de todos modos?`)) return;
    r = await enviarMensaje({ type: "DELETE_LISTA", id, forzarPendientes: true });
  }
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
  try { localStorage.removeItem(claveCatalogoDe(id)); } catch (e) {}
  toast("Lista quitada de este dispositivo");
  if (r.eraActiva) { todosLosAnimes = []; listaCargadaId = null; try { localStorage.removeItem("listaCache"); } catch (e) {} }
  cargar();
}

async function quitarListaNube(l) {
  if (!confirm(`¿Quitar «${l.name}» de este dispositivo? Sus series siguen en la nube y podrás volver a añadirla.`)) return;
  let borrarRemota = false;
  if (l.rol === "propietario") {
    borrarRemota = confirm(`¿Borrarla también de la nube?\nSe eliminará para todas las cuentas con las que la compartas y no se puede deshacer.\n\nAceptar = borrar de la nube · Cancelar = solo quitarla de este dispositivo`);
  }
  // Primero enviar lo pendiente; si no se puede, confirmación específica
  // antes de perderlo (y antes de borrar la lista remota).
  const sinc = await enviarMensaje({ type: "NUBE_SINCRONIZAR", id: l.id });
  let forzarPendientes = false;
  if (!sinc?.ok) {
    if (!confirm(`No se pudieron enviar los cambios pendientes (${mensajeError(sinc?.error || "error desconocido")}).\n\nSi continúas, esos cambios se perderán de este dispositivo${borrarRemota ? " y la lista se borrará de la nube" : ""}. ¿Continuar de todos modos?`)) return;
    forzarPendientes = true;
  }
  if (borrarRemota) {
    const b = await enviarMensaje({ type: "NUBE_BORRAR", id: l.id });
    if (!b?.ok) { errorNube(b); return; }
  }
  let r = await enviarMensaje({ type: "DELETE_LISTA", id: l.id, forzarPendientes });
  if (!r?.ok && String(r?.error || "").startsWith("NUBE_PENDIENTES")) {
    const n = String(r.error).split(":")[1] || "algunos";
    if (!confirm(`Quedan ${n} cambio(s) sin enviar que se perderán de este dispositivo. ¿Quitarla de todos modos?`)) return;
    r = await enviarMensaje({ type: "DELETE_LISTA", id: l.id, forzarPendientes: true });
  }
  if (!r?.ok) { toast(mensajeError(r?.error || "error desconocido")); return; }
  try { localStorage.removeItem(claveCatalogoDe(l.id)); } catch (e) {}
  if (r.eraActiva || l.activa) {
    todosLosAnimes = [];
    listaCargadaId = null;
    seleccionMover.clear();
    try { localStorage.removeItem("listaCache"); } catch (e) {}
    await cargar();
  }
  cargarListasPanel(); listarNube();
}

async function abrirCompartir(l, caja) {
  caja.hidden = false;
  caja.innerHTML = "";
  caja.append(el("p", { className: "nube-ayuda", textContent: "Comparte esta lista con otras cuentas de Google. La otra persona entra con ese email en «Listas en la nube» y la añade a su dispositivo." }));
  const r = await enviarMensaje({ type: "NUBE_MIEMBROS", id: l.id });
  if (!r?.ok) { caja.append(el("div", { className: "estado-txt", textContent: mensajeError(r?.error || "error desconocido") })); return; }
  r.miembros.forEach((m) => {
    const quitar = el("button", { className: "btn-mini peligro", type: "button", textContent: "Quitar acceso" });
    quitar.addEventListener("click", async () => {
      quitar.disabled = true;
      const q = await enviarMensaje({ type: "NUBE_QUITAR_MIEMBRO", id: l.id, email: m.email });
      if (!q?.ok) { quitar.disabled = false; errorNube(q); return; }
      abrirCompartir(l, caja);
    });
    caja.append(el("div", { className: "lista-item" },
      el("div", { className: "lista-info" },
        el("span", { className: "nombre", textContent: m.email }),
        el("div", { className: "lista-etiquetas" }, el("span", { className: "etiqueta-local", textContent: m.rol === "lectura" ? "Solo lectura" : "Puede editar" }))),
      el("div", { className: "lista-acciones" }, quitar)));
  });
  const email = el("input", { type: "email", placeholder: "email@gmail.com", ariaLabel: "Email de la cuenta de Google" });
  const rol = el("select", { ariaLabel: "Permisos" },
    el("option", { value: "edicion", textContent: "Puede editar" }),
    el("option", { value: "lectura", textContent: "Solo lectura" }));
  const anadir = el("button", { className: "btn", type: "button", textContent: "Compartir" });
  const estado = el("div", { className: "estado-txt" });
  anadir.addEventListener("click", async () => {
    const e = email.value.trim();
    if (!e) { estado.textContent = "Escribe un email."; return; }
    anadir.disabled = true;
    const a = await enviarMensaje({ type: "NUBE_COMPARTIR", id: l.id, email: e, rol: rol.value });
    anadir.disabled = false;
    if (!a?.ok) { errorNube(a, estado); return; }
    abrirCompartir(l, caja);
  });
  email.addEventListener("keydown", (ev) => { if (ev.key === "Enter") anadir.click(); });
  caja.append(email, rol, anadir, estado);
}

async function abrirEnlacePublico(l, caja) {
  caja.hidden = false;
  caja.innerHTML = "";
  caja.append(el("p", { className: "nube-ayuda", textContent: "Genera un enlace para enseñar esta lista a cualquiera, sin cuenta y sin instalar nada. Solo se puede ver (título, portada, nota, estado y géneros), no editar. Puedes desactivarlo cuando quieras." }));
  const estado = el("div", { className: "estado-txt", textContent: "Cargando…" });
  caja.append(estado);
  const r = await enviarMensaje({ type: "NUBE_ENLACE", id: l.id });
  estado.textContent = "";
  if (!r?.ok) { errorNube(r, estado); return; }
  if (!r.enlace) {
    const crear = el("button", { className: "btn", type: "button", textContent: "Crear enlace público" });
    crear.addEventListener("click", async () => {
      crear.disabled = true;
      const c = await enviarMensaje({ type: "NUBE_ENLACE_CREAR", id: l.id });
      if (!c?.ok) { crear.disabled = false; errorNube(c, estado); return; }
      abrirEnlacePublico(l, caja);
    });
    caja.append(crear);
    return;
  }
  const url = r.enlace.url;
  const campo = el("input", { type: "text", readOnly: true, value: url, ariaLabel: "Enlace público de la lista" });
  campo.addEventListener("focus", () => campo.select());
  const copiar = el("button", { className: "btn-mini", type: "button", textContent: "Copiar" });
  copiar.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(url); toast("Enlace copiado"); }
    catch (e) { campo.focus(); campo.select(); toast("Cópialo a mano desde el cuadro"); }
  });
  const botones = [copiar];
  if (typeof navigator.share === "function") {
    const enviar = el("button", { className: "btn-mini", type: "button", textContent: "Enviar…" });
    enviar.addEventListener("click", () => { navigator.share({ title: l.name, url }).catch(() => {}); });
    botones.push(enviar);
  }
  if (urlSegura(url)) botones.push(el("a", { className: "btn-mini", href: urlSegura(url), target: "_blank", rel: "noopener noreferrer", textContent: "Abrir" }));
  const renovar = el("button", { className: "btn-mini", type: "button", textContent: "Renovar", title: "Crear un enlace nuevo; el actual deja de funcionar" });
  renovar.addEventListener("click", async () => {
    if (!confirm("¿Crear un enlace nuevo?\nEl enlace actual dejará de funcionar y tendrás que enviar el nuevo.")) return;
    renovar.disabled = true;
    const c = await enviarMensaje({ type: "NUBE_ENLACE_CREAR", id: l.id, renovar: true });
    if (!c?.ok) { renovar.disabled = false; errorNube(c, estado); return; }
    toast("Enlace renovado");
    abrirEnlacePublico(l, caja);
  });
  const quitar = el("button", { className: "btn-mini peligro", type: "button", textContent: "Desactivar", title: "Dejar de compartir: el enlace deja de funcionar" });
  quitar.addEventListener("click", async () => {
    if (!confirm("¿Desactivar el enlace público?\nQuien lo tenga ya no podrá ver la lista.")) return;
    quitar.disabled = true;
    const c = await enviarMensaje({ type: "NUBE_ENLACE_QUITAR", id: l.id });
    if (!c?.ok) { quitar.disabled = false; errorNube(c, estado); return; }
    toast("Enlace desactivado");
    abrirEnlacePublico(l, caja);
  });
  botones.push(renovar, quitar);
  const creado = r.enlace.creado ? new Date(r.enlace.creado).toLocaleDateString() : "";
  caja.append(
    campo,
    el("div", { className: "lista-menu" }, ...botones),
    creado ? el("div", { className: "estado-txt", textContent: `Enlace activo desde el ${creado}. Cualquiera que lo tenga puede ver la lista.` }) : null);
}

// --- Configuración: qué Google Sheet se usa -----------------------------------

let configActual = null; // { url, titulo, hoja } o null si aún no se ha elegido hoja
// Listas que no usan Google Sheets (locales y de la nube): las series se guardan en el dispositivo
const esListaSinSheet = () => configActual?.tipo === "local" || configActual?.tipo === "nube";
let clientIdActual = ""; // Client ID de OAuth ya guardado en este dispositivo (si lo hay)

function mensajeError(error) {
  const c = String(error);
  if (c.includes("SIN_RESPUESTA")) return "No se pudo comunicar con la aplicación.";
  if (c.includes("CONFIGURA_CLIENT_ID_WEB")) return "Falta configurar el Client ID OAuth de tipo Aplicación web en config.js.";
  if (c.includes("GOOGLE_GIS_NO_CARGA")) return "No se pudo cargar el inicio de sesión de Google. Comprueba tu conexión.";
  if (c.includes("origin_mismatch") || c.includes("redirect_uri_mismatch")) return "Google ha rechazado este dominio. Añade la URL de esta PWA en los orígenes autorizados del cliente OAuth.";
  if (c.includes("ENLACE_INVALIDO")) return "Ese enlace no parece de Google Sheets (debe contener «/spreadsheets/d/…»).";
  if (c.includes("HOJA_NO_ENCONTRADA")) return "No se encuentra esa hoja. Revisa el enlace.";
  if (c.includes("SIN_PERMISO")) return "Tu cuenta de Google no tiene acceso a esa hoja. Comprueba que está compartida contigo con permiso de edición.";
  if (c.includes("Error de Sheets API (400)")) return "Google Sheets ha rechazado los datos del grupo. Revisa la hoja y vuelve a intentarlo.";
  if (c.includes("TOKEN_INVALIDO")) return "La sesión de Google ha caducado. Inténtalo de nuevo.";
  if (c.includes("NECESITA_INICIO_SESION")) return "Toca el botón para iniciar sesión con Google.";
  if (c.includes("access_denied")) return "Has cancelado el inicio de sesión de Google.";
  if (c.includes("ENLACE_ANIME_INVALIDO")) return "Pega un enlace de AnimeAV1 a la ficha de la serie o a uno de sus episodios (animeav1.com/media/…).";
  if (c.includes("FUENTES_INVALIDAS")) return "Eso no parece lo copiado en la extensión (Opciones > Fuentes > «Copiar páginas fuente para la PWA»).";
  if (c.includes("SIN_TITULO_FUENTE")) return "No se encontró el título en esa página. Puede que la web se dibuje con JavaScript (la app solo lee el HTML) o que haya que ajustar la página fuente en la extensión.";
  if (c.includes("FUENTE_NO_ENCONTRADA")) return "Esa página fuente ya no existe.";
  if (c.includes("NO_SE_PUDO_LEER_LA_PAGINA")) return "No se pudo abrir esa página. Comprueba el enlace o tu conexión.";
  if (c.includes("SIN_TITULO")) return "No se encontró el título en esa página. ¿Es el enlace correcto?";
  if (c.includes("FILA_NO_ENCONTRADA")) return "No se encontró la serie registrada. Puede que se haya movido o borrado en la hoja.";
  if (c.includes("YA_EXISTE")) return "Ese anime ya está en tu lista.";
  if (c.includes("FILA_CAMBIADA")) return "La fila de la hoja ya no es esa serie (se editó fuera). Recarga la lista y vuelve a intentarlo.";
  if (c.includes("FALTA_NOMBRE")) return "Ponle un nombre a la lista.";
  if (c.includes("YA_VINCULADA")) return "Una de las dos listas ya está vinculada con otra. Desvincúlala primero.";
  if (c.includes("VINCULO_INVALIDO")) return "Solo se puede vincular una hoja de Google con una lista de la nube.";
  if (c.includes("NUBE_LISTA_NO_EXISTE")) return "Esa lista ya no existe en la nube (la borraron o dejó de estar compartida contigo). Puedes quitarla de este dispositivo.";
  if (c.includes("NUBE_SESION_CADUCADA")) return "Tu sesión de la nube ha caducado. Vuelve a iniciar sesión en «Listas en la nube» (dentro de Tus listas).";
  if (c.includes("SIN_CONEXION_SHEETS")) return "Google Sheets no responde. Comprueba tu conexión y reinténtalo.";
  if (c.includes("NUBE_SIN_CONEXION")) return "No se pudo conectar con la nube. Comprueba tu conexión.";
  if (c.includes("SOLO_LECTURA")) return "Esta lista está compartida contigo como solo lectura.";
  if (c.includes("SIN_ESPACIO_LOCAL")) return "No se pudo guardar en este dispositivo (¿sin espacio?). Exporta tu lista a .json por seguridad.";
  if (c.includes("LISTA_YA_EN_DISPOSITIVO")) return "Esa lista ya está en este dispositivo.";
  if (c.includes("YA_ESTA_EN_LA_NUBE")) return "Esa lista ya está en la nube.";
  if (c.includes("LISTA_NO_ENCONTRADA")) return "Esa lista ya no existe.";
  if (c.includes("FALTA_TITULO")) return "Escribe el título de la serie.";
  if (c.includes("NO_ES_LISTA_LOCAL")) return "Esto solo está disponible en listas locales.";
  if (c.includes("JSON_INVALIDO")) return "Ese archivo no parece una lista exportada de AnimeAV1 Tracker (.json).";
  if (c.startsWith("DATOS_CORRUPTOS")) return "Hay datos dañados en este dispositivo: están en modo solo lectura y no se han sobrescrito. Descarga la copia cruda o restaura el respaldo desde el aviso de la lista.";
  if (c.startsWith("NUBE_PENDIENTES")) return "Esa lista tiene cambios sin enviar a la nube: sincronízala antes de quitarla o confirma que se pierdan.";
  if (c.startsWith("CAMPO_NO_REPRESENTABLE")) return "Un campo es demasiado largo o no se puede guardar en la nube tal cual; acórtalo y vuelve a intentarlo.";
  if (c.startsWith("URL_INVALIDA")) return "Ese enlace no es válido (debe empezar por https:// o http://).";
  if (c.includes("OCUPADO_OTRA_PESTANA")) return "Otra pestaña está guardando datos: espera un momento y repite el cambio.";
  if (c.includes("JSON_DEMASIADO_GRANDE")) return "Ese archivo es demasiado grande para importarlo.";
  if (c.includes("NOMBRE_GRUPO_EXISTE")) return "Ya hay un grupo (o series) con ese nombre.";
  if (c.includes("SINCRONIZANDO")) return "Sincronizando con la hoja… repite el cambio en un momento.";
  if (c.includes("RESPALDO_INVALIDO")) return "El respaldo guardado tampoco es válido; descarga la copia cruda.";
  if (c.includes("RESPALDO_NO_NECESARIO")) return "El dato actual ya es válido: no hace falta restaurar.";
  return c.replace(/^Error:\s*/, "");
}

function crearFormConfigBase({ bienvenida }) {
  const input = el("input", { type: "url", placeholder: "https://docs.google.com/spreadsheets/d/…", value: esListaSinSheet() ? "" : (configActual?.url || ""), ariaLabel: "Enlace de tu Google Sheet" });
  const clientIdInput = el("input", { type: "text", placeholder: "Client ID de OAuth (…apps.googleusercontent.com)", value: clientIdActual || "", ariaLabel: "Client ID de OAuth de Google" });
  const estado = el("div", { className: "estado-txt" });
  const btn = el("button", { className: "btn", type: "button", textContent: bienvenida ? "Conectar y empezar" : "Guardar hoja" });
  if (esListaSinSheet()) estado.textContent = `${configActual.tipo === "nube" ? "Lista en la nube" : "Lista local"} en uso: ${configActual.titulo} (sin Google Sheets). Pega un enlace aquí si prefieres conectar una hoja.`;
  else if (configActual?.titulo) estado.textContent = `Conectada: ${configActual.titulo} (pestaña «${configActual.hoja}»)`;

  async function guardarConfig() {
    const url = input.value.trim();
    const clientId = clientIdInput.value.trim();
    if (!clientId) { estado.textContent = "Pega el Client ID de OAuth (tipo Aplicación web)."; return; }
    if (!url) { estado.textContent = "Pega primero el enlace de tu Google Sheet."; return; }
    btn.disabled = true;
    estado.textContent = "Comprobando acceso…";
    const res = await enviarMensaje({ type: "SAVE_CONFIG", url, clientId });
    btn.disabled = false;
    if (!res?.ok) { estado.textContent = mensajeError(res?.error || "Error desconocido"); return; }
    configActual = { url, titulo: res.titulo, hoja: res.hoja, listaId: res.id };
    clientIdActual = clientId;
    estado.textContent = `Conectada: ${res.titulo} (pestaña «${res.hoja}»)` + (res.encabezadosCreados ? " · encabezados creados" : "");
    toast("Hoja conectada");
    if (!bienvenida) setHerramientas(false);
    cargar();
  }
  btn.addEventListener("click", guardarConfig);
  [input, clientIdInput].forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") guardarConfig(); }));

  return el("div", { className: "config" },
    el("h2", { textContent: bienvenida ? "Conecta tu Google Sheet" : "Hoja de Google Sheets" }),
    el("p", { textContent: bienvenida
      ? "Usa una hoja tuya (vacía o una copia de la plantilla), comprueba que tu cuenta de Google puede editarla y pega aquí su enlace, junto con el Client ID de OAuth (Aplicación web) de tu proyecto de Google Cloud."
      : "Cambia aquí la hoja o el Client ID de OAuth. Se guardan solo en este dispositivo." }),
    clientIdInput, input, btn, estado);
}

// Primera vez: tres caminos claros — 1) iniciar sesión con Google y entrar a las
// listas en la nube (sin hoja), 2) conectar una Google Sheet (plegado) y
// 3) empezar con una lista local sin Google. Fuera de la bienvenida no cambia nada.

// Tras entrar en una lista desde la bienvenida, el formulario de Herramientas
// debe reflejar la lista activa (igual que hacía ya el camino local).
async function entrarEnListaBienvenida(id) {
  const b = await enviarMensaje({ type: "SWITCH_LISTA", id });
  if (!b?.ok) return b;
  if (b.name) toast(`Viendo: ${b.name}`);
  await cargar();
  $("configTools").innerHTML = "";
  $("configTools").append(crearFormConfig({ bienvenida: false }), crearBotonCuenta());
  return b;
}

function crearBienvenidaNube() {
  const zona = el("div", { className: "bienvenida-nube-zona" });
  const estado = el("div", { className: "estado-txt" });
  estado.setAttribute("aria-live", "polite");
  const seccion = el("section", { className: "bienvenida-opcion bienvenida-principal" },
    el("h3", { textContent: "Iniciar sesión con Google" }),
    el("p", { textContent: "Entra directamente a tus listas en la nube, sin conectar ninguna hoja de Google Sheets." }),
    zona, estado);

  const vivo = () => zona.isConnected; // la bienvenida se recrea en cada cargar(): no pintar en la vieja
  const esCaducada = (error) => /NUBE_SESION_CADUCADA/.test(String(error || ""));
  // En la bienvenida la sesión se renueva aquí mismo, no en «Tus listas»
  const mensajeBienvenida = (error) => esCaducada(error)
    ? "Tu sesión de la nube ha caducado. Vuelve a iniciar sesión con Google."
    : mensajeError(error || "error desconocido");
  const bloquear = (bloqueado) => zona.querySelectorAll("button, input").forEach((n) => { n.disabled = bloqueado; });

  // Error de una fase entera (comprobar sesión, login, listar): mensaje + reintento,
  // la bienvenida nunca queda muerta y los otros dos caminos siguen disponibles.
  function mostrarError(error, reintento) {
    if (!vivo()) return;
    estado.textContent = mensajeBienvenida(error);
    const btn = el("button", { className: "btn-mini", type: "button", textContent: "Reintentar" });
    btn.addEventListener("click", reintento);
    zona.innerHTML = "";
    zona.append(btn);
  }

  // Error al elegir/crear: se conserva lo pintado y el mismo botón sirve de reintento,
  // salvo si la sesión caducó, que se vuelve al botón de Google.
  function falloAccion(error, btn, textoReintento) {
    if (!vivo()) return;
    if (esCaducada(error)) { mostrarError(error, mostrarLogin); return; }
    estado.textContent = mensajeBienvenida(error);
    bloquear(false);
    if (btn) btn.textContent = textoReintento;
  }

  async function elegirLista(l, btn) {
    bloquear(true);
    estado.textContent = `Abriendo «${l.nombre}»…`;
    try {
      if (!l.enDispositivo) {
        const a = await enviarMensaje({ type: "NUBE_ANADIR", id: l.id });
        if (!a?.ok && !/LISTA_YA_EN_DISPOSITIVO/.test(String(a?.error || ""))) { falloAccion(a?.error, btn, "Reintentar entrar"); return; }
        l.enDispositivo = true; // si el cambio de lista falla, el reintento no vuelve a añadirla
      }
      const b = await entrarEnListaBienvenida(l.id);
      if (!b?.ok) falloAccion(b?.error, btn, "Reintentar entrar");
    } catch (e) {
      falloAccion(e?.message || e, btn, "Reintentar entrar");
    }
  }

  async function crearLista(input, btn, creada) {
    const name = input.value.trim();
    if (!creada.id && !name) { estado.textContent = "Ponle un nombre a la lista."; input.focus(); return; }
    bloquear(true);
    estado.textContent = creada.id ? "Abriendo tu lista…" : "Creando tu lista en la nube…";
    try {
      if (!creada.id) {
        const r = await enviarMensaje({ type: "NUBE_CREAR", name });
        if (!r?.ok) { falloAccion(r?.error, btn, "Reintentar crear la lista"); return; }
        creada.id = r.id; // si el cambio de lista falla, el reintento entra sin crear otra
        creada.nombre = r.name || name;
      }
      const b = await entrarEnListaBienvenida(creada.id);
      if (!b?.ok) { falloAccion(b?.error, btn, "Reintentar entrar"); input.disabled = true; }
    } catch (e) {
      falloAccion(e?.message || e, btn, creada.id ? "Reintentar entrar" : "Reintentar crear la lista");
      if (creada.id) input.disabled = true;
    }
  }

  // Con sesión (recién iniciada o ya existente): elegir una lista o crear una nueva
  async function mostrarListas(sesion) {
    zona.innerHTML = "";
    estado.textContent = "Buscando tus listas en la nube…";
    let r;
    try { r = await enviarMensaje({ type: "NUBE_LISTAR" }); }
    catch (e) { mostrarError(e?.message || e, () => mostrarListas(sesion)); return; }
    if (!vivo()) return;
    if (!r?.ok) { mostrarError(r?.error, esCaducada(r?.error) ? mostrarLogin : () => mostrarListas(sesion)); return; }
    const listas = Array.isArray(r.listas) ? r.listas : [];
    zona.innerHTML = "";
    estado.textContent = (sesion?.email ? `Sesión: ${sesion.email}. ` : "")
      + (listas.length ? "Elige una lista para entrar:" : "Todavía no tienes listas en la nube. Crea la primera:");
    listas.forEach((l) => {
      const rol = l.rol === "propietario" ? "" : (l.rol === "lectura" ? " · compartida, solo lectura" : " · compartida contigo");
      const btn = el("button", { className: "btn-mini", type: "button", textContent: l.enDispositivo ? "Entrar" : "Añadir y entrar" });
      btn.addEventListener("click", () => elegirLista(l, btn));
      zona.append(el("div", { className: "lista-item" },
        el("div", { className: "lista-info" }, el("span", { className: "nombre", textContent: l.nombre + rol })),
        el("div", { className: "lista-acciones" }, btn)));
    });
    const creada = { id: null, nombre: "" };
    const input = el("input", { type: "text", value: "Mi lista", ariaLabel: "Nombre de la lista nueva en la nube" });
    input.maxLength = 60;
    const btnCrear = el("button", { className: "btn", type: "button", textContent: "Crear lista en la nube y entrar" });
    btnCrear.addEventListener("click", () => crearLista(input, btnCrear, creada));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") btnCrear.click(); });
    if (listas.length) zona.append(el("p", { className: "nube-ayuda", textContent: "…o crea una lista nueva en la nube:" }));
    zona.append(input, btnCrear);
  }

  function mostrarLogin() {
    if (!vivo()) return;
    zona.innerHTML = "";
    estado.textContent = "";
    const cont = el("div", { className: "nube-boton-google" });
    zona.append(cont);
    if (typeof window.PWA_NUBE?.renderBoton !== "function") { mostrarError("GOOGLE_GIS_NO_CARGA", mostrarLogin); return; }
    let resuelto = false;
    const alError = (e) => { if (resuelto || !vivo()) return; resuelto = true; mostrarError(e?.message || e, mostrarLogin); };
    try {
      const p = window.PWA_NUBE.renderBoton(cont, (usuario) => {
        if (resuelto || !vivo()) return;
        resuelto = true;
        toast("Sesión iniciada");
        mostrarListas(usuario);
      }, alError);
      if (p?.catch) p.catch(alError);
    } catch (e) { alError(e); }
  }

  // Al mostrar la bienvenida: si ya hay sesión, elegir/crear sin pedir login otra vez
  async function comprobarSesion() {
    zona.innerHTML = "";
    estado.textContent = "Comprobando si ya tienes sesión…";
    let est;
    try { est = await enviarMensaje({ type: "NUBE_ESTADO" }); }
    catch (e) { mostrarError(e?.message || e, comprobarSesion); return; }
    if (!vivo()) return;
    if (est?.sesion) mostrarListas(est.sesion);
    else mostrarLogin();
  }
  comprobarSesion();

  return seccion;
}

function crearFormConfig(opts) {
  const formSheet = crearFormConfigBase(opts);
  if (!opts?.bienvenida) return formSheet;

  const estadoLocal = el("div", { className: "estado-txt" });
  estadoLocal.setAttribute("aria-live", "polite");
  const local = el("button", { className: "btn", type: "button", textContent: "Empezar con una lista local" });
  let localId = null; // si el cambio de lista falla, el reintento no crea otra lista local
  local.addEventListener("click", async () => {
    local.disabled = true;
    try {
      if (!localId) {
        const a = await enviarMensaje({ type: "ADD_LISTA_LOCAL", name: "Mi lista" });
        if (!a?.ok) { local.disabled = false; local.textContent = "Reintentar con una lista local"; estadoLocal.textContent = mensajeError(a?.error || "error desconocido"); return; }
        localId = a.id;
      }
      const b = await entrarEnListaBienvenida(localId);
      if (!b?.ok) { local.disabled = false; local.textContent = "Reintentar entrar en tu lista local"; estadoLocal.textContent = mensajeError(b?.error || "error desconocido"); }
    } catch (e) {
      local.disabled = false;
      local.textContent = localId ? "Reintentar entrar en tu lista local" : "Reintentar con una lista local";
      estadoLocal.textContent = mensajeError(e?.message || e || "error desconocido");
    }
  });

  return el("div", { className: "config bienvenida-config" },
    el("h2", { textContent: "¿Cómo quieres empezar?" }),
    el("p", { textContent: "Elige una opción; podrás cambiar de lista cuando quieras desde «Tus listas»." }),
    crearBienvenidaNube(),
    el("details", { className: "bienvenida-detalles" },
      el("summary", { textContent: "Prefiero conectar una Google Sheet" }),
      formSheet),
    el("section", { className: "bienvenida-opcion" },
      el("h3", { textContent: "Lista local sin Google" }),
      el("p", { textContent: "Se guarda solo en este dispositivo, sin cuenta de Google." }),
      local, estadoLocal));
}

function crearBotonCuenta() {
  if (esListaSinSheet()) return el("div"); // lista local o de la nube: no se usa la cuenta de Google Sheets
  const estado = el("div", { className: "estado-txt" });
  const btn = el("button", { className: "btn", type: "button", textContent: "Cambiar de cuenta de Google" });
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    estado.textContent = "";
    const r = await enviarMensaje({ type: "CAMBIAR_CUENTA" });
    btn.disabled = false;
    if (!r?.ok) { estado.textContent = mensajeError(r?.error || "error desconocido"); return; }
    toast("Cuenta cambiada");
    setHerramientas(false);
    cargar();
  });
  return el("div", { className: "config" }, btn, estado);
}

// --- Herramientas ------------------------------------------------------------

// --- Opciones -----------------------------------------------------------------

if (guardarPortadasEl) {
  aplicarPreferenciaPortadas();
  guardarPortadasEl.addEventListener("change", async () => {
    const activado = guardarPortadasEl.checked;
    try { localStorage.setItem("guardarPortadas", String(activado)); } catch (e) {}
    aplicarPreferenciaPortadas();
    toast(activado ? "Guardado de portadas activado" : "Guardado de portadas desactivado");
  });
}

if (borrarPortadasBtn) {
  borrarPortadasBtn.addEventListener("click", async () => {
    if (!confirm("¿Borrar todas las portadas guardadas en este dispositivo?")) return;
    try {
      const cache = await caches.open(COVER_CACHE);
      await cache.keys().then(keys => Promise.all(keys.map(k => cache.delete(k))));
      portadasEnCache.clear();
      portadaMem.clear();
      portadaImgs.clear();
      actualizarContadorPortadas();
      precargarStatusEl.textContent = "Se han borrado las copias locales de las portadas.";
      toast("Portadas locales borradas");
    } catch (e) {
      precargarStatusEl.textContent = "No se pudieron borrar las portadas guardadas.";
    }
  });
}

// Precarga TODAS las portadas desde el propio popup (no depende del service
// worker, que Chrome puede matar a mitad). Hay que dejar el popup abierto.
precargarBtn.addEventListener("click", async () => {
  if (!guardarPortadasActivado()) {
    toast("Activa el guardado de portadas primero");
    aplicarPreferenciaPortadas();
    return;
  }
  precargarBtn.disabled = true;
  const pendientes = todosLosAnimes.filter((a) => a.cover);
  const total = pendientes.length;
  const CONCURRENCIA = 8;
  let hechas = 0;
  precargarStatusEl.textContent = `Guardando 0/${total}… no cierres esta ventana.`;

  // Pool continuo: en cuanto un "trabajador" termina una portada, coge la
  // siguiente al momento. Así una portada lenta solo ocupa su propio hueco
  // y no frena a las demás (antes se esperaba a un grupo fijo entero).
  let indice = 0;
  async function trabajador() {
    while (indice < total) {
      const anime = pendientes[indice++];
      await cargarPortada(anime.cover, true);
      hechas++;
      precargarStatusEl.textContent = `Guardando ${hechas}/${total}… no cierres esta ventana.`;
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, total) }, trabajador));

  precargarStatusEl.textContent = `Listo: ${total} portada(s) guardadas en este dispositivo.`;
  precargarBtn.disabled = false;
});

fillCoversBtn.addEventListener("click", async () => {
  fillCoversBtn.disabled = true;
  fillStatusEl.textContent = "Buscando portadas… puede tardar un poco si hay muchas series.";
  const res = await enviarMensaje({ type: "FILL_COVERS", listaId: listaCargadaId || undefined });
  fillCoversBtn.disabled = false;
  if (!res || !res.ok) {
    fillStatusEl.textContent = "Error al buscar portadas: " + (res?.error || "error desconocido");
    return;
  }
  fillStatusEl.textContent = `Añadidas ${res.encontradas} portada(s).` + (res.sinImagen > 0 ? ` (${res.sinImagen} sin imagen encontrada)` : "");
  cargar();
});

migrateFlvBtn.addEventListener("click", async () => {
  migrateFlvBtn.disabled = true;
  migrateStatusEl.textContent = "Revisando enlaces de AnimeFLV… puede tardar un poco.";
  const res = await enviarMensaje({ type: "MIGRATE_ANIMEFLV", listaId: listaCargadaId || undefined });
  migrateFlvBtn.disabled = false;
  if (!res || !res.ok) {
    migrateStatusEl.textContent = "Error: " + (res?.error || "error desconocido");
    return;
  }
  migrateStatusEl.textContent =
    `Migrados a AnimeAV1: ${res.migradas}. ` +
    `Portada de AnimeFLV usada (sin equivalente en AnimeAV1): ${res.portadasFlv}. ` +
    `Sin cambios: ${res.sinCambios}.`;
  cargar();
});

// --- Carga inicial -----------------------------------------------------------

// --- Caché de la lista: la app se abre al instante y se actualiza después ---------
const syncEl = $("sync");
// La clave identifica la hoja activa: si cambia (otra hoja u otra hoja de cálculo),
// la lista cacheada deja de servir y se vuelve a pedir a Google Sheets.
// Mismo criterio que en la extensión. Ojo: configActual solo tiene {url, titulo, hoja}.
function claveListaActual() {
  return configActual
    ? `${configActual.listaId || ""}|${configActual.tipo || "hoja"}|${configActual.url || ""}|${configActual.hoja || ""}`
    : "";
}

function leerListaCache() {
  try {
    const c = JSON.parse(localStorage.getItem("listaCache") || "null");
    // También vale una lista vacía: es un estado real, no «sin caché».
    if (c && c.clave === claveListaActual() && Array.isArray(c.lista)) return c;
  } catch (e) {}
  return null;
}

let guardarCacheTimer = null;
function guardarListaCache() {
  // Foto y clave en el momento de programar: el temporizador no debe guardar
  // datos de otra lista bajo la clave de esta si el usuario cambia de lista.
  const clave = claveListaActual();
  const listaId = listaCargadaId;
  const lista = todosLosAnimes.slice();
  clearTimeout(guardarCacheTimer);
  if (!configActual || !clave) {
    try { localStorage.removeItem("listaCache"); } catch (e) {}
    return;
  }
  guardarCacheTimer = setTimeout(() => {
    try { localStorage.setItem("listaCache", JSON.stringify({ clave, listaId, ts: Date.now(), lista })); } catch (e) {}
  }, 400);
}

function mostrarSync(texto, boton) {
  if (!syncEl) return;
  syncEl.innerHTML = "";
  if (!texto) { syncEl.hidden = true; return; }
  if (!boton) syncEl.append(el("div", { className: "spinner mini" }));
  syncEl.append(el("span", { textContent: texto }));
  if (boton) syncEl.append(el("button", { className: "btn-mini", type: "button", textContent: boton.texto, onclick: boton.accion }));
  syncEl.hidden = false;
}

async function cargarInterno(opciones = {}) {
  const seq = ++cargaSeq;
  seleccionMover.clear();
  pintarBarraMover();
  errorEl.hidden = true;
  vacioEl.hidden = true;
  bienvenidaEl.hidden = true;
  mostrarSync("");

  const resConfig = await enviarMensaje({ type: "GET_CONFIG" });
  if (seq !== cargaSeq) return; // llegó una carga más nueva: esta ya no pinta
  configActual = resConfig?.config || null;
  const recuperacionConfig = resConfig?.recuperacion || [];
  refrescarCabeceraListas();
  cargarCatalogo(configActual?.listaId);
  filtrosEl.hidden = !configActual;
  const cache = configActual ? leerListaCache() : null;
  if (cache) {
    // Se pinta ya la última lista conocida; mientras tanto se pide la de la hoja.
    cargandoEl.hidden = true;
    todosLosAnimes = cache.lista;
    listaCargadaId = configActual.listaId || null;
    sincronizarCatalogo();
    render();
    inicializarContadorPortadas();
    refrescandoLista = true;
    mostrarSync("Actualizando…");
  } else {
    cargandoEl.hidden = false;
    listaEl.innerHTML = "";
  }
  if (!configActual) {
    todosLosAnimes = [];
    listaCargadaId = null;
    try { localStorage.removeItem("listaCache"); } catch (e) {}
    // Primera vez: hay que elegir la hoja antes de nada
    cargandoEl.hidden = true;
    bienvenidaEl.innerHTML = "";
    bienvenidaEl.append(crearFormConfig({ bienvenida: true }));
    bienvenidaEl.hidden = false;
    mostrarRecuperacion(recuperacionConfig);
    lanzarCompararPendiente();
    return;
  }

  const listaIdPedida = configActual.listaId || null;
  const res = await enviarMensaje({ type: "GET_ANIME_LIST", sinSync: !!opciones?.sinSync });
  if (seq !== cargaSeq) return;
  refrescandoLista = false;
  cargandoEl.hidden = true;

  if ((!res || !res.ok) && cache && !String(res?.error || "").startsWith("DATOS_CORRUPTOS")) {
    listaCargadaId = listaIdPedida;
    // Sin conexión o sesión caducada: se sigue mostrando la lista guardada.
    const error = String(res?.error || "");
    const sesion = /NECESITA_INICIO_SESION|TOKEN_INVALIDO|NO_SE_OBTUVO_TOKEN|access_denied|interaction_required/.test(error);
    estadoSyncBase = sesion ? "sin-sesion" : "error"; pintarEstadoSync();
    if (sesion) {
      mostrarSync("Sesión de Google caducada: mostrando la última lista guardada.", {
        texto: "Iniciar sesión",
        accion: async () => {
          const r = await enviarMensaje({ type: "LOGIN" });
          if (r?.ok) cargar(); else toast(mensajeError(r?.error || "error desconocido"));
        }
      });
    } else {
      mostrarSync("No se pudo actualizar: mostrando la última lista guardada.", { texto: "Reintentar", accion: cargar });
    }
    return;
  }

  if (!res || !res.ok) {
    todosLosAnimes = [];
    listaCargadaId = null;
    listaEl.innerHTML = "";
    const error = String(res?.error || "");
    const hayQueIniciarSesion = /NECESITA_INICIO_SESION|TOKEN_INVALIDO|NO_SE_OBTUVO_TOKEN|access_denied|interaction_required/.test(error);
    errorEl.innerHTML = "";
    if (hayQueIniciarSesion) {
      // El enlace del Sheet ya está guardado: solo falta la sesión de Google.
      // Un toque abre directamente el selector de cuentas de Google.
      const btn = el("button", { className: "btn", type: "button", textContent: "Iniciar sesión con Google" });
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        const r = await enviarMensaje({ type: "LOGIN" });
        if (r?.ok) return cargar();
        btn.disabled = false;
        toast(mensajeError(r?.error || "error desconocido"));
      });
      errorEl.append(el("p", { textContent: "Inicia sesión con Google para ver tu lista." }), btn);
    } else {
      errorEl.append("No se pudo cargar la lista: " + mensajeError(error || "error desconocido"), el("br"),
        el("button", { className: "btn", textContent: "Reintentar", onclick: cargar }), " ",
        el("button", { className: "btn", textContent: "Cambiar de hoja", onclick: () => setHerramientas(true, "datos") }));
    }
    errorEl.hidden = false;
    estadoSyncBase = hayQueIniciarSesion ? "sin-sesion" : "error";
    pintarEstadoSync();
    mostrarRecuperacion(res?.recuperacion || recuperacionConfig);
    return;
  }

  estadoSyncBase = "ok"; pintarEstadoSync();
  if (!mostrarRecuperacion(res.recuperacion || recuperacionConfig)) mostrarSync("");
  if (res.nube?.pendiente) esperarSyncNube(res.nube.id); else avisoNube(res.nube);
  avisoListasIndependientes();
  const igual = cache && JSON.stringify(cache.lista) === JSON.stringify(res.lista);
  // Si es igual que la caché pintada, se conservan ESOS objetos: las
  // tarjetas visibles tienen closures sobre ellos y sustituir el array
  // hacía que un cambio guardado pareciera revertido al repintar.
  if (!igual) todosLosAnimes = res.lista;
  listaCargadaId = listaIdPedida;
  sincronizarCatalogo();
  lanzarCompararPendiente();
  sincronizarPush();
  await inicializarContadorPortadas();
  if (!igual) {
    const scroll = listaEl.scrollTop;
    render();
    listaEl.scrollTop = scroll;
  }
  guardarListaCache();
}

// Red de seguridad: ningún fallo de arranque deja el spinner eterno. Si algo
// inesperado explota cargando, se oculta «Cargando…» y se ofrece reintentar
// (o se avisa sobre la lista ya pintada, sin tocar datos).
async function cargar(opciones = {}) {
  try { await cargarInterno(opciones); }
  catch (e) {
    console.error("[AnimeAV1 Tracker] Fallo cargando la lista:", e);
    refrescandoLista = false;
    cargandoEl.hidden = true;
    if (todosLosAnimes.length) {
      mostrarSync("No se pudo actualizar la lista.", { texto: "Reintentar", accion: () => cargar() });
    } else {
      errorEl.innerHTML = "";
      errorEl.append("No se pudo cargar la lista. Tus datos guardados no se han tocado.", el("br"),
        el("button", { className: "btn", type: "button", textContent: "Reintentar", onclick: () => cargar() }));
      errorEl.hidden = false;
    }
  }
}

// Hook pull-to-refresh de la carcasa: recarga la lista conservando lo
// pintado si falla (cargar ya mantiene la caché) y dice si salió bien.
window.__recargarPanel = async () => {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, error: "Sin conexión" };
  }
  try { await cargar(); }
  catch (e) { return { ok: false, error: String(e?.message || e || "No se pudo recargar") }; }
  if (refrescandoLista) return { ok: false, error: "Sincronizando…" };
  if (estadoSyncBase === "ok") return { ok: true };
  if (estadoSyncBase === "sin-sesion") return { ok: false, error: "Sesión de Google caducada" };
  return { ok: false, error: "No se pudo actualizar la lista" };
};

inicializarToolbar();
(async () => {
  // El formulario de "Herramientas" necesita conocer la hoja actual antes de crearse
  configActual = (await enviarMensaje({ type: "GET_CONFIG" }))?.config || null;
  clientIdActual = (await enviarMensaje({ type: "GET_CLIENT_ID" }))?.clientId || "";
  try { $("configTools").append(crearFormConfig({ bienvenida: false }), crearBotonCuenta()); }
  catch (e) { console.error("[AnimeAV1 Tracker] No se pudo crear el formulario de configuración:", e); }
  try { cargarFuentes(); } catch (e) {}
  cargar().then(async () => { await procesarCompartido(); procesarAtajo(); });
})();

// Salvaguarda: en algunas ventanas recién creadas Chrome no recalcula bien
// el layout hasta que hay un resize. Forzamos un reflow mínimo al cargar.
window.addEventListener("load", () => {
  requestAnimationFrame(() => {
    document.body.style.display = "none";
    void document.body.offsetHeight;
    document.body.style.display = "flex";
  });
});
