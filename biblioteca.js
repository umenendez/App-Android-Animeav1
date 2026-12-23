// Biblioteca Drive v2 — lector PWA de PDFs desde Google Drive y del dispositivo.
// Sin build: se sube tal cual a GitHub Pages junto al resto de archivos.
// v1.8: pdf.js (398 KB) solo se descarga/parsea al abrir el lector o
// generar una portada desde PDF, no al mirar la rejilla.
let pdfjsLib = null;
let pdfjsPromesa = null;
async function cargarPdfjs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsPromesa ??= import('./pdf.min.js?v=190').then((m) => {
    pdfjsLib = m;
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./pdf.worker.min.js?v=190', import.meta.url).href;
    return m;
  });
  return pdfjsPromesa;
}
import {
  BIG_PDF_BYTES, backoffDelay, cleanCoverName, cleanPdfName, coverSearchDue,
  dbForSync, diffLocalImport, emptyDb, esc, findOrphans, fmtBytes,
  localManifest, markDonePlan, mergeCfg, mergeDb, mergeEntry, nat, nextPushDelay,
  norm, normalizePrefs, normalizeRoots, parseDriveRootId, pickResumeVol,
  planLocalImport, PREFS_ACENTOS, PREFS_KEY, progressPatch,
  pruneTombstones, quotaCheck,
  relinkManifest, sanitizeDb, sanitizeLib, shortcutMatches, spread,
  stampCfg, stampPatch, validateBackup,
} from './utils.js?v=190';

const VERSION = '2.2.0';
// Recursos de pdf.js que solo hacen falta en algunos PDFs (CJK, fuentes
// estándar, decodificadores). Si no hay red, pdf.js sigue con lo demás.
const PDFJS_RES = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
const pdfParams = (extra) => ({
  cMapUrl: PDFJS_RES + 'cmaps/',
  cMapPacked: true,
  standardFontDataUrl: PDFJS_RES + 'standard_fonts/',
  wasmUrl: PDFJS_RES + 'wasm/',
  ...extra,
});

const $ = (s) => document.querySelector(s);
const TYPES = ['Manga', 'Manhwa', 'Novela', 'Otro'];
const THEMES = [['Noche', '#0b0d10'], ['Negro', '#000'], ['Papel', '#d9d3c3']];
const IMG_FILTERS = {
  normal: ['Normal', 'none'],
  invert: ['Invertida', 'invert(1) hue-rotate(180deg)'],
  sepia: ['Sepia', 'sepia(.55) contrast(.96) brightness(1.02)'],
  soft: ['Suave', 'brightness(.88) contrast(.94)'],
  contrast: ['Contraste', 'contrast(1.18)'],
};
const DEF = {
  roots: [], theme: 0, mode: 'auto', fit: 'page', rtlManga: true, cover: true,
  tap: false, wake: true, auto: true, casc: true, autoNext: false, app: 'dark',
  ac: '#f05252', cw: 110, cont: true, sort: 'recent', zw: 1, side: false,
  stream: false, img: 'normal', coverAuto: true,
};

// ---------- almacenamiento ----------
// cfg (pequeño) en localStorage; db/lib/localLib/cachés en IndexedDB.
// Se migra solo desde la v1 y se conservan la misma base y claves.
const LS = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const SV = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch { status('Almacenamiento lleno: libera espacio'); return false; }
};

let idbPromise = null;
function openIdb() {
  if (!idbPromise) {
    idbPromise = new Promise((resolve, reject) => {
      const q = indexedDB.open('lector', 2);
      q.onupgradeneeded = () => {
        const d = q.result;
        if (!d.objectStoreNames.contains('pdf')) d.createObjectStore('pdf');
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
      q.onblocked = () => reject(new Error('IndexedDB bloqueado por otra pestaña'));
    }).catch((e) => { idbPromise = null; throw e; });
  }
  return idbPromise;
}
// Ejecuta una petición y espera a que la transacción confirme, no solo
// a que la petición responda.
async function idbTx(store, mode, fn) {
  const d = await openIdb();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    let result;
    let req;
    try { req = fn(t.objectStore(store)); } catch (e) { reject(e); return; }
    if (req) {
      req.onsuccess = () => { result = req.result; };
      req.onerror = () => reject(req.error);
    }
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transacción cancelada'));
  });
}
const pdfGet = (id) => idbTx('pdf', 'readonly', (o) => o.get(id));
const pdfPut = (id, blob) => idbTx('pdf', 'readwrite', (o) => o.put(blob, id));
const pdfDel = (id) => idbTx('pdf', 'readwrite', (o) => o.delete(id));
const pdfKeys = () => idbTx('pdf', 'readonly', (o) => o.getAllKeys());
// Cuenta y suma tamaños con cursor, sin cargar todos los PDF en memoria.
async function pdfStats() {
  const d = await openIdb();
  return new Promise((resolve, reject) => {
    let count = 0;
    let total = 0;
    const req = d.transaction('pdf').objectStore('pdf').openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve({ count, total }); return; }
      count++;
      total += cursor.value?.size || 0;
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}
const kvGet = (k) => idbTx('kv', 'readonly', (o) => o.get(k)).catch(() => undefined);
const kvSet = (k, v) => idbTx('kv', 'readwrite', (o) => o.put(v, k));

// Escrituras KV agrupadas: el progreso se guarda en memoria al instante
// y en IndexedDB como mucho cada 250 ms por clave.
const kvTimers = new Map();
const kvPending = new Map();
// replace=true: escritura autoritativa (sync completo, borrado explícito,
 // importar reemplazando). Sin él, flushKV fusiona por unión con lo
 // almacenado y los borrados resucitaban al recargar.
function saveKV(key, value, replace = false) {
  kvPending.set(key, { value, replace });
  clearTimeout(kvTimers.get(key));
  kvTimers.set(key, setTimeout(() => flushKV(key), 250));
}
const mergeLibUnion = (a, b) => {
  const out = sanitizeLib(a);
  const byId = new Map(out.map((x) => [x.id, x]));
  for (const saga of sanitizeLib(b)) {
    const cur = byId.get(saga.id);
    if (!cur) { out.push(saga); byId.set(saga.id, saga); continue; }
    const vols = new Map(cur.vols.map((v) => [v.id, v]));
    for (const v of saga.vols) if (!vols.has(v.id)) cur.vols.push(v);
    cur.vols.sort(nat);
  }
  return out.sort(nat);
};
async function flushKV(key) {
  if (!kvPending.has(key)) return;
  const pendiente = kvPending.get(key);
  let value = pendiente?.value;
  const replace = !!pendiente?.replace;
  kvPending.delete(key);
  try {
    // Dos pestañas: re-leer y fusionar antes de persistir para no pisar
    // lo que la otra guardó mientras esta tenía datos viejos en memoria.
    const stored = await kvGet(key);
    if (stored !== undefined && !replace) {
      if (key === 'db') { mergeDb(value, stored); if (value === db) renderSoon(); }
      else if (key === 'lib' || key === 'localLib') {
        value = mergeLibUnion(value, stored);
        if (key === 'localLib') {
          value = value
            .map((x) => ({ ...x, vols: x.vols.filter((v) => !localDeleted[v.id]) }))
            .filter((x) => x.vols.length && !localDeleted[x.id]);
          localLib = value;
        }
      }
      else if (key === 'ac' || key === 'dx') {
        value = [...new Set([...(Array.isArray(value) ? value : []),
          ...(Array.isArray(stored) ? stored : [])])];
      }
    }
    await kvSet(key, value);
    broadcastState(key);
  } catch {
    // Sin IndexedDB se cae a localStorage para no perder el dato.
    if (key !== 'db' || JSON.stringify(value).length < 3_500_000) SV(key, value);
    broadcastState(key);
  }
}
const flushAllKV = () => Promise.all([...kvPending.keys()].map(flushKV));

// ---------- estado ----------
let cfgBase = null; // foto del último cfg guardado/recargado
function sanitizeCfg(raw) {
  const c = { ...DEF, ...(raw && typeof raw === 'object' ? raw : {}) };
  delete c.clientId; // el OAuth va por el Worker; el campo antiguo no servía
  if (c.root && !c.roots?.length) c.roots = [{ id: c.root, type: '' }];
  delete c.root;
  c.roots = normalizeRoots(Array.isArray(c.roots) ? c.roots : [], TYPES).roots;
  if (!IMG_FILTERS[c.img]) c.img = 'normal';
  if (!/^#[0-9a-f]{6}$/i.test(c.ac || '')) c.ac = DEF.ac;
  if (!['auto', 'single', 'double', 'scroll'].includes(c.mode)) c.mode = 'auto';
  if (!['page', 'width'].includes(c.fit)) c.fit = 'page';
  if (!['dark', 'black', 'light'].includes(c.app)) c.app = 'dark';
  if (!['recent', 'name', 'progress'].includes(c.sort)) c.sort = 'recent';
  c.theme = Math.min(2, Math.max(0, Math.floor(Number(c.theme)) || 0));
  c.cw = ({ 100: 92, 130: 110, 170: 140 })[Number(c.cw)] || ([92, 110, 140].includes(Number(c.cw)) ? Number(c.cw) : DEF.cw);
  if (c.ac === '#7aa2ff') c.ac = DEF.ac; // acento antiguo -> rojo AnimeAV1
  c.zw = Math.min(3, Math.max(0.5, Number(c.zw) || 1));
  for (const k of ['rtlManga', 'cover', 'tap', 'wake', 'auto', 'casc', 'autoNext', 'cont', 'side', 'stream', 'coverAuto']) {
    c[k] = !!c[k];
  }
  const ft = {};
  if (raw && typeof raw === 'object' && raw._ft && typeof raw._ft === 'object') {
    for (const [k, v] of Object.entries(raw._ft).slice(0, 64)) {
      if (Number(v)) ft[k] = Number(v);
    }
  }
  c._ft = ft;
  return c;
}
// Guardar cfg por campos: si otra pestaña cambió un campo después,
// ese campo gana; los campos cambiados aquí se sellan con su fecha.
function saveCfg() {
  const stored = sanitizeCfg(LS('cfg'));
  // Primero sellar lo cambiado en esta pestaña desde la última foto,
  // luego fusionar por campos con lo que haya guardado otra pestaña.
  const stampedLocal = stampCfg(cfgBase || stored, cfg);
  const merged = mergeCfg(stampedLocal, stored);
  cfg = sanitizeCfg(merged);
  cfg._ft = merged._ft;
  cfgBase = JSON.parse(JSON.stringify(cfg));
  SV('cfg', cfg);
  broadcastState('cfg');
  return cfg;
}
let cfg = sanitizeCfg(LS('cfg'));
cfgBase = JSON.parse(JSON.stringify(cfg));

let db = emptyDb();
let driveLib = [];
let localLib = [];
let lib = [];
let pfid = null;
let off = new Set();          // PDFs presentes en IndexedDB
let AC = [];                  // caché automática (máx. 3, expulsable)
let DX = new Set();           // descargas fijadas por el usuario
let token = null;
let tokExp = 0;
let authInteractive = true;
let lastSync = 0;
let pendingSync = false;
let localDeleted = {}; // ids locales quitados de este dispositivo -> fecha
let offKnown = false;  // pdfKeys funcionó: se puede podar DX/AC
const F = { q: '', type: '', st: '', fav: false, sort: cfg.sort };
let R = null;                 // lector abierto
let cur = null;               // saga abierta en la ficha
let lastFocus = null;
let ready = false;            // loadState terminado y drop listo
let panelVisible = true;      // aviso de la carcasa (panel-visible)
let shellTema = '';           // tema que manda la carcasa, si lo manda
// Personalización compartida (animeBibliotecaPrefsV1): si existe, manda
// sobre la apariencia local de Ajustes; el fondo del lector (cfg.theme)
// nunca se toca desde aquí. Sin prefs, defaults AnimeAV1 sembrados
// desde cfg para no perder el tema/acento que ya tuviera el usuario.
let prefsActive = false;
let vistaOverride = '';       // alternar rejilla/lista en esta sesión
const seedPrefs = () => normalizePrefs({
  apariencia: { tema: cfg.app, acento: cfg.ac, densidad: 'normal' },
  biblioteca: { tamanoPortadas: cfg.cw },
});
let curPrefs = seedPrefs();
const inShell = window.parent !== window;
const tabId = Math.random().toString(36).slice(2);
let bc = null;
try { bc = new BroadcastChannel('biblioteca-drive'); } catch { /* sin BC: queda storage */ }
function broadcastState(key) {
  try { bc?.postMessage({ tab: tabId, key }); } catch { /* canal cerrado */ }
}
const postShell = (type, extra = {}) => {
  if (inShell) {
    try { parent.postMessage({ source: 'anime-biblioteca', type, panel: 'biblioteca', ...extra }, location.origin); } catch { /* carcasa cerrada */ }
  }
};
let cfgDirty = false;
let renderTimer = 0;
function renderSoon() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { if (ready && !R) render(); }, 120);
}

const sm = (id) => db.sagas[id] || {};
const vs = (id) => db.vols[id] || {};
const typeOf = (s) => sm(s.id).type || s.rt || '';
const isLoc = (id) => String(id).startsWith('local:');
const allLib = () => {
  const m = new Map();
  [...localLib, ...driveLib.filter((s) => !isLoc(s.id))].forEach((s) => m.set(s.id, s));
  return [...m.values()].sort(nat);
};
const refreshLib = () => { lib = allLib(); return lib; };

const status = (t, ms = 3500, important = false) => {
  const el = $('#ss');
  el.textContent = t;
  // Avisos importantes también a la carcasa: dentro del iframe el
  // toast propio puede quedar bajo las pestañas de la app combinada.
  if (t && (important || ms >= 5000)) postShell('toast', { msg: t });
  if (t) setTimeout(() => { if (el.textContent === t) el.textContent = ''; }, ms);
};
// Aviso con «Deshacer» (cascada de leído, etc.).
function statusUndo(t, undo) {
  const el = $('#ss');
  el.textContent = t + ' ';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'undoBtn';
  b.textContent = 'Deshacer';
  b.onclick = () => { el.textContent = ''; undo(); };
  el.appendChild(b);
  postShell('toast', { msg: t });
  setTimeout(() => { if (el.contains(b)) el.textContent = ''; }, 9000);
}

function resolvedTema() {
  if (prefsActive) {
    return curPrefs.tema === 'auto'
      ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : curPrefs.tema;
  }
  return shellTema || cfg.app;
}
function look() {
  // En la app combinada, si Biblioteca aún no tiene ajustes propios en este
  // origen, sigue el tema de AnimeAV1 para que los paneles congenien.
  // Con personalización compartida manda ella, no el tema suelto.
  if (!prefsActive) {
    try {
      if (!localStorage.getItem('cfg')) {
        const tema = localStorage.getItem('tema') || 'auto';
        cfg.app = tema === 'light' || tema === 'dark' ? tema
          : matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      }
    } catch (e) {}
  }
  const h = document.documentElement;
  const tema = resolvedTema();
  const acento = prefsActive
    ? (PREFS_ACENTOS[curPrefs.acentoNombre]?.[tema === 'light' ? 'claro' : 'oscuro']
      || curPrefs.acento)
    : cfg.ac;
  const cw = prefsActive ? curPrefs.tamanoPortadas : cfg.cw;
  const n = parseInt(acento.slice(1), 16);
  h.classList.toggle('en-carcasa', inShell);
  h.dataset.t = tema;
  h.dataset.densidad = curPrefs.densidad;
  h.dataset.layoutObras = vistaOverride || curPrefs.layoutObras;
  h.dataset.layoutVolumenes = curPrefs.layoutVolumenes;
  h.dataset.sombra = curPrefs.sombraTarjetas;
  h.dataset.borde = curPrefs.bordeTarjetas;
  h.dataset.cw = String(cw);
  h.style.setProperty('--ac', acento);
  h.style.setProperty('--cover-w', cw + 'px');
  h.style.setProperty('--card-radius', curPrefs.radioTarjetas + 'px');
  h.style.setProperty('--on', 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 150 ? '#0b1020' : '#fff');
  document.querySelector('meta[name=theme-color]').content =
    { dark: '#0a0e1a', black: '#000', light: '#f6f2fa' }[tema] || '#0a0e1a';
  // El lector conserva su fondo (cfg.theme, en ui()) y su filtro de
  // imagen: la personalización solo cambia la apariencia de la app.
  $('#reader').style.setProperty('--imgf', IMG_FILTERS[cfg.img][1]);
  updateColumns();
}
// Columnas adaptativas: según ancho disponible y tamaño de portada;
// si prefs fija columnas, es el máximo y en pantallas estrechas se
// reduce para que la portada no baje de ~72px.
function updateColumns() {
  const gap = { compacta: 5, normal: 7, comoda: 12 }[curPrefs.densidad] || 7;
  const w = Math.max(240, Math.min(innerWidth, 1400) - 24);
  const cover = prefsActive ? curPrefs.tamanoPortadas : cfg.cw;
  const auto = Math.min(12, Math.max(w >= 320 ? 2 : 1,
    Math.floor((w + gap) / (cover + gap))));
  const maxFit = Math.max(1, Math.floor((w + gap) / (72 + gap)));
  const cols = curPrefs.columnas
    ? Math.min(curPrefs.columnas, maxFit) : auto;
  const vw = Math.max(240, Math.min(680, innerWidth - 24) - 36);
  const autoVol = Math.min(4, Math.max(1, Math.floor((vw + gap) / 190)));
  const volCols = curPrefs.columnasVolumenes
    ? Math.min(curPrefs.columnasVolumenes,
      Math.max(1, Math.floor((vw + gap) / 140))) : autoVol;
  const h = document.documentElement;
  h.style.setProperty('--cols', String(cols));
  h.style.setProperty('--vol-cols', String(volCols));
}
function applyQuickActions() {
  let list = curPrefs.accionesRapidas;
  // Nunca dejar la cabecera sin salida: si la lista queda vacía se
  // conservan Personalizar y Ajustes.
  if (!list.length) list = ['personalizar', 'ajustes'];
  document.querySelectorAll('[data-qa]').forEach((el) => {
    // La búsqueda vive en la fila de filtros, como en Anime: siempre
    // visible, ya no es una acción rápida ocultable de cabecera.
    if (el.id === 'q') { el.hidden = false; el.style.order = ''; return; }
    const i = list.indexOf(el.dataset.qa);
    el.hidden = i < 0;
    el.style.order = String(i + 2);
  });
  const fav = $('#qaFav');
  if (fav) {
    fav.setAttribute('aria-pressed', String(F.fav));
    fav.classList.toggle('on', F.fav);
  }
  const view = $('#qaView');
  if (view) {
    view.textContent = (vistaOverride || curPrefs.layoutObras) === 'lista' ? '▦' : '☰';
  }
}
// Aplica prefs compartidas en vivo. raw=null (clave borrada) vuelve a
// la apariencia local de cfg. No guarda nada: ni cfg, ni db, ni progreso.
function mergeStoredExtended(raw) {
  // theme.js ya persiste la rama paneles.biblioteca; si un mensaje
  // antiguo no la trae (ni las formas extendidas viejas), se conservan
  // los campos guardados en vez de perderlos.
  const stored = readStoredPrefs();
  if (!stored || stored === raw) return raw;
  const out = { ...raw };
  if (stored.paneles && !out.paneles) out.paneles = stored.paneles;
  if (stored.biblioteca && !out.biblioteca) out.biblioteca = stored.biblioteca;
  if (stored.accionesRapidas?.biblioteca && !out.accionesRapidas?.biblioteca) {
    out.accionesRapidas = { biblioteca: stored.accionesRapidas.biblioteca };
  }
  if (stored.menus?.biblioteca && !out.menus?.biblioteca) {
    out.menus = { ...(out.menus || {}), biblioteca: stored.menus.biblioteca };
  }
  if (stored.atajos && typeof stored.atajos === 'object') {
    out.atajos = { ...stored.atajos, ...(out.atajos || {}) };
  }
  return out;
}
function applyPrefs(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    prefsActive = false;
    curPrefs = seedPrefs();
  } else {
    // Mensaje parcial (parcial:true) se fusiona sobre lo vigente; el
    // objeto completo se normaliza con defaults AnimeAV1.
    const partial = raw.parcial === true || raw.partial === true;
    curPrefs = normalizePrefs(mergeStoredExtended(raw),
      partial ? curPrefs : undefined);
    prefsActive = true;
  }
  vistaOverride = '';
  look();
  applyQuickActions();
  const note = $('#prefsNote');
  if (note) note.hidden = !prefsActive;
  if (prefsActive) {
    // Reflejar en Ajustes lo que manda Personalizar, sin guardarlo en cfg.
    const app = $('#s_app'); if (app) app.value = resolvedTema();
    const ac = $('#s_ac'); if (ac) ac.value = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || curPrefs.acento;
    const cw = $('#s_cw');
    if (cw) cw.value = String([92, 110, 140].reduce((best, v) =>
      Math.abs(v - curPrefs.tamanoPortadas) < Math.abs(best - curPrefs.tamanoPortadas)
        ? v : best, 110));
  }
  return curPrefs;
}
function readStoredPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw || raw.length > 100000) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed : null;
  } catch { return null; }
}
function openPersonalizar() {
  const dlg = $('#cfgd');
  if (dlg?.open) dlg.close();
  postShell('abrir-personalizacion');
  if (!inShell) {
    status('La personalización se abre desde la app combinada', 5000);
  }
}
try {
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (prefsActive && curPrefs.tema === 'auto') look();
  });
} catch { /* sin matchMedia: queda el tema resuelto al aplicar */ }

async function loadState() {
  const keys = ['db', 'lib', 'localLib', 'pfid', 'ac', 'dx', 'pendingSync', 'lastSync', 'localDeleted'];
  const stored = {};
  await Promise.all(keys.map(async (k) => { stored[k] = await kvGet(k); }));
  const migrated = LS('kvMigrated');
  // Si tras migrar aparece un valor en localStorage es del fallback por
  // fallo de IndexedDB (o de una vuelta a la v1): es más nuevo que el de IDB.
  const pick = (k) => {
    const ls = LS(k);
    if (migrated && ls !== null && ls !== undefined) return ls;
    return stored[k] !== undefined ? stored[k] : ls;
  };
  db = sanitizeDb(pick('db'));
  driveLib = sanitizeLib(pick('lib'));
  localLib = sanitizeLib(pick('localLib'));
  pfid = pick('pfid') || null;
  AC = Array.isArray(pick('ac')) ? [...new Set(pick('ac'))] : [];
  DX = new Set(Array.isArray(pick('dx')) ? pick('dx') : []);
  pendingSync = !!pick('pendingSync');
  localDeleted = pick('localDeleted') && typeof pick('localDeleted') === 'object'
    ? pick('localDeleted') : {};
  lastSync = Number(pick('lastSync')) || 0;
  refreshLib();
  try { off = new Set(await pdfKeys()); offKnown = true; } catch { off = new Set(); }
  pruneCacheLists();
  if (pruneTombstones(db)) saveKV('db', db);
  // Migración v1 -> v2: guardar en IndexedDB y liberar localStorage.
  if (!migrated) {
    try {
      await Promise.all([
        kvSet('db', db), kvSet('lib', driveLib), kvSet('localLib', localLib),
        kvSet('pfid', pfid), kvSet('ac', AC), kvSet('dx', [...DX]),
      ]);
      SV('kvMigrated', 1);
      for (const k of ['db', 'lib', 'localLib', 'pfid', 'ac', 'dx']) localStorage.removeItem(k);
    } catch { /* se sigue con localStorage como reserva */ }
  } else {
    // Limpiar valores de fallback ya leídos si IndexedDB vuelve a funcionar.
    for (const k of keys) {
      if (LS(k) === null || LS(k) === undefined) continue;
      try {
        await kvSet(k, pick(k));
        localStorage.removeItem(k);
      } catch { /* se conserva el fallback */ }
    }
  }
}

// ---------- Google Drive / OAuth ----------
const AUTH_WORKER = 'https://frosty-mode-79db.unaxmenendez.workers.dev';
const CLIENT_ID = '123415018434-trh4mfqppilq6t9lqoe3cvipo1red7id.apps.googleusercontent.com';
void CLIENT_ID; // referencia del proyecto OAuth; el token lo da el Worker

async function fetchTimeout(url, opts = {}, ms = 30000) {
  if (!ms) return fetch(url, opts);
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: opts.signal || c.signal });
  } catch (e) {
    if (e.name === 'AbortError' && !opts.signal?.aborted) throw new Error('La petición tardó demasiado');
    throw e;
  } finally { clearTimeout(t); }
}

async function auth(interactive = authInteractive) {
  if (token && Date.now() < tokExp - 60000) return token;
  const r = await fetchTimeout(AUTH_WORKER + '/api/token', { credentials: 'include' }, 15000);
  if (r.ok) {
    const data = await r.json();
    if (!data.access_token) throw new Error('El Worker no devolvió un token de acceso');
    token = data.access_token;
    tokExp = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    return token;
  }
  if (interactive) {
    // Dentro de la carcasa, el login de Google no puede completarse en
    // el iframe (cookies de terceros / X-Frame-Options): se navega la
    // ventana principal, con aviso, y al volver se re-sincroniza.
    if (inShell && !confirm('Para conectar Google Drive hay que iniciar sesión en la ventana principal de la app. Al terminar volverás aquí y podrás sincronizar. ¿Continuar?')) {
      const err = new Error('Inicio de sesión cancelado');
      err.code = 'no-session';
      throw err;
    }
    try { (inShell ? window.top : window).location.href = AUTH_WORKER + '/oauth/start'; }
    catch { location.href = AUTH_WORKER + '/oauth/start'; }
    // La página se va; esta promesa no debe seguir ejecutando nada.
    return new Promise(() => {});
  }
  const err = new Error('No hay una sesión de Google activa');
  err.code = 'no-session';
  throw err;
}

const abortError = () => {
  const e = new Error('Cancelado');
  e.name = 'AbortError';
  return e;
};
async function g(u, o = {}, retry = 1, interactive = authInteractive) {
  if (o.signal?.aborted) throw abortError();
  const t = await auth(interactive);
  if (o.signal?.aborted) throw abortError();
  const url = u.startsWith('http') ? u : 'https://www.googleapis.com/drive/v3/' + u;
  const isDownload = url.includes('alt=media') && (!o.method || o.method === 'GET');
  const r = await fetchTimeout(url, {
    ...o,
    headers: { ...o.headers, Authorization: 'Bearer ' + t },
  }, isDownload ? 0 : 30000);
  if (r.status === 401 && retry) { token = null; tokExp = 0; return g(u, o, 0, interactive); }
  if (!r.ok) {
    let msg = 'Drive ' + r.status;
    try {
      const j = await r.clone().json();
      if (j?.error?.message) msg += ': ' + j.error.message;
    } catch { /* respuesta sin JSON */ }
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return r;
}

const DRIVE_FIELDS = 'nextPageToken,files(id,name,mimeType,thumbnailLink,size,modifiedTime,md5Checksum,shortcutDetails(targetId,targetMimeType))';
async function list(q) {
  const out = [];
  let pt = '';
  do {
    const url = 'files?pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true'
      + '&fields=' + encodeURIComponent(DRIVE_FIELDS)
      + '&q=' + encodeURIComponent(q)
      + (pt ? '&pageToken=' + encodeURIComponent(pt) : '');
    const r = await (await g(url)).json();
    out.push(...(r.files || []));
    pt = r.nextPageToken;
  } while (pt);
  return out;
}

// Concurrencia limitada para no disparar decenas de listados a la vez.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const at = i++;
      out[at] = await fn(items[at], at);
    }
  }));
  return out;
}

const FOLDER = 'application/vnd.google-apps.folder';
const PDF_MIME = 'application/pdf';
const isFolder = (f) => f.mimeType === FOLDER || f.shortcutDetails?.targetMimeType === FOLDER;
const isPdf = (f) => f.mimeType === PDF_MIME || f.shortcutDetails?.targetMimeType === PDF_MIME;
const realId = (f) => f.shortcutDetails?.targetId || f.id;
const volOf = (f, prefix = '') => ({
  id: realId(f),
  name: (prefix ? prefix + ' / ' : '') + cleanPdfName(f.name),
  thumb: f.thumbnailLink || '',
  size: Number(f.size) || 0,
  modifiedTime: f.modifiedTime || '',
  md5: f.md5Checksum || '',
});

// PDFs de una obra, incluyendo subcarpetas (con su nombre como prefijo).
// Si una subcarpeta falla o se pasa la profundidad, se conservan los
// volúmenes anteriores de esa rama: la saga queda completa, no recortada.
async function collectVols(folderId, prefix, depth, warnings, oldVols = []) {
  const oldBranch = () => oldVols.filter((v) =>
    !prefix || v.name === prefix || v.name.startsWith(prefix + ' / '));
  let items;
  try {
    items = await list(`'${folderId}' in parents and trashed=false`);
  } catch (e) {
    warnings.push(e.message);
    return { vols: oldBranch(), complete: false };
  }
  let complete = true;
  const vols = items.filter(isPdf).map((f) => volOf(f, prefix));
  const subs = items.filter(isFolder);
  if (depth < 4) {
    const nested = await mapLimit(subs, 4, (f) =>
      collectVols(realId(f), prefix ? prefix + ' / ' + f.name : f.name, depth + 1, warnings, oldVols));
    for (const r of nested) {
      if (!r.complete) complete = false;
      vols.push(...r.vols);
    }
  } else if (subs.length) {
    complete = false;
    warnings.push(`«${prefix || 'Obra'}» tiene subcarpetas más profundas de lo que se lee (4 niveles); se conservan los volúmenes anteriores de esa rama.`);
    for (const f of subs) {
      const subPrefix = prefix ? prefix + ' / ' + f.name : f.name;
      vols.push(...oldVols.filter((v) => v.name.startsWith(subPrefix + ' / ')));
    }
  }
  // Primero los volúmenes de la carpeta principal y después los de
  // subcarpetas, para que un extra no se abra antes que el Vol 1.
  const dedup = [...new Map(vols.map((v) => [v.id, v])).values()];
  dedup.sort((a, b) =>
    (a.name.includes(' / ') ? 1 : 0) - (b.name.includes(' / ') ? 1 : 0) || nat(a, b));
  return { vols: dedup, complete };
}

let syncPromise = null;
function sync(interactive = true) {
  if (syncPromise) return syncPromise;
  syncPromise = doSync(interactive).finally(() => { syncPromise = null; });
  return syncPromise;
}

async function doSync(interactive) {
  if (!cfg.roots.length) {
    status('Añade una carpeta de Drive en Ajustes para sincronizar', 5000);
    return false;
  }
  const prev = authInteractive;
  authInteractive = interactive;
  const warnings = [];
  try {
    status('Sincronizando…', 60000);
    const res = [];
    const seen = new Set();
    const add = (x) => { if (!seen.has(x.id) && x.vols.length) { seen.add(x.id); res.push(x); } };
    const failedRoots = new Set();
    for (const root of cfg.roots) {
      if (!/^[\w-]+$/.test(root.id)) {
        warnings.push('Ruta de Drive no válida: ' + root.id);
        failedRoots.add(root.id);
        continue;
      }
      let items;
      try {
        items = await list(`'${root.id}' in parents and trashed=false`);
      } catch (e) {
        warnings.push(e.message);
        failedRoots.add(root.id);
        continue;
      }
      const folders = items.filter(isFolder);
      const sagas = await mapLimit(folders, 4, async (f) => {
        const old = driveLib.find((x) => x.id === realId(f));
        const { vols, complete } = await collectVols(realId(f), '', 0, warnings, old?.vols || []);
        if (!complete && old) {
          // Sync parcial: la saga conserva todos sus volúmenes
          // anteriores además de los recién listados.
          const byId = new Map(vols.map((v) => [v.id, v]));
          for (const v of old.vols) if (!byId.has(v.id)) byId.set(v.id, v);
          return { id: realId(f), name: f.name, rt: root.type, rootId: root.id, vols: [...byId.values()] };
        }
        if (!vols.length && old && !complete) return { ...old, rootId: root.id };
        return { id: realId(f), name: f.name, rt: root.type, rootId: root.id, vols };
      });
      sagas.filter(Boolean).forEach(add);
      items.filter(isPdf).forEach((p) =>
        add({ id: realId(p), name: cleanPdfName(p.name), rt: root.type, rootId: root.id, vols: [volOf(p)] }));
    }
    // Raíces que fallaron: sus obras anteriores se quedan en la biblioteca.
    for (const old of driveLib) {
      if (old.rootId && failedRoots.has(old.rootId)) add(old);
      else if (!old.rootId && failedRoots.size && !seen.has(old.id) && !res.length) add(old);
    }
    if (res.length || !warnings.length) {
      const rootIds = new Set(cfg.roots.map((r) => r.id));
      driveLib = res.filter((x) => !x.rootId || rootIds.has(x.rootId)).sort(nat);
      saveKV('lib', driveLib, true);
      refreshLib();
    }
    await pull(interactive);
    await pushNow();
    refreshLib();
    render();
    lastSync = Date.now();
    saveKV('lastSync', lastSync);
    status(warnings.length
      ? `Sincronizado con avisos; se conservó lo anterior de lo que falló: ${warnings[0]}`
      : 'Sincronizado', warnings.length ? 6000 : 3500);
    return true;
  } catch (e) {
    if (e.code === 'no-session' && !interactive) {
      status('');
      updateConnInfo(false);
    } else {
      status('Error: ' + e.message, 6000);
    }
    render();
    return false;
  } finally {
    authInteractive = prev;
    if (token) updateConnInfo();
  }
}

async function pull(interactive = false) {
  const files = (await (await g(
    'files?spaces=appDataFolder&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&q='
    + encodeURIComponent("name='lector.json'"),
    {}, 1, interactive,
  )).json()).files || [];
  if (!files.length) return null;
  pfid = files[0].id;
  saveKV('pfid', pfid);
  let mergedAny = null;
  // Si una carrera creó varios lector.json, se fusionan todos antes
  // de subir: ninguno pisa a los demás.
  for (const file of files) {
    const text = await (await g('files/' + file.id + '?alt=media', {}, 1, interactive)).text();
    let remote = null;
    try { remote = JSON.parse(text); } catch { /* corrupto: abajo */ }
    const valid = remote && typeof remote === 'object'
      && (remote.sagas === undefined || (remote.sagas && typeof remote.sagas === 'object'))
      && (remote.vols === undefined || (remote.vols && typeof remote.vols === 'object'));
    if (!valid) {
      // Remoto corrupto: copia de respaldo en Drive antes de tocar
      // nada. Si el respaldo falla, se aborta para no destruirlo.
      const name = 'lector-corrupto-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
      await g('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
        method: 'POST',
        headers: { 'Content-Type': 'multipart/related; boundary=bd' },
        body: `--bd\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--bd\r\nContent-Type: application/json\r\n\r\n${text}\r\n--bd--`,
      }, 1, interactive);
      status('El progreso guardado en Drive estaba corrupto: se guardó una copia de respaldo y se recuperará desde este dispositivo', 8000, true);
      continue;
    }
    mergeDb(db, remote);
    mergedAny = remote;
  }
  saveKV('db', db);
  return mergedAny;
}

const stableDb = (value) => {
  const parsed = JSON.parse(dbForSync(value));
  const sort = (v) => (Array.isArray(v)
    ? v.map(sort)
    : (v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]))
      : v));
  return JSON.stringify(sort(parsed));
};

// Subidas en cola: nunca dos a la vez, y siempre bajar antes de subir
// para no pisar cambios de otro dispositivo.
let pushChain = Promise.resolve();
function pushNow() {
  const run = async () => {
    // Siempre bajar y fusionar antes de subir, también al cerrar:
    // subir sin revisar pisaría el progreso de otro dispositivo.
    // Si la bajada falla, no se sube y queda pendingSync.
    await pull(false);
    const upload = async () => {
      const body = dbForSync(db);
      if (pfid) {
        await g(`https://www.googleapis.com/upload/drive/v3/files/${pfid}?uploadType=media`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body,
        }, 1, false);
      } else {
        const r = await g(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
          {
            method: 'POST',
            headers: { 'Content-Type': 'multipart/related; boundary=bd' },
            body: `--bd\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name: 'lector.json', parents: ['appDataFolder'] })}\r\n--bd\r\nContent-Type: application/json\r\n\r\n${body}\r\n--bd--`,
          }, 1, false);
        pfid = (await r.json()).id;
        saveKV('pfid', pfid);
      }
    };
    await upload();
    // Verificación: si otro dispositivo subió a la vez, su versión ha
    // pisado la nuestra; al bajarla y fusionar, si queda algo nuestro
    // que no está en Drive, se sube ya fusionado (máx. 2 rondas).
    for (let round = 0; round < 2; round++) {
      const remote = await pull(false).catch(() => null);
      if (!remote || stableDb(db) === stableDb(sanitizeDb(remote))) break;
      await upload();
    }
    pendingSync = false;
    pushAttempt = 0;
    firstPendingAt = 0;
    saveKV('pendingSync', false);
    lastSync = Date.now();
    saveKV('lastSync', lastSync);
    broadcastState('pendingSync');
  };
  pushChain = pushChain.then(run, run);
  return pushChain;
}

let pushTimer = 0;
let firstPendingAt = 0;
let pushAttempt = 0;
function schedulePush() {
  pendingSync = true;
  saveKV('pendingSync', true);
  if (!firstPendingAt) firstPendingAt = Date.now();
  clearTimeout(pushTimer);
  // Agrupar 6 s, pero nunca esperar más de 30 s desde el primer cambio.
  pushTimer = setTimeout(() => { pushTimer = 0; flushPush(); },
    nextPushDelay(firstPendingAt, Date.now()));
}
function flushPush() {
  if (!pendingSync && !pushTimer) return Promise.resolve();
  clearTimeout(pushTimer);
  pushTimer = 0;
  firstPendingAt = 0;
  if (!navigator.onLine) { status('Sin conexión: la sincronización queda pendiente', 5000); return Promise.resolve(); }
  return pushNow()
    .then(() => status('Sincronizado'))
    .catch(() => {
      // Backoff con techo; el evento online también reintenta al instante.
      pushAttempt++;
      status('Sincronización pendiente; se reintentará sola', 5000);
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => { pushTimer = 0; flushPush(); },
        backoffDelay(pushAttempt, 5000, 5 * 60 * 1000, Math.random() * 1000));
    });
}
addEventListener('online', () => {
  pushAttempt = 0;
  if (pendingSync && (cfg.roots.length || pfid)) flushPush();
  render(); // portadas que fallaron por red pueden reintentarse
});

// Guardar progreso/metadatos: memoria + IndexedDB al instante,
// Drive agrupado cada 6 s como mucho.
function persist(replaceDb = false) {
  saveKV('db', db, replaceDb);
  if (cfg.roots.length || pfid) schedulePush();
}

// Marca de tiempo por campo para la fusión entre dispositivos.
// Solo se sellan los campos que cambian: abrir/cerrar sin avanzar no
// re-sella el progreso ni retrocede lo leído en otro dispositivo.
function setMeta(id, patch) {
  const next = stampPatch(sm(id), patch);
  if (!next) return false;
  if (db.deleted?.sagas) delete db.deleted.sagas[id];
  db.sagas[id] = next;
  persist();
  return true;
}
function setVol(id, patch) {
  const next = stampPatch(vs(id), patch);
  if (!next) return false;
  if (db.deleted?.vols) delete db.deleted.vols[id];
  db.vols[id] = next;
  persist();
  return true;
}
function applyMarkPlan(plan) {
  let changed = false;
  for (const { id, patch } of plan.patches) {
    const next = stampPatch(vs(id), patch);
    if (next) {
      if (db.deleted?.vols) delete db.deleted.vols[id];
      db.vols[id] = next;
      changed = true;
    }
  }
  if (changed) persist();
  return changed;
}
function undoMarkPlan(undo) {
  for (const { id, prev } of undo) {
    setVol(id, {
      p: prev.p || 1,
      n: prev.n || 0,
      done: !!prev.done,
      ...(prev.o !== undefined ? { o: prev.o } : {}),
    });
  }
  render();
  if (cur && $('#sheetDlg').open) openSheet(cur);
}
// Devuelve el plan aplicado (para confirmación/deshacer en la UI).
function markDone(s, vid, on, { undoToast = false } = {}) {
  const plan = markDonePlan(s.vols, vid, on, cfg.casc, vs);
  if (!plan.patches.length) return plan;
  applyMarkPlan(plan);
  if (undoToast && plan.patches.length > 1) {
    statusUndo(on
      ? `Marcados como leídos ${plan.patches.length} volúmenes`
      : `Desmarcados ${plan.patches.length} volúmenes`,
    () => undoMarkPlan(plan.undo));
  }
  return plan;
}

// ---------- portadas ----------
const hue = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const bigThumb = (t) => (t ? t.replace(/=s\d+(-[a-z]+)?$/, '=s320') : '');
const brokenThumbs = new Set();
function coverSrc(s) {
  const m = sm(s.id);
  if (m.cover) return m.cover;
  const chosen = s.vols.find((v) => v.id === m.cv);
  const candidates = [
    chosen && bigThumb(chosen.thumb),
    m.malCover,
    bigThumb(s.vols[0]?.thumb),
  ].filter(Boolean);
  return candidates.find((u) => !brokenThumbs.has(u)) || '';
}
function coverHtml(s, extra = '', eager = false) {
  const src = coverSrc(s);
  const lista = src && (src.startsWith('data:') || coverMem.has(src)) ? ' class="lista"' : '';
  return `<div class="cv"><span>${esc(s.name)}</span>${
    src ? `<img${lista} loading="${eager ? 'eager' : 'lazy'}"${eager ? ' fetchpriority="high"' : ''} decoding="async" referrerpolicy="no-referrer" src="${esc(src)}" alt="" data-cover-img="${esc(s.id)}">` : ''
  }${extra}</div>`;
}

// Portadas instantáneas, como en AnimeAV1 Tracker: el service worker las
// guarda en una caché local (lector-covers-v1) y aquí se predecodifican
// en segundo plano con límite de descargas, para que al pintar la
// biblioteca ya estén listas y sin fundido.
const coverMem = new Set();       // URLs ya descargadas y decodificadas
const coverImgs = new Map();      // referencias a imágenes predecodificadas
const coverPending = new Set();
let coverSlots = 4;
const coverWaiters = [];
const coverSlot = () => new Promise((res) => {
  if (coverSlots > 0) { coverSlots--; res(); } else coverWaiters.push(res);
});
const coverRelease = () => {
  const next = coverWaiters.shift();
  if (next) next(); else coverSlots++;
};
async function preloadCover(url) {
  if (!url || url.startsWith('data:') || coverMem.has(url) || coverPending.has(url)) return;
  coverPending.add(url);
  await coverSlot();
  try {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    await img.decode();
    coverMem.add(url);
    coverImgs.set(url, img);
    if (coverImgs.size > 120) coverImgs.delete(coverImgs.keys().next().value);
    // Si la tarjeta ya está pintada esperando, se muestra al instante.
    document.querySelectorAll('.cv img:not(.lista)').forEach((el) => {
      if (el.src === url) el.classList.add('lista');
    }); // pocas precargadas: escaneo acotado
  } catch { /* rota o sin red: lo gestiona el error de la tarjeta */ }
  coverRelease();
  coverPending.delete(url);
}
const preloadCovers = (sagas) => {
  for (const s of sagas) preloadCover(coverSrc(s));
};
const typeKey = (s) => ({ Manga: 'manga', Manhwa: 'manhwa', Novela: 'novela', Otro: 'otro' })[typeOf(s)] || 'otro';
const tagHtml = (s) => `<span class="typeTag ${typeKey(s)}">${esc(typeOf(s) || 'Otro')}</span>`;

// Candidatas online: AniList primero (fiable, con CORS) y Jikan/MAL después.
async function findCovers(name, limit = 6) {
  const q = cleanCoverName(name) || name;
  const out = [];
  const seen = new Set();
  let networkError = false;
  const add = (url, title, source) => {
    if (url && !seen.has(url)) { seen.add(url); out.push({ url, title: title || q, source }); }
  };
  try {
    const r = await fetchTimeout('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        query: 'query($s:String){Page(perPage:6){media(search:$s,type:MANGA,sort:SEARCH_MATCH){title{romaji english}coverImage{extraLarge large}}}}',
        variables: { s: q },
      }),
    }, 10000);
    if (r.ok) {
      const j = await r.json();
      for (const m of j?.data?.Page?.media || []) {
        add(m.coverImage?.extraLarge || m.coverImage?.large,
          m.title?.romaji || m.title?.english, 'AniList');
      }
    } else if (r.status === 429 || r.status >= 500) networkError = true;
  } catch { networkError = true; /* se prueba MAL */ }
  if (out.length < limit) {
    try {
      const r = await fetchTimeout(
        `https://api.jikan.moe/v4/manga?q=${encodeURIComponent(q)}&limit=6&sfw=true`, {}, 10000);
      if (r.ok) {
        const j = await r.json();
        for (const m of j?.data || []) {
          add(m.images?.jpg?.large_image_url || m.images?.jpg?.image_url, m.title, 'MAL');
        }
      } else if (r.status === 429 || r.status >= 500) networkError = true;
    } catch { networkError = true; }
  }
  // Sin candidatas por error de red NO es «no existe»: quien llama lo
  // trata como fallo reintentable, nunca como malTried permanente.
  if (!out.length && networkError) throw new Error('Sin conexión con los servicios de portadas');
  return out.slice(0, limit);
}

// Cola de portadas: una a una y con pausa, para no comerse el límite de
// Jikan ni disparar decenas de peticiones al pintar la biblioteca.
const coverQueue = [];
const coverQueued = new Set();
let coverRunning = 0;
function queueCover(s) {
  if (!cfg.coverAuto) return; // búsqueda online desactivable en Ajustes
  const m = sm(s.id);
  const chosen = s.vols.find((v) => v.id === m.cv);
  const chosenOk = chosen && chosen.thumb && !brokenThumbs.has(bigThumb(chosen.thumb));
  if (coverSrc(s) || chosenOk) return;
  if (!coverSearchDue(m, Date.now(), navigator.onLine)) return;
  if (coverQueued.has(s.id)) return;
  coverQueued.add(s.id);
  coverQueue.push(s.id);
  runCoverQueue();
}
async function runCoverQueue() {
  if (coverRunning >= 3) return;
  coverRunning++;
  while (coverQueue.length) {
    const id = coverQueue.shift();
    coverQueued.delete(id);
    const s = lib.find((x) => x.id === id);
    if (s && !coverSrc(s) && coverSearchDue(sm(id), Date.now(), navigator.onLine)) {
      try {
        const found = await findCovers(s.name, 1);
        if (found.length) {
          setMeta(id, { malCover: found[0].url, malTried: false, malTriedAt: 0, malFailAt: 0 });
          preloadCover(found[0].url);
          render();
        } else {
          // No encontrado: caduca a los 30 días, no es para siempre.
          setMeta(id, { malTried: true, malTriedAt: Date.now() });
        }
      } catch {
        // Error de red/servicio: reintento en unas horas, sin marcar
        // la obra como «sin portada» de forma permanente.
        setMeta(id, { malFailAt: Date.now() });
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  coverRunning--;
}

// Portada desde un tomo: miniatura de Drive o primera página del PDF guardado.
async function volCover(s, vid) {
  const v = s.vols.find((x) => x.id === vid);
  if (!v) return;
  if (v.thumb && !brokenThumbs.has(bigThumb(v.thumb))) {
    setMeta(s.id, { cv: vid, cover: '', malCover: '', malTried: true });
    return;
  }
  const blob = await pdfGet(vid);
  if (!blob) throw new Error('el PDF no está en este dispositivo');
  const url = URL.createObjectURL(toBlob(blob));
  let pdf = null;
  try {
    pdf = await (await cargarPdfjs()).getDocument(pdfParams({ url })).promise;
    const pg = await pdf.getPage(1);
    const vp0 = pg.getViewport({ scale: 1 });
    const k = 400 / vp0.width;
    const vp = pg.getViewport({ scale: k });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    setMeta(s.id, { cv: vid, cover: c.toDataURL('image/jpeg', 0.8), malCover: '', malTried: true });
  } finally {
    try { await pdf?.destroy(); } catch { /* ya cerrado */ }
    URL.revokeObjectURL(url);
  }
}

// ---------- biblioteca ----------
function stat(s) {
  const done = s.vols.filter((v) => vs(v.id).done).length;
  const started = s.vols.filter((v) => vs(v.id).p > 1 || vs(v.id).done).length;
  const part = s.vols.length
    ? s.vols.reduce((a, v) => {
      const x = vs(v.id);
      return a + (x.done ? 1 : x.n ? Math.min(1, (x.p - 1) / x.n) : 0);
    }, 0) / s.vols.length
    : 0;
  return {
    done,
    pct: Math.round(part * 100),
    state: s.vols.length && done === s.vols.length ? 'done' : started ? 'reading' : 'new',
  };
}
function resumeVol(s) {
  return pickResumeVol(s?.vols, sm(s?.id).lv, vs);
}
const lastT = (s) => Math.max(0, ...s.vols.map((v) => vs(v.id).t || 0));
function resumeSub(s) {
  const r = resumeVol(s);
  if (!r) return '';
  const x = vs(r.id);
  if (x.p > 1 && !x.done) {
    return `<div class="sub">${s.vols.length > 1 ? esc(r.name) + ' · ' : ''}pág. ${x.p}${x.n ? '/' + x.n : ''}</div>`;
  }
  return '';
}

let coverObserver = null;
let tiposAbierto = false;
// Filtros como los del panel Anime: chips de estado con contador
// (Todo · Sin empezar · Leyendo · Terminados · ♥ Favoritos) y fila
// Buscar · Tipo · Orden; el tipo se elige en un panel bajo la fila,
// como los géneros en Anime. Solo se repintan chips y panel: la
// búsqueda y el orden son nodos fijos y conservan foco y selección.
function renderFiltros() {
  const cuentas = { '': lib.length, new: 0, reading: 0, done: 0, fav: 0 };
  const porTipo = { '': lib.length };
  for (const s of lib) {
    cuentas[stat(s).state]++;
    if (sm(s.id).fav) cuentas.fav++;
    const t = typeOf(s);
    if (t) porTipo[t] = (porTipo[t] || 0) + 1;
  }
  const chip = (k, v, l, n, on) =>
    `<button class="chip ${on ? 'on' : ''} ${n ? '' : 'vacio'}" data-f="${k}" data-v="${esc(v)}" data-estado="${esc(k === 'fav' ? 'fav' : v)}" aria-pressed="${on}">${v || k === 'fav' ? '<span class="punto"></span>' : ''}${esc(l)}<span class="n">${n}</span></button>`;
  $('#chipsEstado').innerHTML =
    chip('st', '', 'Todo', cuentas[''], !F.st && !F.fav)
    + chip('st', 'new', 'Sin empezar', cuentas.new, F.st === 'new')
    + chip('st', 'reading', 'Leyendo', cuentas.reading, F.st === 'reading')
    + chip('st', 'done', 'Terminados', cuentas.done, F.st === 'done')
    + chip('fav', '', '♥ Favoritos', cuentas.fav, F.fav);
  $('#panelTipos').innerHTML =
    chip('type', '', 'Todos', porTipo[''], !F.type)
    + TYPES.map((t) => chip('type', t, t, porTipo[t] || 0, F.type === t)).join('');
  $('#panelTipos').hidden = !tiposAbierto;
  const btnTipo = $('#filtroTipo');
  btnTipo.textContent = F.type || 'Tipo';
  btnTipo.setAttribute('aria-expanded', String(tiposAbierto));
  btnTipo.setAttribute('aria-pressed', String(!!F.type));
  btnTipo.classList.toggle('on', !!F.type);
  $('#limpiarFiltros').hidden = !(F.q || F.type || F.st || F.fav);
  $('#so').value = F.sort;
}
function render() {
  refreshLib();
  const hasRoots = cfg.roots.length > 0;
  renderFiltros();
  if (!lib.length) {
    $('#main').innerHTML = `<div class="empty"><h2>Biblioteca vacía</h2>${
      hasRoots
        ? 'Pulsa ⟳ para sincronizar Drive o ＋ para añadir PDFs del dispositivo.'
        : 'Añade PDFs con ＋, una carpeta con ▣, o configura tus carpetas de Drive en Ajustes.'
    }<br><button class="btn" id="go">${hasRoots ? 'Sincronizar Drive' : 'Añadir desde el dispositivo'}</button></div>`;
    return;
  }
  const q = norm(F.q);
  const list = lib.filter((s) =>
    (!q || norm(s.name).includes(q) || s.vols.some((v) => norm(v.name).includes(q)))
    && (!F.type || typeOf(s) === F.type)
    && (!F.st || stat(s).state === F.st)
    && (!F.fav || sm(s.id).fav));
  if (F.sort === 'recent') list.sort((a, b) => lastT(b) - lastT(a) || nat(a, b));
  else if (F.sort === 'progress') list.sort((a, b) => stat(b).pct - stat(a).pct || nat(a, b));
  else list.sort(nat);

  let h = '';
  const cont = [];
  for (const s of lib) {
    for (let i = 0; i < s.vols.length; i++) {
      const v = s.vols[i];
      const x = vs(v.id);
      if (x.p > 1 && !x.done) cont.push({ s, v, t: x.t || 0, label: `pág. ${x.p}` });
      else if (x.done && s.vols[i + 1] && !vs(s.vols[i + 1].id).done
        && !(vs(s.vols[i + 1].id).p > 1)) {
        cont.push({ s, v: s.vols[i + 1], t: x.t || 0, label: 'Siguiente volumen' });
      }
    }
  }
  cont.sort((a, b) => b.t - a.t);
  const contShown = cont.slice(0, 8);
  if (cfg.cont && contShown.length && !F.q && !F.type && !F.st && !F.fav) {
    h += `<h3>Continuar leyendo</h3><div class="row2">${contShown.map(({ s, v, label }) =>
      `<div class="card" data-card="${esc(s.id)}" data-type="${esc(typeOf(s) || 'Otro')}"><button class="cardMain" data-cv="${esc(v.id)}">${coverHtml(s, '', true)}<div class="info"><div class="nm">${esc(s.name)}</div><div class="sub">${esc(v.name)} · ${esc(label)}</div></div></button></div>`).join('')}</div>`;
  }
  h += `<h3>${list.length} ${list.length === 1 ? 'obra' : 'obras'}</h3>`;
  if (!list.length) {
    h += '<div class="empty"><h2>Sin resultados</h2>Prueba con otra búsqueda o quita filtros.<br><button class="btn" id="clearFilters">Limpiar filtros</button></div>';
  } else {
    h += `<div class="grid">${list.map((s, i) => {
      const m = sm(s.id);
      const extra = (m.fav ? '<i class="fv">♥</i>' : '')
        + (s.vols.length > 1 ? `<b class="cnt">${s.vols.length}</b>` : '');
      return `<div class="card" data-card="${esc(s.id)}" data-type="${esc(typeOf(s) || 'Otro')}">
        <button class="cardMain" data-id="${esc(s.id)}" aria-label="Leer ${esc(s.name)}">${coverHtml(s, extra, i < 6)}<div class="info"><div class="nm">${esc(s.name)}</div>${tagHtml(s)}${resumeSub(s)}<div class="pg"><i style="width:${stat(s).pct}%"></i></div></div></button>
        <button class="inf" data-info="${esc(s.id)}" aria-label="Volúmenes y opciones de ${esc(s.name)}">☰</button>
      </div>`;
    }).join('')}</div>`;
  }
  $('#main').innerHTML = h;

  // Precarga de portadas conocidas (caché local + predecodificación) y
  // búsqueda inmediata de las que faltan en las primeras tarjetas; el
  // resto se busca al acercarse a pantalla.
  preloadCovers([...contShown.map((c) => c.s), ...list.slice(0, 18)]); // v1.8: solo visibles/cercanas, no toda la lista
  list.slice(0, 30).forEach((s) => queueCover(s));
  coverObserver?.disconnect();
  coverObserver = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const s = lib.find((x) => x.id === en.target.dataset.card);
      if (s) queueCover(s);
      coverObserver.unobserve(en.target);
    }
  }, { rootMargin: '400px 0px' });
  document.querySelectorAll('[data-card]').forEach((el) => coverObserver.observe(el));
}

// ---------- ficha de obra ----------
function openSheet(id) {
  // v1.8: al repintar la misma ficha (marcar volumen, favorito…) no se
  // pierde el scroll ni el foco: antes volvías arriba del todo.
  const dlgPrevio = $('#sheetDlg');
  const mismaFicha = cur === id && dlgPrevio?.open;
  const scrollPrevio = mismaFicha ? dlgPrevio.scrollTop : 0;
  const focoPrevio = mismaFicha && dlgPrevio.contains(document.activeElement)
    ? { a: document.activeElement.dataset?.a, v: document.activeElement.dataset?.v } : null;
  cur = id;
  const s = lib.find((x) => x.id === id);
  if (!s) return;
  const m = sm(id);
  const loc = isLoc(id);
  const cv0 = m.cv || (m.cover ? '' : s.vols[0]?.id);
  const dlg = $('#sheetDlg');
  dlg.innerHTML = `<div class="sh">
    <button class="x" data-a="close" aria-label="Cerrar">×</button>
    <div class="top">${coverHtml(s)}<div>
      <h2>${esc(s.name)}</h2>
      <div class="rw">${TYPES.map((t) =>
        `<button class="chip ${typeOf(s) === t ? 'on' : ''}" data-a="type" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="rw">
        <button class="chip ${m.fav ? 'on' : ''}" data-a="fav">♥ Favorito</button>
        <button class="chip" data-a="cover">Cambiar portada</button>
        <button class="chip" data-a="mal">Buscar portada</button>
        ${m.cover || m.cv || m.malCover ? '<button class="chip" data-a="uncover">Portada original</button>' : ''}
        ${loc ? '<button class="chip" data-a="offsaga">Quitar del dispositivo</button><button class="chip dg" data-a="delsaga">Eliminar y borrar progreso</button>' : ''}
      </div>
      <div id="coverPick"></div>
    </div></div>
    <div class="vols">${s.vols.map((v) => {
      const x = vs(v.id);
      const state = x.done ? 'Leído' : x.p > 1 ? `pág. ${x.p}${x.n ? '/' + x.n : ''}` : 'Sin empezar';
      const size = v.size ? ' · ' + fmtBytes(v.size) : '';
      const dl = loc ? '' : off.has(v.id)
        ? (DX.has(v.id)
          ? `<button class="act on" data-a="dl" data-v="${esc(v.id)}">Sin conexión ✓ (quitar)</button>`
          : `<button class="act" data-a="pin" data-v="${esc(v.id)}">En caché · fijar sin conexión</button>`)
        : `<button class="act" data-a="dl" data-v="${esc(v.id)}">Descargar${size}</button>`;
      return `<div class="volRow" data-sid="${esc(s.id)}" data-vid="${esc(v.id)}">
        <button class="volOpen" data-open="${esc(v.id)}">${esc(v.name)}<small>${esc(state)}${esc(size)}</small></button>
        <span class="ac2">
          <button class="act ${x.done ? 'on' : ''}" data-a="done" data-v="${esc(v.id)}">✓ Leído</button>
          <button class="act ${cv0 === v.id ? 'on' : ''}" data-a="vcover" data-v="${esc(v.id)}">${cv0 === v.id ? 'Portada ✓' : 'Usar portada'}</button>
          ${loc ? `<button class="act" data-a="offvol" data-v="${esc(v.id)}">Quitar del dispositivo</button><button class="act dg" data-a="delvol" data-v="${esc(v.id)}">Eliminar y borrar progreso</button>` : dl}
        </span>
        <div class="pg"><i style="width:${x.done ? 100 : x.n ? Math.round((x.p - 1) / x.n * 100) : 0}%"></i></div>
      </div>`;
    }).join('')}</div>
  </div>`;
  if (!dlg.open) {
    lastFocus = document.activeElement;
    dlg.showModal();
  }
  if (mismaFicha) {
    dlg.scrollTop = scrollPrevio;
    if (focoPrevio?.a) {
      const destino = dlg.querySelector(`[data-a="${focoPrevio.a}"]${focoPrevio.v ? `[data-v="${CSS.escape(focoPrevio.v)}"]` : ''}`);
      destino?.focus({ preventScroll: true });
      dlg.scrollTop = scrollPrevio;
    }
  }
}

function closeSheet() {
  const dlg = $('#sheetDlg');
  if (dlg.open) dlg.close();
  render();
  lastFocus?.focus?.();
}

const downloads = new Map(); // vid -> AbortController
async function downloadVol(vid, btn) {
  if (downloads.has(vid)) { downloads.get(vid).abort(); return; }
  const vol = lib.flatMap((x) => x.vols).find((v) => v.id === vid);
  if (vol?.size) {
    const est = await navigator.storage?.estimate?.().catch(() => ({})) || {};
    const q = quotaCheck(est.usage, est.quota, vol.size);
    if (!q.ok) {
      status(`No cabe en el dispositivo: necesita ${fmtBytes(vol.size)} y quedan ${fmtBytes(q.free)}`, 8000, true);
      return;
    }
    if (vol.size > BIG_PDF_BYTES
      && !confirm(`Este PDF pesa ${fmtBytes(vol.size)}. ¿Descargarlo igualmente? También puedes leerlo en directo activando el modo stream en Ajustes.`)) return;
  }
  const ctl = new AbortController();
  downloads.set(vid, ctl);
  try {
    if (btn) { btn.textContent = 'Descargando… (toca para cancelar)'; }
    const r = await g('files/' + vid + '?alt=media', { signal: ctl.signal });
    const total = Number(r.headers.get('content-length')) || 0;
    let blob;
    if (r.body && total) {
      const reader = r.body.getReader();
      const parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        if (btn) btn.textContent = `Descargando ${Math.round(got / total * 100)}% (cancelar)`;
      }
      blob = new Blob(parts, { type: 'application/pdf' });
    } else {
      blob = await r.blob();
    }
    await pdfPut(vid, blob);
    off.add(vid);
    DX.add(vid);
    const i = AC.indexOf(vid);
    if (i >= 0) AC.splice(i, 1);
    saveKV('dx', [...DX]);
    saveKV('ac', AC);
    status('Guardado sin conexión');
  } catch (e) {
    if (e.name !== 'AbortError') status('Error: ' + e.message, 6000);
  } finally {
    downloads.delete(vid);
    if (cur && $('#sheetDlg').open) openSheet(cur);
  }
}

// Quitar del dispositivo y borrar progreso son cosas distintas:
// - keepProgress: se borra el PDF local pero el progreso queda para
//   cuando se reimporte (se re-enlaza por manifiesto ruta/tamaño).
// - sin keepProgress: además tombstone para que no resucite al sincronizar.
async function delLocal(sid, vid, { keepProgress = false } = {}) {
  const s = localLib.find((x) => x.id === sid);
  if (!s) return;
  const del = vid ? s.vols.filter((v) => v.id === vid) : [...s.vols];
  for (const v of del) {
    try { await pdfDel(v.id); } catch { /* ya no estaba */ }
    off.delete(v.id);
    DX.delete(v.id);
    AC = AC.filter((x) => x !== v.id);
  }
  s.vols = s.vols.filter((v) => !del.includes(v));
  if (!keepProgress) {
    if (!db.deleted) db.deleted = { sagas: {}, vols: {} };
    for (const v of del) {
      db.deleted.vols[v.id] = Date.now();
      delete db.vols[v.id];
    }
    if (!s.vols.length) {
      db.deleted.sagas[sid] = Date.now();
      delete db.sagas[sid];
    }
  }
  for (const v of del) localDeleted[v.id] = Date.now();
  if (!s.vols.length) {
    localDeleted[sid] = Date.now();
    localLib = localLib.filter((x) => x !== s);
  }
  else if (del.some((v) => v.id === sm(sid).cv)) setMeta(sid, { cv: '', cover: '' });
  persist();
  saveKV('localDeleted', localDeleted);
  saveKV('localLib', localLib, true);
  saveKV('localManifest', localManifest(localLib));
  saveKV('dx', [...DX], true);
  saveKV('ac', AC, true);
  refreshLib();
}

async function sha256Hex(file) {
  try {
    if (!crypto?.subtle) return '';
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return ''; }
}

// Importación local: archivos sueltos, carpeta o arrastrar y soltar.
// - Reimportar el mismo archivo conserva ID, progreso y copia offline
//   (y si ya está y no ha cambiado, no se reescribe: manifiesto incremental).
// - Misma ruta con otro contenido (tamaño/hash distinto): colisión
//   desambiguada con sufijo, avisada, sin sobrescribir ni descartar.
// - Si el blob faltaba (huérfano), reimportar lo restaura en su ID y
//   limpia su tombstone.
let importChain = Promise.resolve();
function importLocalFiles(fileList) {
  const files = [...fileList];
  const run = () => doImportLocalFiles(files);
  importChain = importChain.then(run, run);
  return importChain;
}
async function doImportLocalFiles(fileList) {
  const files = [...fileList].filter((f) =>
    f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!files.length) { status('No se encontraron PDFs'); return []; }
  // Cuota previa y aviso de PDFs enormes, antes de escribir nada.
  const totalBytes = files.reduce((a, f) => a + (f.size || 0), 0);
  const est = await navigator.storage?.estimate?.().catch(() => ({})) || {};
  const q = quotaCheck(est.usage, est.quota, totalBytes);
  if (!q.ok && !confirm(`La importación pesa ${fmtBytes(totalBytes)} y quedan unos ${fmtBytes(q.free)} libres. Puede fallar a mitad. ¿Continuar igualmente?`)) {
    status('Importación cancelada por falta de espacio', 6000, true);
    return [];
  }
  const big = files.filter((f) => f.size > BIG_PDF_BYTES);
  if (big.length && !confirm(`Hay ${big.length} PDF${big.length === 1 ? '' : 's'} de más de ${fmtBytes(BIG_PDF_BYTES)} (${fmtBytes(totalBytes)} en total). ¿Importarlos igualmente?`)) {
    status('Importación cancelada', 5000);
    return [];
  }
  status(`Importando ${files.length} PDF${files.length === 1 ? '' : 's'}…`, 60000);
  let imported = 0;
  let unchanged = 0;
  let failed = 0;
  const collisions = [];
  // Hash solo donde hace falta desambiguar (misma ruta repetida) o
  // para el manifiesto de archivos razonables.
  const relCount = new Map();
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    relCount.set(rel, (relCount.get(rel) || 0) + 1);
  }
  const metas = [];
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    const hash = (relCount.get(rel) > 1 || f.size <= 16 * 1024 * 1024)
      ? await sha256Hex(f) : '';
    metas.push({ file: f, rel, size: f.size, lastModified: f.lastModified, hash });
  }
  const plan = planLocalImport(metas);
  const byKey = new Map(metas.map((m) => [
    m.rel + '\u0000' + [m.size || 0, m.lastModified || 0, m.hash || ''].join('|'), m.file,
  ]));
  const diff = diffLocalImport(localLib, plan);
  const touchedSagas = [];
  try {
    // Índice de lo ya importado por ruta (puede haber varias por colisión).
    const existingByPath = new Map();
    for (const saga of localLib) {
      for (const v of saga.vols) {
        const path = v.path || oldLocalPath(v.id);
        if (!path) continue;
        existingByPath.set(path, [...(existingByPath.get(path) || []), { saga, vol: v }]);
      }
    }
    const savedManifest = await kvGet('localManifest').catch(() => null);
    for (const planned of plan) {
      let saga = localLib.find((x) => x.id === planned.id)
        || (planned.path ? localLib.find((x) => x.path === planned.path) : null)
        || null;
      if (!saga) {
        // Saga v1 con otro ID: solo se reutiliza si es la misma obra
        // (mismo nombre). Si la v1 mezcló varias obras en una, las demás
        // se crean nuevas y sus volúmenes se mueven fuera de la mezcla.
        const known = planned.vols
          .flatMap((v) => existingByPath.get(v.path) || []).find(Boolean);
        if (known && known.saga.name === planned.name && !known.saga.path) saga = known.saga;
      }
      if (!saga) {
        saga = { id: planned.id, name: planned.name, path: planned.path, rt: '', vols: [] };
        localLib.push(saga);
      }
      saga.name = planned.name;
      saga.path = planned.path;
      delete localDeleted[saga.id];
      // Reimportar limpia el tombstone de la obra.
      if (db.deleted?.sagas) delete db.deleted.sagas[saga.id];
      touchedSagas.push(saga);
      for (const pv of planned.vols) {
        const file = byKey.get(pv.key);
        if (!file) continue;
        // ¿Ya existe esta ruta? Mismo tamaño/hash = mismo archivo.
        // Distinto contenido con blob presente = colisión contra lo
        // ya importado: sufijo nuevo, sin sobrescribir.
        let path = pv.path;
        let name = pv.name;
        let known = (existingByPath.get(path) || [])
          .find(({ vol }) => (vol.size || 0) === (pv.size || 0)
            && (!pv.hash || !vol.hash || pv.hash === vol.hash));
        if (!known) {
          const clash = (existingByPath.get(path) || [])
            .find(({ vol }) => off.has(vol.id));
          if (clash && !pv.collision) {
            let n = 2;
            const base = name.replace(/ \(\d+\)$/, '');
            const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
            while ((existingByPath.get(`${dir}${base} (${n}).pdf`) || []).length
              || saga.vols.some((v) => v.path === `${dir}${base} (${n}).pdf`)) n++;
            name = `${base} (${n})`;
            path = `${dir}${base} (${n}).pdf`;
            collisions.push(path);
            known = (existingByPath.get(path) || [])[0] || null;
          } else if (clash) {
            collisions.push(path);
          }
        }
        if (pv.collision) collisions.push(path);
        const id = known ? known.vol.id : pv.id;
        delete localDeleted[id];
        const alreadyThere = known && off.has(id)
          && (known.vol.size || 0) === (pv.size || 0)
          && (!pv.hash || !known.vol.hash || pv.hash === known.vol.hash);
        if (alreadyThere) {
          unchanged++;
        } else {
          try {
            await pdfPut(id, file);
          } catch {
            failed++;
            continue;
          }
          off.add(id);
          imported++;
        }
        // Reimportar limpia tombstones y re-enlaza progreso guardado
        // con otro ID (manifiesto ruta/tamaño de una copia anterior).
        if (db.deleted?.vols) delete db.deleted.vols[id];
        if (!db.vols[id] && Array.isArray(savedManifest)) {
          const prev = savedManifest.find((m) => m.path === pv.path
            && (m.size || 0) === (pv.size || 0) && m.volId && m.volId !== id);
          if (prev && db.vols[prev.volId]) {
            db.vols[id] = mergeEntry(db.vols[id], db.vols[prev.volId]);
            persist();
          }
        }
        if (known && known.saga !== saga) {
          known.saga.vols = known.saga.vols.filter((v) => v.id !== id);
        }
        const entry = {
          id, name, thumb: '', path, size: pv.size,
          ...(pv.hash ? { hash: pv.hash } : {}),
        };
        const at = saga.vols.findIndex((v) => v.id === id);
        if (at >= 0) saga.vols[at] = entry;
        else saga.vols.push(entry);
        existingByPath.set(path, [{ saga, vol: entry }]);
      }
      saga.vols.sort(nat);
    }
    // Obras que quedaron vacías al separar una mezcla v1.
    localLib = localLib.filter((x) => x.vols.length);
  } catch (e) {
    failed++;
    status('Importación incompleta: ' + e.message, 6000, true);
  } finally {
    saveKV('localDeleted', localDeleted);
    saveKV('localLib', localLib);
    saveKV('localManifest', localManifest(localLib));
    refreshLib();
    render();
  }
  const parts = [];
  if (imported) parts.push(`${imported} importado${imported === 1 ? '' : 's'}`);
  if (unchanged) parts.push(`${unchanged} ya estaba${unchanged === 1 ? '' : 'n'}`);
  if (collisions.length) {
    parts.push(`${collisions.length} colisión${collisions.length === 1 ? '' : 'es'} de nombre guardada${collisions.length === 1 ? '' : 's'} con sufijo, sin sobrescribir`);
  }
  if (diff.orphans.length) parts.push(`${diff.orphans.length} volumen${diff.orphans.length === 1 ? '' : 'es'} anterior${diff.orphans.length === 1 ? '' : 'es'} no venía${diff.orphans.length === 1 ? '' : 'n'} en este lote (se conserva${diff.orphans.length === 1 ? '' : 'n'})`);
  if (failed) parts.push(`${failed} con error (¿sin espacio?)`);
  if (parts.length) status(parts.join(' · '), failed || collisions.length ? 8000 : 3500, !!(failed || collisions.length));
  // Portada de la primera página para obras nuevas sin portada.
  for (const saga of touchedSagas) {
    if (saga.vols.length && !coverSrc(saga)) {
      await volCover(saga, saga.vols[0].id).catch(() => {});
    }
  }
  render();
  return touchedSagas;
}
function oldLocalPath(id) {
  // IDs v1: local:<ruta>|<tamaño>|<fecha>
  const m = /^local:(.+)\|\d+\|\d+$/.exec(String(id));
  return m ? m[1] : '';
}

// ---------- lector ----------
const LOWMEM = (navigator.deviceMemory || 4) <= 2;
const MAXPX = LOWMEM ? 3.5e6 : 7e6;
const CACHEN = LOWMEM ? 2 : 5;
// Presupuesto de memoria del lector (píxeles de canvas ≈ 4 bytes/px):
// la caché de pliegos y las miniaturas pintadas tienen techo en
// píxeles además de en número, con desalojo LRU; el texto extraído
// tiene techo en caracteres. Sin esto, hojear miniaturas de un tomo
// grande acumulaba cientos de canvas vivos.
const CACHE_MAXPX = LOWMEM ? 10e6 : 24e6;
const THUMB_MAXPX = LOWMEM ? 2e6 : 6e6;
const THUMB_MAXN = LOWMEM ? 30 : 60;
const TEXT_MAXCHARS = LOWMEM ? 800000 : 2000000;
const TEXT_MAXPAGES = 200;
const HL_MAXPAGES = 24;
const canvasPx = (c) => (c?.width || 0) * (c?.height || 0);
const releaseCanvas = (c) => {
  // Solo canvas fuera del DOM: poner a 0 uno visible lo borraría.
  if (c && !c.isConnected) { try { c.width = 0; c.height = 0; } catch { /* ya liberado */ } }
};
const toBlob = (x) => (x instanceof Blob ? x : new Blob([x], { type: 'application/pdf' }));
const stg = $('#stage');
const box = $('#pageBox');
const Z = { s: 1, x: 0, y: 0 };
const ptr = new Map();
let wl = null;
let rid = 0;
let svT = 0;
let tapT = 0;
let shT = 0;
let raf = 0;
let afterSheet = null;
let lastTap = 0;
let g0 = null;

function cleanPdf(x) {
  if (!x) return;
  // Cerrar/cambiar de volumen aborta la descarga en curso, la carga
  // de pdf.js (stream o blob) y los pintados pendientes.
  try { x.ctl?.abort(); } catch { /* ya abortado */ }
  try { x.loadTask?.destroy(); } catch { /* ya cerrado */ }
  x.loadTask = null;
  x.obs?.disconnect();
  x.io?.disconnect();
  x.renderTasks?.forEach((t) => { try { t.cancel(); } catch { /* terminado */ } });
  x.renderTasks?.clear();
  cancelRenderWaiters(x);
  try { x.pdf?.destroy(); } catch { /* ya cerrado */ }
  if (x.url) URL.revokeObjectURL(x.url);
  x.cache?.forEach((b) => b.cs?.forEach((o) => releaseCanvas(o.c)));
  x.cache?.clear();
  x.textCache?.clear();
  x.hlCache?.clear();
  x.thumbLru = [];
}

const rtl = () => {
  const m = sm(R.s.id);
  return m.rtl ?? (cfg.rtlManga && typeOf(R.s) === 'Manga');
};
const mode = () => sm(R.s.id).vm
  || (['Manhwa', 'Novela'].includes(typeOf(R.s)) ? 'scroll' : cfg.mode);
const isDbl = () => mode() === 'double'
  || (mode() === 'auto' && stg.clientWidth > stg.clientHeight * 1.05);
const keyOf = (pages) => pages.join('-') + '|' + stg.clientWidth + 'x' + stg.clientHeight + cfg.fit;

// ---- lector como diálogo modal accesible ----
// Fondo inert (con aria-hidden de reserva), foco inicial dentro,
// trampa de Tab, Escape cierra (en el keydown del lector) y foco
// restaurado al elemento que abrió, aunque render() lo haya recreado.
const INERT_OK = 'inert' in HTMLElement.prototype;
let readerReturnFocus = null; // { el, sel }
let readerBgState = null;     // [[el, inertPrevio, ariaHiddenPrevio]]
let lastAnnouncedPage = '';
function setInert(el, on) {
  if (!el) return;
  if (INERT_OK) el.inert = !!on;
  else if (on) el.setAttribute('aria-hidden', 'true');
  else el.removeAttribute('aria-hidden');
  // Reserva sin inert: fuera del orden de tabulación a mano.
  if (!INERT_OK) {
    el.querySelectorAll('button,input,select,[tabindex]').forEach((n) => {
      if (on) {
        if (n.dataset.tabPrev === undefined) n.dataset.tabPrev = n.getAttribute('tabindex') ?? '';
        n.setAttribute('tabindex', '-1');
      } else if (n.dataset.tabPrev !== undefined) {
        if (n.dataset.tabPrev === '') n.removeAttribute('tabindex');
        else n.setAttribute('tabindex', n.dataset.tabPrev);
        delete n.dataset.tabPrev;
      }
    });
  }
}
function captureReturnFocus() {
  const el = document.activeElement;
  if (!el || el === document.body || $('#reader').contains(el)) {
    readerReturnFocus = null;
    return;
  }
  let sel = '';
  if (el.id) sel = '#' + CSS.escape(el.id);
  else {
    for (const a of ['data-cv', 'data-id', 'data-info', 'data-open']) {
      if (el.dataset?.[a.slice(5)]) {
        sel = `[${a}="${CSS.escape(el.dataset[a.slice(5)])}"]`;
        break;
      }
    }
  }
  readerReturnFocus = { el, sel };
}
function restoreReturnFocus() {
  const cap = readerReturnFocus;
  readerReturnFocus = null;
  if (!cap) return null;
  const destino = cap.el?.isConnected
    ? cap.el
    : (cap.sel ? document.querySelector(cap.sel) : null);
  if (destino && !$('#reader').contains(destino)) {
    try { destino.focus({ preventScroll: true }); } catch { destino.focus?.(); }
    return destino;
  }
  return null;
}
function activateReaderModal() {
  const reader = $('#reader');
  // Primero el foco dentro; después inert el fondo (inert sobre el
  // elemento enfocado lo desenfocaría y aria-hidden avisaría).
  try { reader.focus({ preventScroll: true }); } catch { reader.focus?.(); }
  if (readerBgState) return;
  readerBgState = [...document.body.children]
    .filter((el) => el !== reader && el.id !== 'ss')
    .map((el) => [el, INERT_OK ? !!el.inert : false, el.getAttribute('aria-hidden')]);
  for (const [el] of readerBgState) setInert(el, true);
}
function deactivateReaderModal() {
  if (!readerBgState) return;
  for (const [el, inertPrev, ariaPrev] of readerBgState) {
    setInert(el, false);
    if (INERT_OK) el.inert = inertPrev;
    if (ariaPrev === null) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', ariaPrev);
  }
  readerBgState = null;
}
function announcePage() {
  if (!R?.pdf || !R.pages?.length) return;
  const n = R.pdf.numPages;
  const texto = R.pages.length > 1
    ? `Páginas ${R.pages[0]}–${R.pages[R.pages.length - 1]} de ${n}`
    : `Página ${R.p} de ${n}`;
  if (texto === lastAnnouncedPage) return;
  lastAnnouncedPage = texto;
  $('#readerLive').textContent = texto;
  $('#reader').setAttribute('aria-label', `Lector: ${R.s.name} · ${R.v.name}. ${texto}`);
}
const bars = (on) => {
  // Si el foco estaba en una barra que se oculta, no se pierde:
  // pasa al contenedor del lector (las flechas siguen funcionando).
  // Antes de inert, que desenfocaría el elemento.
  if (!on && ($('#tb').contains(document.activeElement)
    || $('#bb').contains(document.activeElement))) {
    try { $('#reader').focus({ preventScroll: true }); } catch { /* sin foco */ }
  }
  for (const id of ['#tb', '#bb']) {
    const bar = $(id);
    bar.classList.toggle('h', !on);
    setInert(bar, !on);
    if (on) bar.removeAttribute('aria-hidden');
    else bar.setAttribute('aria-hidden', 'true');
  }
};
const tglBars = () => bars($('#tb').classList.contains('h'));

// Máximo 2 páginas pintándose a la vez: en tablets antiguas, pintar 6
// canvas grandes en paralelo es lo que cierra la app.
let renderSlots = 2;
const renderWaiters = [];
function acquireRender(me) {
  if (renderSlots > 0) { renderSlots--; return Promise.resolve(); }
  return new Promise((resolve, reject) => renderWaiters.push({ me, resolve, reject }));
}
function releaseRender() {
  const next = renderWaiters.shift();
  if (next) next.resolve();
  else renderSlots++;
}
function cancelRenderWaiters(me) {
  for (let i = renderWaiters.length - 1; i >= 0; i--) {
    if (renderWaiters[i].me === me) {
      const [w] = renderWaiters.splice(i, 1);
      const err = new Error('Render cancelado');
      err.name = 'RenderingCancelledException';
      w.reject(err);
    }
  }
}
async function renderPage(me, page, canvas, viewport) {
  await acquireRender(me);
  let task = null;
  try {
    task = page.render({ canvasContext: canvas.getContext('2d'), viewport });
    me?.renderTasks?.add(task);
    await task.promise;
  } finally {
    if (task) me?.renderTasks?.delete(task);
    releaseRender();
  }
  return canvas;
}

// Podar listas de caché: sin duplicados, sin IDs cuyo PDF ya no está,
// y la automática con su techo de 3 no fijados.
function pruneCacheLists() {
  if (!offKnown) return; // sin saber qué blobs hay, no podar a ciegas
  DX = new Set([...DX].filter((id) => off.has(id)));
  AC = [...new Set(AC)].filter((id) => off.has(id) && !DX.has(id));
  while (AC.length > 3) {
    const old = AC.shift();
    pdfDel(old).catch(() => {});
    off.delete(old);
  }
}
async function autoCache(vid, blob) {
  const est = await navigator.storage?.estimate?.().catch(() => ({})) || {};
  if (!quotaCheck(est.usage, est.quota, blob.size).ok) {
    status('Sin espacio para guardar la caché automática de este volumen', 6000, true);
    return;
  }
  pdfPut(vid, blob).then(() => {
    off.add(vid);
    AC = AC.filter((x) => x !== vid);
    AC.push(vid);
    while (AC.filter((x) => !DX.has(x)).length > 3) {
      const old = AC.find((x) => !DX.has(x));
      if (!old) break;
      AC = AC.filter((x) => x !== old);
      if (old !== vid) { pdfDel(old).catch(() => {}); off.delete(old); }
    }
    saveKV('ac', AC);
  }).catch(() => {});
}

async function fetchPdf(vid, onProgress, signal) {
  const cached = await pdfGet(vid).catch(() => null);
  if (signal?.aborted) throw abortError();
  if (cached) return toBlob(cached);
  if (isLoc(vid)) throw new Error('El PDF local no está disponible en este dispositivo');
  const r = await g('files/' + vid + '?alt=media', { signal }, 1, false);
  const total = Number(r.headers.get('content-length')) || 0;
  let blob;
  if (r.body && total) {
    const reader = r.body.getReader();
    const parts = [];
    let got = 0;
    try {
      for (;;) {
        if (signal?.aborted) {
          try { await reader.cancel(); } catch { /* cerrado */ }
          throw abortError();
        }
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        onProgress?.(Math.round(got / total * 100));
      }
    } catch (e) {
      // Al abortar, lo descargado a medias se descarta: no se guarda
      // en caché automática ni se intenta abrir.
      parts.length = 0;
      throw e;
    }
    blob = new Blob(parts, { type: 'application/pdf' });
  } else {
    blob = await r.blob();
  }
  if (signal?.aborted) throw abortError();
  autoCache(vid, blob);
  return blob;
}

// ---- error del lector con salida ----
// Panel claro con Reintentar, Iniciar sesión (si es de Drive/sesión),
// Descargar/abrir el original cuando sea posible y Cerrar. Nunca deja
// al usuario en una pantalla negra con solo el texto de la barra.
function hideReaderError() {
  $('#readerError').hidden = true;
  if (R) R.errRetry = null;
}
function showReaderError(e, me, retry) {
  if (!me || R !== me || $('#reader').hidden) return;
  if (e?.name === 'AbortError' || e?.name === 'RenderingCancelledException') return;
  const local = isLoc(me.v.id);
  const sesion = !local && (e?.code === 'no-session' || e?.status === 401
    || e?.status === 403 || /sesi[oó]n|unauthorized|401|403/i.test(e?.message || ''));
  const corrupto = /InvalidPDF|MissingPDF|UnexpectedResponse|Invalid or corrupted/i
    .test((e?.name || '') + ' ' + (e?.message || ''));
  const sinRed = navigator.onLine === false
    || /failed to fetch|network|load failed/i.test(e?.message || '');
  let titulo = 'No se pudo abrir este volumen';
  let msg = e?.message || 'Error desconocido';
  if (sesion) {
    titulo = 'Hay que iniciar sesión en Google';
    msg = 'La sesión de Google Drive no está activa o ha caducado, así que no se pudo descargar «'
      + me.v.name + '». Inicia sesión y vuelve a intentarlo; tu progreso no se ha tocado.';
  } else if (local && /no está disponible/.test(msg)) {
    titulo = 'Este PDF no está en el dispositivo';
    msg = '«' + me.v.name + '» ya no está guardado aquí. Vuelve a importar el PDF '
      + '(se re-enlaza con tu progreso) o cierra el lector.';
  } else if (sinRed && !local) {
    titulo = 'Sin conexión con Drive';
    msg = 'No se pudo descargar «' + me.v.name + '» (' + msg + '). '
      + 'Comprueba la conexión y reintenta; si lo descargas sin conexión desde la ficha, '
      + 'podrás leerlo sin red.';
  } else if (corrupto) {
    titulo = 'El PDF parece dañado';
    msg = 'pdf.js no ha podido leer «' + me.v.name + '» (' + msg + '). '
      + 'Puedes descargar el original para comprobarlo en otra app.';
  }
  $('#readerErrorTitle').textContent = titulo;
  $('#readerErrorMsg').textContent = msg;
  $('#readerErrLogin').hidden = !sesion;
  const dl = $('#readerErrDownload');
  // Original descargable si ya tenemos el blob (local/caché/cargado);
  // si no y es de Drive sin problema de sesión, «descargar y abrir»
  // fuerza la descarga completa (salida del modo stream que falló).
  const tieneBlob = !!(me.url || off.has(me.v.id));
  dl.hidden = !(tieneBlob || (!local && !sesion));
  dl.textContent = tieneBlob ? 'Descargar original' : 'Descargar y abrir';
  dl.dataset.modo = tieneBlob ? 'original' : 'forzar';
  me.errRetry = retry || null;
  me.err = e;
  $('#reader').removeAttribute('aria-busy');
  bars(true);
  $('#readerError').hidden = false;
  $('#rt').textContent = titulo;
  try { $('#readerErrRetry').focus({ preventScroll: true }); } catch { /* sin foco */ }
}
$('#readerErrRetry').addEventListener('click', () => {
  const me = R;
  const retry = me?.errRetry;
  hideReaderError();
  if (retry) retry();
  else if (me) openReader(me.v.id, { ...(me.openOpts || {}), page: me.p || me.openOpts?.page });
});
$('#readerErrLogin').addEventListener('click', async () => {
  try {
    await auth(true); // navega la ventana principal si hace falta
    const me = R;
    hideReaderError();
    if (me) openReader(me.v.id, { ...(me.openOpts || {}), page: me.p || me.openOpts?.page });
  } catch (e) {
    if (e?.code !== 'no-session') status('Sesión: ' + e.message, 6000, true);
  }
});
$('#readerErrDownload').addEventListener('click', async (e) => {
  const me = R;
  if (!me) return;
  if (e.currentTarget.dataset.modo === 'forzar') {
    hideReaderError();
    openReader(me.v.id, { forceDownload: true, page: me.p || 1 });
    return;
  }
  try {
    let url = me.url;
    let propia = false;
    if (!url) {
      const blob = await pdfGet(me.v.id).catch(() => null);
      if (!blob) { status('El original no está en este dispositivo', 6000, true); return; }
      url = URL.createObjectURL(toBlob(blob));
      propia = true;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = me.v.name + '.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (propia) setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (err) {
    status('No se pudo descargar el original: ' + err.message, 6000, true);
  }
});
$('#readerErrClose').addEventListener('click', () => closeReader());

async function openReader(vid, opts = {}) {
  refreshLib();
  const s = lib.find((x) => x.vols.some((v) => v.id === vid));
  if (!s) { status('Esa obra ya no está en la biblioteca', 5000); return; }
  const v = s.vols.find((x) => x.id === vid);
  // Solo al abrir desde fuera se captura el foco a restaurar y se
  // avisa a la carcasa; cambiar de volumen/reintentar ya está dentro.
  const yaAbierto = !!R && !$('#reader').hidden;
  if (!yaAbierto) captureReturnFocus();
  cleanPdf(R);
  rid++;
  const me = R = {
    s, v, pdf: null, p: opts.page || 1, pages: [opts.page || 1],
    cache: new Map(), renderTasks: new Set(), textCache: new Map(),
    textChars: 0, hlCache: new Map(), thumbLru: [], search: null,
    ctl: new AbortController(), loadTask: null, openOpts: { ...opts },
    stream: false, forceDownload: !!opts.forceDownload,
  };
  Z.s = 1; Z.x = 0; Z.y = 0;
  lastAnnouncedPage = '';
  if (!history.state?.r) history.pushState({ r: 1 }, '');
  $('#reader').hidden = false;
  $('#reader').setAttribute('aria-busy', 'true');
  $('#reader').setAttribute('aria-label', `Lector: ${s.name} · ${v.name}`);
  box.replaceChildren();
  $('#side').classList.toggle('open', !!cfg.side);
  $('#reader').classList.toggle('sd', !!cfg.side);
  setInert($('#side'), !cfg.side);
  $('#rt').textContent = 'Cargando ' + v.name + '…';
  document.body.style.overflow = 'hidden';
  bars(true);
  hideReaderError();
  resetPanel();
  if (!yaAbierto) {
    activateReaderModal();
    postShell('lector-abierto', { vid });
  } else if (!$('#reader').contains(document.activeElement)
    || $('#readerError').contains(document.activeElement)) {
    // Reintento/cambio de volumen: el foco no se queda en un botón
    // ya oculto ni fuera del diálogo.
    try { $('#reader').focus({ preventScroll: true }); } catch { /* sin foco */ }
  }
  try {
    // PDF enorme sin descargar: lectura directa (stream) aunque el
    // ajuste esté apagado, con descarga como reserva si falla.
    const wantStream = cfg.stream || (v.size > BIG_PDF_BYTES);
    if (wantStream && !me.forceDownload && !off.has(vid) && !isLoc(vid)) {
      if (v.size > BIG_PDF_BYTES && !cfg.stream) {
        status(`PDF grande (${fmtBytes(v.size)}): se lee en directo sin descargarlo entero`, 6000);
      }
      try {
        const t = await auth(false);
        if (R !== me || me.ctl.signal.aborted) return;
        me.loadTask = (await cargarPdfjs()).getDocument(pdfParams({
          url: 'https://www.googleapis.com/drive/v3/files/' + vid + '?alt=media',
          httpHeaders: { Authorization: 'Bearer ' + t },
          rangeChunkSize: 1 << 20,
          disableAutoFetch: true,
        }));
        me.pdf = await me.loadTask.promise;
        me.stream = true;
      } catch { me.pdf = null; }
      if (R !== me) return;
    }
    if (!me.pdf) {
      const blob = await fetchPdf(vid, (pct) => {
        if (R === me) $('#rt').textContent = `Descargando ${v.name} · ${pct}%`;
      }, me.ctl.signal);
      if (R !== me) return;
      me.url = URL.createObjectURL(blob);
      me.loadTask = (await cargarPdfjs()).getDocument(pdfParams({ url: me.url }));
      me.pdf = await me.loadTask.promise;
      if (R !== me) return;
    }
    const x = vs(vid);
    // lv con cuidado: solo si cambia y solo si el volumen abrió bien.
    if (sm(s.id).lv !== vid) setMeta(s.id, { lv: vid });
    me.p = Math.min(Math.max(1, opts.page || x.p || 1), me.pdf.numPages);
    me.o = opts.page ? null : (x.o ?? null);
    me.pages = [me.p];
    $('#pn').max = me.pdf.numPages;
    await acquireWake();
    await draw();
    if (R !== me) return;
    $('#reader').removeAttribute('aria-busy');
    if (cfg.side) buildSide();
    refreshMarks();
  } catch (e) {
    // Abortado al cerrar/cambiar de volumen: silencio, sin panel.
    if (R === me && e?.name !== 'AbortError') showReaderError(e, me);
  }
}

// Si el modo stream falla a mitad de lectura (token caducado, Range no
// soportado…), se reabre una vez descargando, en la misma página.
function streamFallback() {
  if (!R?.stream) return false;
  const { v, p } = R;
  status('La lectura directa falló; descargando el volumen…', 5000);
  openReader(v.id, { forceDownload: true, page: p });
  return true;
}

const draw = async () => {
  const me = R;
  try {
    await (mode() === 'scroll' ? drawScroll() : drawPages());
    if (R === me) renderHighlights();
  } catch (e) {
    if (e?.name === 'RenderingCancelledException' || e?.name === 'AbortError') return;
    if (R !== me) return;
    if (!streamFallback()) {
      showReaderError(new Error('No se pudo pintar la página: ' + e.message), me,
        () => { hideReaderError(); draw(); });
    }
  }
};

function saveProg() {
  if (!R?.pdf || !R.pages?.length) return;
  const n = R.pdf.numPages;
  const sc = mode() === 'scroll';
  const atScrollEnd = sc && stg.scrollTop + stg.clientHeight >= stg.scrollHeight - 4;
  const last = Math.max(...R.pages) >= n || atScrollEnd;
  const x = vs(R.v.id);
  const newlyDone = !x.done && cfg.auto && last;
  const next = { p: R.p, n };
  if (sc && R.tops && R.tops[R.p - 1] != null && R.sz) {
    const h = R.Wc * R.sz[R.p - 1][1] / R.sz[R.p - 1][0];
    next.o = Math.max(0, (stg.scrollTop - R.tops[R.p - 1]) / h);
  }
  if (newlyDone) next.done = true;
  else if (x.done && !last && R.p < n) {
    // Releer un volumen terminado no lo desmarca solo por abrirlo:
    // done solo cambia a mano o al llegar al final.
    next.done = true;
  }
  const patch = progressPatch(x, next);
  if (Object.keys(patch).length) setVol(R.v.id, patch);
  if (newlyDone && cfg.casc) markDone(R.s, R.v.id, true, { undoToast: true });
  ui();
}
const saveNow = () => { clearTimeout(svT); if (R?.pdf && R.pages) saveProg(); };

// ---- modo página ----
async function paint(me, page, w, h, k, q) {
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const sc = Math.min(k * dpr * q, Math.sqrt(MAXPX / (w * h)));
  const vp = page.getViewport({ scale: sc });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  c.style.width = w * k + 'px';
  c.style.height = h * k + 'px';
  await renderPage(me, page, c, vp);
  return c;
}
async function buildSpread(pages, me) {
  const pg = await Promise.all(pages.map((i) => me.pdf.getPage(i)));
  const vp = pg.map((p) => p.getViewport({ scale: 1 }));
  const W = vp.reduce((a, v) => a + v.width, 0);
  const H = Math.max(...vp.map((v) => v.height));
  let k = stg.clientWidth / W;
  if (cfg.fit === 'page') k = Math.min(k, stg.clientHeight / H);
  const cs = [];
  for (let i = 0; i < pg.length; i++) {
    cs.push({
      c: await paint(me, pg[i], vp[i].width, vp[i].height, k, 1),
      p: pg[i], k, w: vp[i].width, h: vp[i].height,
    });
  }
  return { q: 1, cs };
}
const settle = (f) => requestAnimationFrame(() => requestAnimationFrame(f));
function swapC(oldC, newC) {
  if (!oldC.parentNode) return;
  newC.style.position = 'absolute';
  newC.style.left = oldC.offsetLeft + 'px';
  newC.style.top = oldC.offsetTop + 'px';
  oldC.after(newC);
  settle(() => {
    newC.style.position = newC.style.left = newC.style.top = '';
    oldC.remove();
  });
}
function swapS(d, c) {
  const o = d.firstChild;
  if (!o) { d.replaceChildren(c); return; }
  c.style.position = 'absolute';
  c.style.left = c.style.top = '0';
  d.appendChild(c);
  settle(() => {
    if (c.parentNode !== d) return;
    c.style.position = c.style.left = c.style.top = '';
    [...d.children].forEach((x) => { if (x !== c) x.remove(); });
  });
}
function keepCache(me, key, b) {
  b.key = key;
  b.px = (b.cs || []).reduce((a, o) => a + canvasPx(o.c), 0);
  me.cache.delete(key);
  me.cache.set(key, b);
  // Techo en número y en píxeles, desalojo LRU; nunca se desaloja el
  // pliego visible ni el recién guardado aunque supere el techo solo.
  const totalPx = () => [...me.cache.values()].reduce((a, x) => a + (x.px || 0), 0);
  while (me.cache.size > 1
    && (me.cache.size > CACHEN || totalPx() > CACHE_MAXPX)) {
    const victima = [...me.cache.keys()]
      .find((k) => k !== key && k !== me.b?.key);
    if (!victima) break;
    const fuera = me.cache.get(victima);
    me.cache.delete(victima);
    fuera?.cs?.forEach((o) => releaseCanvas(o.c));
  }
}
async function drawPages() {
  const my = ++rid;
  const me = R;
  const n = me.pdf.numPages;
  $('#reader').classList.remove('sc');
  me.obs?.disconnect();
  me.obs = null;
  const pages = spread(me.p, n, isDbl(), cfg.cover);
  const key = keyOf(pages);
  if (me.b && me.b.q > 1) me.cache.delete(me.b.key);
  let b = me.cache.get(key);
  if (b) { me.cache.delete(key); me.cache.set(key, b); } // LRU
  if (!b) {
    try {
      b = await buildSpread(pages, me);
    } catch (e) {
      if (my === rid && streamFallback()) return;
      throw e;
    }
    if (my !== rid || R !== me) return;
    keepCache(me, key, b);
  }
  me.tops = null;
  me.b = b;
  const els = b.cs.map((o) => o.c);
  if (rtl()) els.reverse();
  box.replaceChildren(...els);
  place();
  me.pages = pages;
  me.p = pages[0];
  saveProg();
  prefetch(pages, n, me);
}
function prefetch(pages, n, me) {
  const run = async (ps) => {
    const key = keyOf(ps);
    if (R !== me || me.cache.has(key)) return;
    try {
      const b = await buildSpread(ps, me);
      if (R === me && keyOf(ps) === key) keepCache(me, key, b);
    } catch { /* precarga opcional */ }
  };
  const nx = Math.max(...pages) + 1;
  const pv = pages[0] - 1;
  (async () => {
    if (nx <= n) await run(spread(nx, n, isDbl(), cfg.cover));
    if (pv >= 1) await run(spread(pv, n, isDbl(), cfg.cover));
  })();
}
const bxy = () => [box.offsetLeft, box.offsetTop];
const cxOf = (e) => e.clientX - stg.getBoundingClientRect().left;
function clampZ() {
  const [bx, by] = bxy();
  const W = stg.clientWidth;
  const H = stg.clientHeight;
  const w = box.offsetWidth * Z.s;
  const h = box.offsetHeight * Z.s;
  Z.x = w <= W + 1 ? (W - w) / 2 - bx : Math.min(-bx, Math.max(W - w - bx, Z.x));
  Z.y = h <= H + 1 ? (H - h) / 2 - by : Math.min(-by, Math.max(H - h - by, Z.y));
}
const setT = () => {
  box.style.transform = `translate(${Z.x}px,${Z.y}px) scale(${Z.s})`;
  $('#zl').textContent = Math.round(Z.s * 100) + '%';
};
const applyZ = () => {
  setT();
  clearTimeout(shT);
  shT = setTimeout(sharpen, 220);
};
function place() {
  const k = R.keepZ;
  R.keepZ = 0;
  Z.s = k || 1;
  Z.x = k ? (rtl() ? -1e5 : 1e5) : 0;
  Z.y = 1e5;
  clampZ();
  setT();
}
async function sharpen() {
  if (!R?.b || mode() === 'scroll') return;
  const me = R;
  const b = me.b;
  const q = Math.min(Z.s, 4);
  const my = rid;
  if (q <= b.q * 1.15) return;
  b.q = q;
  for (const o of b.cs) {
    try {
      const c = await paint(me, o.p, o.w, o.h, o.k, q);
      if (my !== rid || R !== me || me.b !== b) { releaseCanvas(c); return; }
      swapC(o.c, c);
      o.c = c;
      b.px = (b.cs || []).reduce((a, x) => a + canvasPx(x.c), 0);
    } catch { return; }
  }
}
function zoomAt(x, y) {
  const [bx, by] = bxy();
  const s = Z.s > 1.05 ? 1 : 2.5;
  const qx = (x - bx - Z.x) / Z.s;
  const qy = (y - by - Z.y) / Z.s;
  Z.s = s;
  Z.x = x - bx - s * qx;
  Z.y = y - by - s * qy;
  clampZ();
  box.classList.add('an');
  applyZ();
  setTimeout(() => box.classList.remove('an'), 260);
}
function tap(x, y) {
  const f = x / stg.clientWidth;
  const t = Date.now();
  if (f >= 0.3 && f <= 0.7) {
    if (t - lastTap < 300) {
      clearTimeout(tapT);
      lastTap = 0;
      zoomAt(x, y);
      return;
    }
    lastTap = t;
    tapT = setTimeout(tglBars, 260);
    return;
  }
  side(f < 0.3 ? (cfg.tap ? 1 : -1) : (cfg.tap ? -1 : 1), Z.s > 1 ? Z.s : 0);
}
stg.addEventListener('pointerdown', (e) => {
  if (!R?.pdf || mode() === 'scroll') return;
  try { stg.setPointerCapture(e.pointerId); } catch { /* ratón */ }
  ptr.set(e.pointerId, { x: cxOf(e), y: e.clientY, x0: cxOf(e), y0: e.clientY, t: Date.now(), m: 0 });
  if (ptr.size > 1) {
    ptr.forEach((p) => { p.m = 1; });
    const [a, b] = [...ptr.values()];
    const [bx, by] = bxy();
    g0 = {
      d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      s: Z.s,
      cx: ((a.x + b.x) / 2 - bx - Z.x) / Z.s,
      cy: ((a.y + b.y) / 2 - by - Z.y) / Z.s,
    };
  }
});
stg.addEventListener('pointermove', (e) => {
  const p = ptr.get(e.pointerId);
  if (!p) return;
  const ox = p.x;
  const oy = p.y;
  const [bx, by] = bxy();
  p.x = cxOf(e);
  p.y = e.clientY;
  if (ptr.size > 1 && g0) {
    const [a, b] = [...ptr.values()];
    Z.s = Math.min(6, Math.max(1, g0.s * Math.hypot(a.x - b.x, a.y - b.y) / g0.d));
    Z.x = (a.x + b.x) / 2 - bx - Z.s * g0.cx;
    Z.y = (a.y + b.y) / 2 - by - Z.s * g0.cy;
  } else if (ptr.size === 1) {
    Z.x += p.x - ox;
    Z.y += p.y - oy;
  } else return;
  clampZ();
  applyZ();
});
const endPointer = (e) => {
  const p = ptr.get(e.pointerId);
  if (!p) return;
  ptr.delete(e.pointerId);
  if (ptr.size < 2) g0 = null;
  if (p.m || e.type === 'pointercancel' || !R) return;
  const dx = cxOf(e) - p.x0;
  const dy = e.clientY - p.y0;
  // Gesto que empieza en la franja de borde: es cambio de panel de la
  // carcasa, no paso de página (antes hacía las dos cosas).
  const enBorde = p.x0 <= 16 || p.x0 >= stg.clientWidth - 16;
  if (enBorde && Math.abs(dx) > 50) return;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
    if (box.offsetWidth * Z.s <= stg.clientWidth + 1) side(dx < 0 ? 1 : -1);
    return;
  }
  if (Math.hypot(dx, dy) < 12 && Date.now() - p.t < 500) tap(cxOf(e), e.clientY);
};
stg.addEventListener('pointerup', endPointer);
stg.addEventListener('pointercancel', endPointer);

// Zoom en scroll vertical con ancla: no perder el punto de lectura.
let zt = 0;
const anchorAt = (me, c) => {
  const t = me.tops;
  const s = stg.scrollTop + c * stg.clientHeight;
  let lo = 0;
  let hi = t.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (t[m] <= s) lo = m; else hi = m - 1;
  }
  const [w, h] = me.sz[lo];
  return [lo, (s - t[lo]) / (me.Wc * h / w), c];
};
const capAnchor = (c) => {
  if (R?.pdf && R.tops && R.sz && mode() === 'scroll' && !R.an) R.an = anchorAt(R, c);
};
const zoomScroll = (f) => {
  capAnchor(0.5);
  cfg.zw = Math.min(3, Math.max(0.5, Math.round(cfg.zw * f * 100) / 100));
  saveCfg();
  $('#zl').textContent = Math.round(cfg.zw * 100) + '%';
  clearTimeout(zt);
  zt = setTimeout(() => R?.pdf && draw(), 150);
};
const zoomBtn = (f) => {
  if (!R?.pdf) return;
  if (mode() === 'scroll') { zoomScroll(f); return; }
  const x = stg.clientWidth / 2;
  const y = stg.clientHeight / 2;
  const [bx, by] = bxy();
  const s = Math.min(6, Math.max(1, Z.s * f));
  const qx = (x - bx - Z.x) / Z.s;
  const qy = (y - by - Z.y) / Z.s;
  Z.s = s;
  Z.x = x - bx - s * qx;
  Z.y = y - by - s * qy;
  clampZ();
  box.classList.add('an');
  applyZ();
  setTimeout(() => box.classList.remove('an'), 260);
};
let pinch = null;
stg.addEventListener('touchstart', (e) => {
  if (!R || mode() !== 'scroll' || e.touches.length !== 2) return;
  const [a, b] = e.touches;
  const l = stg.getBoundingClientRect().left;
  pinch = {
    d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
    mx: (a.clientX + b.clientX) / 2 - l,
    my: (a.clientY + b.clientY) / 2,
    r: 1,
    z: cfg.zw,
  };
  box.style.transformOrigin =
    `${pinch.mx + stg.scrollLeft - box.offsetLeft}px ${pinch.my + stg.scrollTop - box.offsetTop}px`;
}, { passive: true });
stg.addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2) return;
  if (e.cancelable) e.preventDefault();
  const [a, b] = e.touches;
  pinch.r = Math.min(3 / pinch.z, Math.max(0.5 / pinch.z,
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d));
  box.style.scale = pinch.r;
}, { passive: false });
stg.addEventListener('touchend', (e) => {
  if (!pinch || e.touches.length >= 2) return;
  const q = pinch;
  pinch = null;
  box.style.scale = '';
  box.style.transformOrigin = '';
  if (Math.abs(q.r - 1) < 0.03 || !R) return;
  R.ps = {
    cy: stg.scrollTop + q.my - box.offsetTop,
    cx: stg.scrollLeft + q.mx - box.offsetLeft,
    r: q.r, my: q.my, mx: q.mx,
  };
  cfg.zw = Math.round(q.z * q.r * 100) / 100;
  saveCfg();
  draw();
});
stg.addEventListener('wheel', (e) => {
  if (!R?.pdf) return;
  if (mode() === 'scroll') {
    if (e.ctrlKey) { e.preventDefault(); zoomScroll(e.deltaY < 0 ? 1.1 : 1 / 1.1); }
    return;
  }
  e.preventDefault();
  const [bx, by] = bxy();
  if (e.ctrlKey) {
    const s = Math.min(6, Math.max(1, Z.s * Math.exp(-e.deltaY * 0.01)));
    const qx = (cxOf(e) - bx - Z.x) / Z.s;
    const qy = (e.clientY - by - Z.y) / Z.s;
    Z.s = s;
    Z.x = cxOf(e) - bx - s * qx;
    Z.y = e.clientY - by - s * qy;
  } else {
    Z.x -= e.deltaX;
    Z.y -= e.deltaY;
  }
  clampZ();
  applyZ();
}, { passive: false });

// ---- modo scroll vertical ----
// Tamaños estimados muestreando unas pocas páginas; el tamaño exacto de
// cada página se corrige al pintarla. Antes se pedían todas las páginas
// antes de mostrar nada, lento en tomos grandes.
async function ensureSizes(me) {
  if (me.sz) return me.sz;
  const n = me.pdf.numPages;
  const sample = [...new Set([1, 2, Math.ceil(n / 2), n].filter((p) => p >= 1 && p <= n))];
  const exact = new Map();
  for (const p of sample) {
    const page = await me.pdf.getPage(p);
    const v = page.getViewport({ scale: 1 });
    exact.set(p, [v.width, v.height]);
  }
  const ratios = [...exact.values()].map(([w, h]) => h / w).sort((a, b) => a - b);
  const ratio = ratios[Math.floor(ratios.length / 2)] || 1.4;
  const baseW = exact.get(1)?.[0] || 600;
  me.sz = Array.from({ length: n }, (_, i) => exact.get(i + 1) || [baseW, baseW * ratio]);
  me.szExact = new Set(exact.keys());
  return me.sz;
}
function recomputeTops(me) {
  let y = 0;
  me.tops = me.sz.map(([w, h]) => {
    const top = y;
    y += me.Wc * h / w + 10;
    return top;
  });
}
async function drawScroll() {
  const my = ++rid;
  const me = R;
  $('#reader').classList.add('sc');
  box.style.transform = '';
  me.obs?.disconnect();
  me.obs = null;
  await ensureSizes(me);
  if (my !== rid || R !== me) return;
  let i0 = me.p - 1;
  let f = me.o ?? 0;
  let c0 = 0;
  me.o = null;
  const anchor = me.an || (me.tops && me.tops[me.p - 1] != null ? anchorAt(me, 0) : null);
  me.an = null;
  if (anchor) [i0, f, c0] = anchor;
  const Wc = stg.clientWidth * cfg.zw;
  me.Wc = Wc;
  recomputeTops(me);
  const ds = me.sz.map(([w, h], i) => {
    const d = document.createElement('div');
    d.className = 'sp';
    d.dataset.i = i + 1;
    d.style.cssText = `width:${Wc}px;height:${Wc * h / w}px`;
    return d;
  });
  // Las páginas ya pintadas se quedan estiradas como marcador al
  // redibujar, para que no se vea un hueco negro.
  const old = new Map(
    [...box.querySelectorAll('.sp')].filter((d) => d.firstChild)
      .map((d) => [d.dataset.i, d.firstChild]));
  ds.forEach((d) => {
    const c = old.get(d.dataset.i);
    if (c) { c.ph = 1; d.appendChild(c); }
  });
  box.replaceChildren(...ds);
  me.divs = ds;
  me.obs = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const d = en.target;
      d.on = en.isIntersecting;
      if (d.on) paintScrollPage(d, my);
      else {
        // Fuera de la ventana de precarga: se suelta el canvas (y su
        // resaltado) para no acumular páginas pintadas en memoria.
        [...d.querySelectorAll('canvas')].forEach((c) => { c.remove(); releaseCanvas(c); });
        d.replaceChildren();
        if (d.task) { try { d.task.cancel(); } catch { /* terminado */ } d.task = null; }
      }
    }
  }, { root: stg, rootMargin: '180% 0px' });
  ds.forEach((d) => me.obs.observe(d));
  const ps = me.ps;
  me.ps = null;
  if (ps) {
    stg.scrollTop = ps.cy * ps.r - (ps.my - box.offsetTop);
    stg.scrollLeft = ps.cx * ps.r + box.offsetLeft - ps.mx;
  } else {
    const [w, h] = me.sz[i0];
    stg.scrollTop = Math.max(0, (me.tops[i0] || 0) + f * Wc * h / w - c0 * stg.clientHeight);
  }
  me.p = i0 + 1;
  me.pages = [me.p];
  ui();
}
async function paintScrollPage(d, my) {
  if ((d.firstChild && !d.firstChild.ph) || d.busy) return;
  d.busy = 1;
  const me = R;
  try {
    const i = Number(d.dataset.i);
    const page = await me.pdf.getPage(i);
    if (R !== me || my !== rid) return;
    const v0 = page.getViewport({ scale: 1 });
    if (!me.szExact.has(i)) {
      me.szExact.add(i);
      const [ow, oh] = me.sz[i - 1];
      if (Math.abs(oh / ow - v0.height / v0.width) > 0.01) {
        const before = stg.scrollTop;
        const oldTop = me.tops[i - 1];
        const deltaAlto = me.Wc * (v0.height / v0.width - oh / ow);
        me.sz[i - 1] = [v0.width, v0.height];
        d.style.height = me.Wc * v0.height / v0.width + 'px';
        recomputeTops(me);
        // Compensar el cambio de altura de ESTA página si está sobre el
        // viewport (su top no cambia con su propia altura: antes el
        // ajuste era 0 y la lectura saltaba).
        if (oldTop < before) stg.scrollTop = before + deltaAlto;
      } else {
        me.sz[i - 1] = [v0.width, v0.height];
      }
    }
    const [w, h] = me.sz[i - 1];
    const dpr = Math.min(devicePixelRatio || 1, 2.5);
    const vp = page.getViewport({
      scale: Math.min(me.Wc / w * dpr, Math.sqrt(MAXPX / (w * h))),
    });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    await acquireRender(me);
    let task = null;
    try {
      task = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
      d.task = task;
      me.renderTasks.add(task);
      await task.promise;
    } finally {
      if (task) {
        me.renderTasks.delete(task);
        if (d.task === task) d.task = null;
      }
      releaseRender();
    }
    if (d.on && my === rid && R === me) {
      swapS(d, c);
      renderHighlights();
    } else releaseCanvas(c); // pintado obsoleto: no se queda en memoria
  } catch (e) {
    if (e?.name !== 'RenderingCancelledException' && R === me && my === rid) {
      if (!streamFallback()) { /* página que no se pudo pintar: se reintenta al volver */ }
    }
  } finally {
    d.busy = 0;
  }
}
stg.addEventListener('scroll', () => {
  if (!R?.tops || mode() !== 'scroll' || raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (!R?.tops) return;
    const t = stg.scrollTop + stg.clientHeight * 0.25;
    let lo = 0;
    let hi = R.tops.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (R.tops[m] <= t) lo = m; else hi = m - 1;
    }
    if (R.p !== lo + 1) {
      R.p = lo + 1;
      R.pages = [R.p];
      ui();
    }
    clearTimeout(svT);
    svT = setTimeout(saveNow, 500);
  });
});

// ---- panel lateral: páginas, índice, buscar, marcas ----
function resetPanel() {
  $('#tab-thumbs').replaceChildren();
  $('#tab-outline').innerHTML = '<p class="sideInfo">Cargando índice…</p>';
  $('#searchResults').replaceChildren();
  $('#searchInfo').textContent = '';
  $('#searchCount').textContent = '';
  $('#searchPrev').disabled = true;
  $('#searchNext').disabled = true;
  $('#pageText').hidden = true;
  $('#tab-marks').replaceChildren();
  searchSeq++;
  hlSeq++;
  if (R) { R.th = null; R.outlineLoaded = false; R.search = null; R.thumbLru = []; }
}
function setTab(name) {
  const focoEnPanelOculto = ['thumbs', 'outline', 'search', 'marks']
    .some((t) => t !== name && $('#tab-' + t).contains(document.activeElement));
  document.querySelectorAll('.sideTabs [data-tab]').forEach((b) => {
    const activa = b.dataset.tab === name;
    b.setAttribute('aria-selected', String(activa));
    b.tabIndex = activa ? 0 : -1; // roving tabindex del tablist
  });
  for (const t of ['thumbs', 'outline', 'search', 'marks']) {
    $('#tab-' + t).hidden = t !== name;
  }
  if (focoEnPanelOculto && name !== 'search') {
    document.querySelector(`.sideTabs [data-tab="${name}"]`)?.focus();
  }
  if (!R?.pdf) return;
  if (name === 'thumbs') buildSide();
  if (name === 'outline') buildOutline();
  if (name === 'marks') refreshMarks();
  if (name === 'search') $('#searchQ').focus();
}
document.querySelector('.sideTabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) setTab(b.dataset.tab);
});
// Tablist con flechas (patrón ARIA): ←/→/Inicio/Fin mueven y activan.
document.querySelector('.sideTabs').addEventListener('keydown', (e) => {
  const tabs = [...document.querySelectorAll('.sideTabs [data-tab]')];
  const i = tabs.indexOf(e.target.closest('[data-tab]'));
  if (i < 0) return;
  let j = null;
  if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
  else if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
  else if (e.key === 'Home') j = 0;
  else if (e.key === 'End') j = tabs.length - 1;
  if (j === null) return;
  e.preventDefault();
  e.stopPropagation();
  setTab(tabs[j].dataset.tab);
  if (tabs[j].dataset.tab !== 'search') tabs[j].focus();
});

async function buildSide() {
  const me = R;
  if (!me?.pdf || me.th) { hl(); return; }
  await ensureSizes(me);
  if (R !== me) return;
  const sd = $('#tab-thumbs');
  me.th = me.sz.map(([w, h], i) => {
    const d = document.createElement('div');
    d.className = 'th';
    d.dataset.i = i + 1;
    d.setAttribute('role', 'button');
    // Roving tabindex: una sola miniatura en el orden de tabulación
    // (la página actual); las flechas mueven el foco entre ellas.
    d.tabIndex = (i + 1 === me.p) ? 0 : -1;
    d.setAttribute('aria-label', 'Ir a la página ' + (i + 1));
    d.innerHTML = `<div class="tc" style="aspect-ratio:${w}/${h}"></div>${i + 1}`;
    return d;
  });
  sd.replaceChildren(...me.th);
  me.thumbLru = [];
  me.io?.disconnect();
  me.io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const d = en.target;
      d.thVisible = en.isIntersecting;
      if (!en.isIntersecting || d.firstChild.firstChild || d.busy) continue;
      d.busy = 1;
      const i = Number(d.dataset.i);
      me.pdf.getPage(i).then(async (page) => {
        const v0 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({
          scale: Math.min(2, (Math.max(120, d.clientWidth) / v0.width) * (devicePixelRatio || 1)),
        });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        await renderPage(me, page, c, vp);
        if (R === me) {
          d.firstChild.replaceChildren(c);
          keepThumb(me, d);
        } else releaseCanvas(c);
      }).catch(() => {}).finally(() => { d.busy = 0; });
    }
  }, { root: sd, rootMargin: '300px 0px' });
  me.th.forEach((d) => me.io.observe(d));
  hl();
}
// Presupuesto de miniaturas: LRU con techo en píxeles y en número.
// Se desaloja la pintada menos reciente que no se vea, no sea la
// página actual y no tenga el foco; su canvas se libera y se
// repintará si vuelve a entrar en pantalla.
function keepThumb(me, d) {
  me.thumbLru = (me.thumbLru || []).filter((x) => x !== d);
  me.thumbLru.push(d);
  const totalPx = () => me.thumbLru
    .reduce((a, x) => a + canvasPx(x.firstChild?.firstChild), 0);
  while (me.thumbLru.length > 1
    && (me.thumbLru.length > THUMB_MAXN || totalPx() > THUMB_MAXPX)) {
    const victima = me.thumbLru.find((x) => x !== d && !x.thVisible
      && Number(x.dataset.i) !== me.p && document.activeElement !== x);
    if (!victima) break;
    me.thumbLru = me.thumbLru.filter((x) => x !== victima);
    const c = victima.firstChild?.firstChild;
    victima.firstChild?.replaceChildren();
    releaseCanvas(c);
  }
}
function setThumbTabbable(pagina, focus = false) {
  if (!R?.th?.length) return;
  const i = Math.min(R.th.length, Math.max(1, pagina));
  R.th.forEach((d, j) => { d.tabIndex = (j + 1 === i) ? 0 : -1; });
  if (focus) {
    R.th[i - 1].focus({ preventScroll: true });
    R.th[i - 1].scrollIntoView({ block: 'nearest' });
  }
}
function hl() {
  if (!R?.th || !R.pages) return;
  R.thOn?.forEach((d) => {
    d.classList.remove('on');
    d.removeAttribute('aria-current');
  });
  R.thOn = R.pages.map((i) => R.th[i - 1]).filter(Boolean);
  R.thOn.forEach((d) => {
    d.classList.add('on');
    d.setAttribute('aria-current', 'true');
  });
  // La miniatura tabulable sigue a la página actual, salvo que el
  // usuario esté navegando las miniaturas con el teclado.
  if (!$('#tab-thumbs').contains(document.activeElement)) {
    setThumbTabbable(R.pages[0]);
  }
  if (cfg.side && R.thOn[0] && !$('#tab-thumbs').hidden
    && !$('#tab-thumbs').contains(document.activeElement)) {
    R.thOn[0].scrollIntoView({ block: 'nearest' });
  }
}
$('#tab-thumbs').addEventListener('click', (e) => {
  const d = e.target.closest('.th');
  if (!d) return;
  setThumbTabbable(Number(d.dataset.i));
  goTo(Number(d.dataset.i));
  if (innerWidth <= 700) toggleSide(false);
});
$('#tab-thumbs').addEventListener('keydown', (e) => {
  const d = e.target.closest('.th');
  if (!d || !R?.th) return;
  const i = Number(d.dataset.i);
  const n = R.th.length;
  let destino = null;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
    goTo(i);
    if (innerWidth <= 700) toggleSide(false);
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') destino = Math.min(n, i + 1);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') destino = Math.max(1, i - 1);
  else if (e.key === 'Home') destino = 1;
  else if (e.key === 'End') destino = n;
  else if (e.key === 'PageDown') destino = Math.min(n, i + 10);
  else if (e.key === 'PageUp') destino = Math.max(1, i - 10);
  if (destino === null) return;
  // Las flechas aquí mueven el foco entre miniaturas, no la página.
  e.preventDefault();
  e.stopPropagation();
  setThumbTabbable(destino, true);
});

async function buildOutline() {
  const me = R;
  if (!me?.pdf || me.outlineLoaded) return;
  me.outlineLoaded = true;
  const pane = $('#tab-outline');
  let outline = null;
  try { outline = await me.pdf.getOutline(); } catch { /* sin índice */ }
  if (R !== me) return;
  if (!outline?.length) {
    pane.innerHTML = '<p class="sideInfo">Este PDF no trae índice. Puedes usar marcadores propios en la pestaña Marcas.</p>';
    return;
  }
  pane.replaceChildren();
  const addItems = (items, depth) => {
    for (const item of items) {
      const b = document.createElement('button');
      b.className = 'olItem';
      b.style.paddingLeft = (8 + depth * 16) + 'px';
      b.textContent = item.title || 'Sin título';
      b.onclick = async () => {
        try {
          let dest = item.dest;
          if (typeof dest === 'string') dest = await me.pdf.getDestination(dest);
          if (!dest?.[0]) return;
          const idx = await me.pdf.getPageIndex(dest[0]);
          goTo(idx + 1);
          if (innerWidth <= 700) toggleSide(false);
        } catch { status('Ese enlace del índice no se pudo abrir'); }
      };
      pane.appendChild(b);
      if (item.items?.length) addItems(item.items, depth + 1);
    }
  };
  addItems(outline, 0);
}

// Texto de una página, con caché por volumen abierto y presupuesto
// (techo en páginas y caracteres, desalojo LRU).
async function pageText(me, i) {
  if (me.textCache.has(i)) {
    const t = me.textCache.get(i);
    me.textCache.delete(i);
    me.textCache.set(i, t); // LRU
    return t;
  }
  const page = await me.pdf.getPage(i);
  const tc = await page.getTextContent();
  let text = '';
  for (const item of tc.items) {
    if (!('str' in item)) continue;
    text += item.str + (item.hasEOL ? '\n' : ' ');
  }
  text = text.replace(/[ \t]+/g, ' ').trim();
  me.textCache.set(i, text);
  me.textChars = (me.textChars || 0) + text.length;
  while (me.textCache.size > 1
    && (me.textCache.size > TEXT_MAXPAGES || me.textChars > TEXT_MAXCHARS)) {
    const vieja = me.textCache.keys().next().value;
    if (vieja === i) break;
    me.textChars -= me.textCache.get(vieja)?.length || 0;
    me.textCache.delete(vieja);
  }
  return text;
}

// Normaliza como norm() (sin acentos/mayúsculas, espacios colapsados)
// pero conservando el mapa índice normalizado -> índice original,
// para poder situar cada coincidencia en los items de texto.
function normalizeWithMap(s) {
  let out = '';
  const map = [];
  let pendingSpace = -1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      if (out && pendingSpace < 0) pendingSpace = i;
      continue;
    }
    if (pendingSpace >= 0) { out += ' '; map.push(pendingSpace); pendingSpace = -1; }
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const c of base) { out += c; map.push(i); }
  }
  return { text: out, map };
}

// Rectángulos (fracciones 0-1 de la página) de cada coincidencia de
// la búsqueda en una página, a partir de los items de pdf.js. La
// posición dentro de un item se reparte proporcionalmente a los
// caracteres: aproximación suficiente para resaltar.
async function highlightRects(me, pagina, q) {
  const key = pagina + '|' + q;
  if (me.hlCache?.has(key)) {
    const r = me.hlCache.get(key);
    me.hlCache.delete(key);
    me.hlCache.set(key, r);
    return r;
  }
  const page = await me.pdf.getPage(pagina);
  const tc = await page.getTextContent();
  const vp = page.getViewport({ scale: 1 });
  let full = '';
  const items = [];
  for (const item of tc.items) {
    if (!('str' in item)) continue;
    const start = full.length;
    full += item.str;
    items.push({ item, start, end: full.length });
    full += item.hasEOL ? '\n' : ' ';
  }
  const { text, map } = normalizeWithMap(full);
  const rects = [];
  let desde = 0;
  let occ = -1;
  for (;;) {
    const at = text.indexOf(q, desde);
    if (at < 0 || occ >= 200) break;
    desde = at + Math.max(1, q.length);
    occ++;
    const origStart = map[at];
    const origEnd = (map[at + q.length - 1] ?? origStart) + 1;
    for (const { item, start, end } of items) {
      const segStart = Math.max(start, origStart);
      const segEnd = Math.min(end, origEnd);
      if (segEnd <= segStart || !item.str.length) continue;
      const tx = pdfjsLib?.Util
        ? pdfjsLib.Util.transform(vp.transform, item.transform)
        : item.transform;
      const alto = Math.max(1, Math.hypot(tx[2], tx[3]) || item.height || 10);
      const anchoItem = Math.max(0, item.width || 0);
      const frac0 = (segStart - start) / item.str.length;
      const frac1 = (segEnd - start) / item.str.length;
      rects.push({
        occ,
        x: (tx[4] + anchoItem * frac0) / vp.width,
        y: (tx[5] - alto) / vp.height,
        w: Math.max(0.004, anchoItem * (frac1 - frac0) / vp.width),
        h: alto / vp.height,
      });
    }
  }
  if (me.hlCache) {
    me.hlCache.set(key, rects);
    while (me.hlCache.size > HL_MAXPAGES) {
      me.hlCache.delete(me.hlCache.keys().next().value);
    }
  }
  return rects;
}

let hlSeq = 0;
// Pinta el resaltado sobre la(s) página(s) visibles. En modo página,
// una capa absoluta sobre #pageBox alineada con cada canvas; en
// scroll, una capa dentro de cada .sp pintada. La coincidencia
// actual (anterior/siguiente) va en naranja, el resto en amarillo.
async function renderHighlights() {
  const me = R;
  const seq = ++hlSeq;
  box.querySelectorAll('.hlLayer').forEach((el) => el.remove());
  const busq = me?.search;
  if (!me?.pdf || !busq?.q || !busq.hits.length) return;
  const curHit = busq.hits[busq.cur] || null;
  const capa = (rects, pagina, estilo) => {
    const layer = document.createElement('div');
    layer.className = 'hlLayer';
    layer.setAttribute('aria-hidden', 'true');
    if (estilo) layer.style.cssText = estilo;
    for (const r of rects) {
      const d = document.createElement('div');
      d.className = 'hlBox' + (curHit && curHit.page === pagina
        && curHit.occ === r.occ ? ' cur' : '');
      d.style.left = (r.x * 100) + '%';
      d.style.top = (r.y * 100) + '%';
      d.style.width = (r.w * 100) + '%';
      d.style.height = (r.h * 100) + '%';
      layer.appendChild(d);
    }
    return layer;
  };
  try {
    if (mode() === 'scroll') {
      const visibles = [...box.querySelectorAll('.sp')]
        .filter((d) => d.querySelector('canvas')
          && busq.hits.some((h) => h.page === Number(d.dataset.i)));
      for (const d of visibles) {
        const pagina = Number(d.dataset.i);
        const rects = await highlightRects(me, pagina, busq.q);
        if (seq !== hlSeq || R !== me) return;
        if (d.isConnected && rects.length) d.appendChild(capa(rects, pagina));
      }
    } else {
      const canvases = [...box.querySelectorAll(':scope > canvas')];
      // Los canvas van en orden de lectura salvo RTL, que los invierte.
      const paginas = rtl() ? [...me.pages].reverse() : me.pages;
      for (let i = 0; i < canvases.length; i++) {
        const pagina = paginas[i];
        if (!pagina || !busq.hits.some((h) => h.page === pagina)) continue;
        const rects = await highlightRects(me, pagina, busq.q);
        if (seq !== hlSeq || R !== me) return;
        const c = canvases[i];
        if (!c.isConnected || !rects.length) continue;
        box.appendChild(capa(rects, pagina,
          `left:${c.offsetLeft}px;top:${c.offsetTop}px;`
          + `width:${c.clientWidth}px;height:${c.clientHeight}px;right:auto;bottom:auto`));
      }
    }
  } catch { /* sin resaltado si el texto falla: la búsqueda sigue */ }
}

function updateSearchNav() {
  const busq = R?.search;
  const total = busq?.hits.length || 0;
  $('#searchPrev').disabled = !total;
  $('#searchNext').disabled = !total;
  $('#searchCount').textContent = total
    ? (busq.cur >= 0 ? `${busq.cur + 1} de ${total}`
      : `${total} ${total === 1 ? 'coincidencia' : 'coincidencias'}`)
    : '';
  document.querySelectorAll('#searchResults .srItem').forEach((b) => {
    const activa = total && busq.cur >= 0
      && Number(b.dataset.page) === busq.hits[busq.cur].page;
    b.classList.toggle('on', !!activa);
  });
}
// Anterior/siguiente con vuelta al principio/final, contador y
// resaltado de la coincidencia actual en la página.
function goSearchHit(delta) {
  const me = R;
  const busq = me?.search;
  if (!me?.pdf || !busq?.hits.length) return;
  busq.cur = busq.cur < 0
    ? (delta > 0 ? 0 : busq.hits.length - 1)
    : (busq.cur + delta + busq.hits.length) % busq.hits.length;
  const hit = busq.hits[busq.cur];
  updateSearchNav();
  goTo(hit.page);
  if (mode() === 'scroll' && me.tops && me.sz) {
    // Centrar la coincidencia, no solo el principio de la página.
    highlightRects(me, hit.page, busq.q).then((rects) => {
      if (R !== me) return;
      const r = rects.find((x) => x.occ === hit.occ);
      if (!r) return;
      const [w, h] = me.sz[hit.page - 1];
      const altoPagina = me.Wc * h / w;
      stg.scrollTop = Math.max(0,
        (me.tops[hit.page - 1] || 0) + r.y * altoPagina - stg.clientHeight * 0.35);
      renderHighlights();
    }).catch(() => {});
  } else {
    renderHighlights();
  }
  if (innerWidth <= 700 && document.activeElement?.closest?.('#searchResults')) {
    toggleSide(false);
  }
}
$('#searchPrev').addEventListener('click', () => goSearchHit(-1));
$('#searchNext').addEventListener('click', () => goSearchHit(1));

let searchSeq = 0;
async function searchPdf(query) {
  const me = R;
  const seq = ++searchSeq;
  const q = norm(query);
  const info = $('#searchInfo');
  const boxEl = $('#searchResults');
  boxEl.replaceChildren();
  if (!q || !me?.pdf) {
    if (me) me.search = null;
    info.textContent = '';
    updateSearchNav();
    renderHighlights();
    return;
  }
  const busq = me.search = { q, query, hits: [], cur: -1 };
  me.hlCache?.clear();
  updateSearchNav();
  const n = me.pdf.numPages;
  let paginas = 0;
  info.textContent = 'Buscando…';
  for (let i = 1; i <= n; i++) {
    if (seq !== searchSeq || R !== me) return;
    let text = '';
    try { text = await pageText(me, i); } catch { continue; }
    const plain = text.replace(/\s+/g, ' ');
    const normPlain = norm(plain);
    let at = normPlain.indexOf(q);
    if (at >= 0) {
      paginas++;
      let occ = 0;
      const primero = at;
      while (at >= 0 && busq.hits.length < 500) {
        busq.hits.push({ page: i, occ: occ++ });
        at = normPlain.indexOf(q, at + Math.max(1, q.length));
      }
      const start = Math.max(0, primero - 45);
      const snippet = (start ? '…' : '') + plain.slice(start, primero + q.length + 65) + '…';
      const b = document.createElement('button');
      b.className = 'srItem';
      b.dataset.page = i;
      b.innerHTML = `<b>Página ${i}${occ > 1 ? ' · ' + occ + ' coincidencias' : ''}</b>`
        + `<span>${esc(snippet)}</span>`;
      b.onclick = () => {
        const idx = busq.hits.findIndex((h) => h.page === i);
        if (idx >= 0) { busq.cur = idx - 1; goSearchHit(1); }
        else goTo(i);
        if (innerWidth <= 700) toggleSide(false);
      };
      boxEl.appendChild(b);
      updateSearchNav();
      if (busq.hits.length >= 500) {
        info.textContent = '500 coincidencias o más. Afina la búsqueda.';
        renderHighlights();
        return;
      }
    }
    if (i % 25 === 0) {
      info.textContent = `Buscando… ${i}/${n} páginas · ${busq.hits.length} coincidencias`;
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  if (seq !== searchSeq || R !== me) return;
  info.textContent = busq.hits.length
    ? `${busq.hits.length} coincidencia${busq.hits.length === 1 ? '' : 's'} `
      + `en ${paginas} página${paginas === 1 ? '' : 's'} con «${query}»`
    : `Sin resultados para «${query}». Si es un manga escaneado, puede que no tenga texto.`;
  updateSearchNav();
  renderHighlights();
}
$('#searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const query = $('#searchQ').value.trim();
  // Repetir la misma búsqueda (Enter otra vez) salta a la siguiente
  // coincidencia, como en los lectores de PDF.
  if (R?.search?.query === query && R.search.hits.length) goSearchHit(1);
  else searchPdf(query);
});
$('#pageTextBtn').addEventListener('click', async () => {
  if (!R?.pdf) return;
  const pre = $('#pageText');
  pre.hidden = false;
  pre.textContent = 'Extrayendo texto…';
  try {
    const text = await pageText(R, R.p);
    pre.textContent = text || 'Esta página no tiene texto extraíble (probablemente es una imagen).';
  } catch (e) {
    pre.textContent = 'No se pudo extraer: ' + e.message;
  }
});

// Marcadores propios, guardados con el progreso y sincronizados.
const bookmarks = () => (Array.isArray(vs(R.v.id).bm) ? vs(R.v.id).bm : []);
function toggleBookmark() {
  if (!R?.pdf) return;
  const page = R.p;
  const bm = bookmarks();
  const adding = !bm.includes(page);
  const next = adding ? [...bm, page].sort((a, b) => a - b) : bm.filter((p) => p !== page);
  const bmDel = { ...(vs(R.v.id).bmDel || {}) };
  if (adding) delete bmDel[page];
  else bmDel[page] = Date.now(); // tombstone: no resucita al fusionar
  setVol(R.v.id, { bm: next, bmDel });
  status(next.includes(page) ? `Página ${page} marcada` : `Marca de la página ${page} quitada`);
  ui();
  refreshMarks();
}
function refreshMarks() {
  const pane = $('#tab-marks');
  if (!R) { pane.replaceChildren(); return; }
  const bm = bookmarks();
  pane.innerHTML = bm.length
    ? ''
    : '<p class="sideInfo">Sin marcadores en este volumen. Pulsa ☆ en la barra superior o la tecla B para marcar la página actual.</p>';
  for (const page of bm) {
    const row = document.createElement('div');
    row.className = 'markItem';
    const go = document.createElement('button');
    go.className = 'go';
    go.textContent = 'Página ' + page;
    go.onclick = () => {
      goTo(page);
      if (innerWidth <= 700) toggleSide(false);
    };
    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Quitar marcador de la página ' + page);
    del.onclick = () => {
      const bmDel = { ...(vs(R.v.id).bmDel || {}), [page]: Date.now() };
      setVol(R.v.id, { bm: bookmarks().filter((p) => p !== page), bmDel });
      ui();
      refreshMarks();
    };
    row.append(go, del);
    pane.appendChild(row);
  }
}

// ---- interfaz y navegación del lector ----
function ui() {
  if (!R?.pdf || !R.pages) return;
  const n = R.pdf.numPages;
  const i = R.s.vols.findIndex((v) => v.id === R.v.id);
  const last = Math.max(...R.pages) >= n;
  const sc = mode() === 'scroll';
  $('#rt').textContent = `${R.s.name} · ${R.v.name}`;
  const pn = $('#pn');
  pn.type = R.pages.length > 1 ? 'text' : 'number';
  if (document.activeElement !== pn) {
    pn.value = R.pages.length > 1 ? R.pages.join('-') : R.p;
  }
  $('#pt').textContent = '/ ' + n;
  $('#zl').textContent = Math.round((sc ? cfg.zw : Z.s) * 100) + '%';
  $('#nx').hidden = !(last && R.s.vols[i + 1]);
  $('#pv').hidden = !(R.pages[0] <= 1 && R.s.vols[i - 1]);
  if (document.activeElement?.hidden) {
    try { $('#reader').focus({ preventScroll: true }); } catch { /* sin foco */ }
  }
  const marked = bookmarks().includes(R.p);
  $('#markBtn').textContent = marked ? '★' : '☆';
  $('#markBtn').setAttribute('aria-pressed', String(marked));
  const labels = {
    mode: { auto: 'Auto', single: '1 página', double: '2 páginas', scroll: 'Scroll vertical' }[mode()],
    dir: rtl() ? '← Der. a izq.' : 'Izq. a der. →',
    fit: cfg.fit === 'page' ? 'Página entera' : 'Ancho',
    theme: THEMES[cfg.theme][0],
    img: IMG_FILTERS[cfg.img][0],
  };
  document.querySelectorAll('[data-r]').forEach((b) => {
    if (labels[b.dataset.r]) b.textContent = labels[b.dataset.r];
  });
  document.querySelector('[data-r="dir"]').hidden = sc;
  document.querySelector('[data-r="fit"]').hidden = sc;
  $('#reader').style.setProperty('--sb', THEMES[cfg.theme][1]);
  hl();
  announcePage();
}
function goTo(p) {
  if (!R?.pdf) return;
  p = Math.min(R.pdf.numPages, Math.max(1, Math.round(p) || 1));
  if (mode() === 'scroll') {
    R.p = p;
    R.pages = [p];
    R.an = null;
    R.o = 0;
    if (R.tops) stg.scrollTo({ top: R.tops[p - 1] || 0 });
    else draw();
    ui();
    saveNow();
  } else {
    R.keepZ = 0;
    R.p = p;
    draw();
  }
}
$('#pn').addEventListener('change', (e) => {
  goTo(parseInt(e.target.value, 10));
  e.target.blur();
});
$('#pn').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeReader(); return; }
  e.stopPropagation();
  if (e.key === 'Enter') e.target.blur();
});
$('#pn').addEventListener('focus', (e) => e.target.select());

function openVolAt(index) {
  const v = R.s.vols[index];
  if (v) openReader(v.id);
}
function go(d, keepZoom = 0) {
  if (!R?.pdf) return;
  if (mode() === 'scroll') {
    const atEnd = stg.scrollTop + stg.clientHeight >= stg.scrollHeight - 4;
    const atStart = stg.scrollTop <= 4;
    if (cfg.autoNext && d > 0 && atEnd) {
      const i = R.s.vols.findIndex((v) => v.id === R.v.id);
      if (R.s.vols[i + 1]) { openVolAt(i + 1); return; }
    }
    if (cfg.autoNext && d < 0 && atStart) {
      const i = R.s.vols.findIndex((v) => v.id === R.v.id);
      if (R.s.vols[i - 1]) { openVolAt(i - 1); return; }
    }
    stg.scrollBy({ top: d * stg.clientHeight * 0.85, behavior: 'smooth' });
    return;
  }
  const n = R.pdf.numPages;
  const i = R.s.vols.findIndex((v) => v.id === R.v.id);
  if (d > 0 && Math.max(...R.pages) >= n) {
    if (cfg.autoNext && R.s.vols[i + 1]) openVolAt(i + 1);
    return;
  }
  if (d < 0 && R.pages[0] <= 1) {
    if (cfg.autoNext && R.s.vols[i - 1]) openVolAt(i - 1);
    return;
  }
  R.keepZ = keepZoom;
  R.p = d > 0 ? Math.max(...R.pages) + 1 : R.pages[0] - 1;
  draw();
}
const side = (d, k) => go(mode() !== 'scroll' && rtl() ? -d : d, k);

function toggleSide(force) {
  cfg.side = force !== undefined ? force : !cfg.side;
  saveCfg();
  $('#reader').classList.toggle('sd', cfg.side);
  if (!cfg.side && $('#side').contains(document.activeElement)) {
    try { $('#reader').focus({ preventScroll: true }); } catch { /* sin foco */ }
  }
  setInert($('#side'), !cfg.side);
  if (cfg.side) buildSide();
  setTimeout(() => R?.pdf && draw(), 30);
}
async function acquireWake() {
  if (!cfg.wake || !R || document.hidden || !panelVisible || wl) return;
  try {
    wl = await navigator.wakeLock?.request('screen');
    wl?.addEventListener?.('release', () => { wl = null; });
  } catch { wl = null; /* sin permiso */ }
}
function releaseWake() {
  const cur = wl;
  wl = null;
  cur?.release?.().catch(() => {});
}
function shut() {
  if (!R) return;
  saveNow();
  cleanPdf(R); // aborta descarga/carga/pintados en curso
  R = null;
  rid++;
  searchSeq++;
  hlSeq++;
  hideReaderError();
  $('#reader').hidden = true;
  $('#reader').removeAttribute('aria-busy');
  box.replaceChildren();
  document.body.style.overflow = '';
  if (wl) { wl.release().catch(() => {}); wl = null; }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  // Fondo otra vez interactivo antes de restaurar el foco.
  deactivateReaderModal();
  render();
  postShell('lector-cerrado');
  if (afterSheet) {
    const a = afterSheet;
    afterSheet = null;
    // Al cerrar la ficha se vuelve a la tarjeta que abrió el lector,
    // no a un botón del lector ya oculto.
    const destino = restoreReturnFocus();
    if (destino) lastFocus = destino;
    openSheet(a);
  } else {
    restoreReturnFocus();
  }
  lastAnnouncedPage = '';
}
const closeReader = () => (history.state?.r ? history.back() : shut());
addEventListener('popstate', () => { if (R) shut(); });

// Trampa de foco del diálogo: Tab/Shift+Tab circulan solo por los
// controles visibles del lector (barras ocultas, panel cerrado y
// paneles de pestaña ocultos quedan fuera por inert/visibility y
// por el filtro de visibilidad de aquí).
$('#reader').addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || !R || $('#reader').hidden) return;
  const focusables = [...$('#reader').querySelectorAll(
    'button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.getClientRects().length
      && !el.closest('[hidden]') && !el.closest('.bar.h'));
  e.preventDefault();
  if (!focusables.length) {
    try { $('#reader').focus({ preventScroll: true }); } catch { /* sin foco */ }
    return;
  }
  const i = focusables.indexOf(document.activeElement);
  const destino = i < 0
    ? (e.shiftKey ? focusables[focusables.length - 1] : focusables[0])
    : focusables[(i + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length];
  destino.focus({ preventScroll: true });
});

$('#reader').addEventListener('click', (e) => {
  const b = e.target.closest('[data-r]');
  if (b && R) {
    const a = b.dataset.r;
    if (a === 'close') return closeReader();
    if (a === 'list') { afterSheet = R.s.id; return closeReader(); }
    if (a === 'mark') return toggleBookmark();
    if (a === 'nextvol' || a === 'prevvol') {
      const i = R.s.vols.findIndex((v) => v.id === R.v.id);
      return openVolAt(i + (a === 'nextvol' ? 1 : -1));
    }
    if (a === 'fs') {
      const p = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen?.();
      p?.catch?.(() => {});
      return;
    }
    if (a === 'zin' || a === 'zout') return zoomBtn(a === 'zin' ? 1.25 : 0.8);
    if (a === 'zfit') {
      if (mode() === 'scroll') { capAnchor(0.5); cfg.zw = 1; saveCfg(); return draw(); }
      Z.s = 1;
      clampZ();
      box.classList.add('an');
      applyZ();
      return setTimeout(() => box.classList.remove('an'), 260);
    }
    if (a === 'side') return toggleSide();
    if (a === 'mode') {
      const modes = ['auto', 'single', 'double', 'scroll'];
      const next = modes[(modes.indexOf(mode()) + 1) % modes.length];
      const fallback = ['Manhwa', 'Novela'].includes(typeOf(R.s)) ? 'scroll' : cfg.mode;
      setMeta(R.s.id, { vm: next === fallback ? '' : next });
    }
    if (a === 'fit') cfg.fit = cfg.fit === 'page' ? 'width' : 'page';
    if (a === 'theme') cfg.theme = (cfg.theme + 1) % THEMES.length;
    if (a === 'img') {
      const keys = Object.keys(IMG_FILTERS);
      cfg.img = keys[(keys.indexOf(cfg.img) + 1) % keys.length];
      look();
    }
    if (a === 'dir') setMeta(R.s.id, { rtl: !rtl() });
    saveCfg();
    if (R.pdf) draw();
    return;
  }
  if (e.target.closest('.bar,#side') || !R?.pdf || mode() !== 'scroll') return;
  const f = e.clientY / innerHeight;
  if (f < 0.25) go(-1);
  else if (f > 0.75) go(1);
  else tglBars();
});

addEventListener('keydown', (e) => {
  if (!R || $('#reader').hidden) return;
  // Escape cierra el diálogo modal también desde inputs (buscar,
  // número de página) y con el panel de error visible.
  if (e.key === 'Escape') { e.preventDefault(); closeReader(); return; }
  // F3/Shift+F3: siguiente/anterior coincidencia de la búsqueda.
  if (e.key === 'F3' && R.search?.hits.length) {
    e.preventDefault();
    goSearchHit(e.shiftKey ? -1 : 1);
    return;
  }
  // Ctrl+←/→ cambia de panel y Ctrl+F/B son del navegador: el lector
  // no debe reaccionar además a esas combinaciones.
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  // Dentro del panel lateral, flechas/Inicio/Fin son de sus controles
  // (miniaturas, pestañas), no paso de página.
  if (e.target.closest?.('#side')) return;
  const k = e.key;
  if (k === ' ' && e.target.closest?.('button')) return; // activación nativa
  if (k === 'ArrowRight') side(1);
  else if (k === 'ArrowLeft') side(-1);
  else if (k === ' ' || k === 'PageDown' || (k === 'ArrowDown' && mode() === 'scroll')) {
    e.preventDefault();
    go(1);
  } else if (k === 'PageUp' || (k === 'ArrowUp' && mode() === 'scroll')) go(-1);
  else if (k === 'Home') goTo(1);
  else if (k === 'End') goTo(R.pdf?.numPages || 1);
  else if (k === 'Escape') closeReader();
  else if (k === 'f' || k === 'F') {
    const p = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen?.();
    p?.catch?.(() => {});
  } else if (k === 'b' || k === 'B') toggleBookmark();
  else if (k === '/') {
    e.preventDefault();
    if (!cfg.side) toggleSide(true);
    setTab('search');
  } else if (mode() !== 'scroll' && (k === '+' || k === '-' || k === '0')) {
    if (k === '0') Z.s = 1;
    else Z.s = Math.min(6, Math.max(1, Z.s * (k === '+' ? 1.4 : 1 / 1.4)));
    clampZ();
    applyZ();
  }
});
let resizeTimer = 0;
addEventListener('resize', () => {
  updateColumns();
  capAnchor(0);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => R?.pdf && draw(), 250);
});
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    saveNow();
    releaseWake();
    // No se sube a ciegas al ocultar/cerrar: sin pull previo se
    // pisaría otro dispositivo. Queda pendingSync para la vuelta.
    if (pendingSync) saveKV('pendingSync', true);
    flushAllKV();
  } else {
    await acquireWake();
    if (pendingSync && navigator.onLine && (cfg.roots.length || pfid)) flushPush();
  }
});
addEventListener('pagehide', () => {
  saveNow();
  releaseWake();
  if (pendingSync) saveKV('pendingSync', true);
  flushAllKV();
});

// ---------- eventos de biblioteca y ficha ----------
const okSyncOrLocal = () => (cfg.roots.length ? sync(true) : $('#filesIn').click());
// Pull-to-refresh (panel-bridge): con raíces de Drive sincroniza sin
// interacción (sync devuelve promesa booleana; si ya hay una en curso,
// la misma). Sin raíces NO abre el selector de archivos —eso es para el
// botón—: repinta lo local y lo dice, en vez de fingir una recarga.
window.__recargarPanel = async () => {
  if (!cfg.roots.length) {
    render();
    return { ok: false, error: 'Sin carpetas de Drive: nada que sincronizar' };
  }
  const ok = await sync(false);
  return ok ? { ok: true } : { ok: false, error: 'No se pudo sincronizar con Drive' };
};
$('#main').addEventListener('click', (e) => {
  const cont = e.target.closest('[data-cv]');
  if (cont) return openReader(cont.dataset.cv);
  const info = e.target.closest('[data-info]');
  if (info) return openSheet(info.dataset.info);
  const card = e.target.closest('[data-id]');
  if (card) {
    const s = lib.find((x) => x.id === card.dataset.id);
    const r = s && resumeVol(s);
    if (r) return openReader(r.id);
    if (s) status('Esa obra no tiene volúmenes', 5000);
  }
  if (e.target.id === 'go') okSyncOrLocal();
  if (e.target.id === 'clearFilters') limpiarFiltros();
});
function limpiarFiltros() {
  F.q = ''; F.type = ''; F.st = ''; F.fav = false;
  $('#q').value = '';
  tiposAbierto = false;
  applyQuickActions();
  render();
}
$('#filters').addEventListener('click', (e) => {
  if (e.target.closest('#filtroTipo')) {
    tiposAbierto = !tiposAbierto;
    renderFiltros();
    return;
  }
  if (e.target.closest('#limpiarFiltros')) return limpiarFiltros();
  const b = e.target.closest('[data-f]');
  if (!b) return;
  const k = b.dataset.f;
  if (k === 'fav') F.fav = !F.fav;
  else if (k === 'st' && !b.dataset.v) { F.st = ''; F.fav = false; }
  else F[k] = F[k] === b.dataset.v ? '' : b.dataset.v;
  if (k === 'type') tiposAbierto = false;
  applyQuickActions();
  render();
  // Los chips se repintan: el foco vuelve al equivalente tocado (o al
  // botón Tipo si el panel se cerró) para no perder el sitio con teclado.
  const destino = k === 'type' ? $('#filtroTipo')
    : document.querySelector(`#chipsEstado [data-f="${k}"][data-v="${b.dataset.v}"]`);
  destino?.focus({ preventScroll: true });
});
$('#filters').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && tiposAbierto) {
    tiposAbierto = false;
    renderFiltros();
    $('#filtroTipo').focus({ preventScroll: true });
  }
});
$('#filters').addEventListener('change', (e) => {
  if (e.target.id === 'so') { F.sort = e.target.value; render(); }
});
let searchTimer = 0;
$('#q').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { F.q = e.target.value; render(); }, 120);
});
$('#sy').addEventListener('click', okSyncOrLocal);
$('#loFiles').addEventListener('click', () => $('#filesIn').click());
$('#loFolder').addEventListener('click', () => $('#folderIn').click());
// Acciones rápidas de cabecera (elegibles/ordenables por prefs).
$('#pz').addEventListener('click', openPersonalizar);
$('#pzCfg').addEventListener('click', openPersonalizar);
$('#qaFav').addEventListener('click', () => {
  F.fav = !F.fav;
  applyQuickActions();
  render();
});
$('#qaView').addEventListener('click', () => {
  const cur = vistaOverride || curPrefs.layoutObras;
  vistaOverride = cur === 'lista' ? 'rejilla' : 'lista';
  look();
  applyQuickActions();
});
const quickRun = {
  buscar: () => { const q = $('#q'); q.hidden = false; q.focus(); q.select(); },
  sincronizar: () => okSyncOrLocal(),
  anadirArchivos: () => $('#filesIn').click(),
  anadirCarpeta: () => $('#folderIn').click(),
  favoritos: () => $('#qaFav').click(),
  vista: () => $('#qaView').click(),
  personalizar: () => openPersonalizar(),
  ajustes: () => openCfg(),
};
// Atajos configurables (prefs.atajos): solo en la biblioteca, nunca
// con el lector abierto, escribiendo en un campo o con un diálogo.
addEventListener('keydown', (e) => {
  if (R || !$('#reader').hidden || e.repeat || e.isComposing) return;
  if (document.querySelector('dialog[open]')) return;
  const t = e.target;
  if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)
    || t.isContentEditable)) return;
  if ((e.key === ' ' || e.key === 'Enter') && t?.closest?.('button,a')) return;
  for (const [action, combo] of Object.entries(curPrefs.atajos)) {
    if (action === 'personalizar' && inShell) continue; // lo hace el puente
    if (combo && shortcutMatches(e, combo)) {
      e.preventDefault();
      quickRun[action]?.();
      return;
    }
  }
});

// ---- Menú contextual de obras y volúmenes ----
// Acciones activables en prefs.menus.biblioteca; abrir/ficha (obras) y
// abrir/leído (volúmenes) son críticas y siempre están. El resto de
// acciones sigue también en la ficha, así que ocultarlas aquí no
// pierde ninguna función.
let ctxState = null;
let ctxSuppressClickUntil = 0;
function ctxItems(side, saga, vol) {
  const on = curPrefs.menus[side];
  const m = sm(saga.id);
  const loc = isLoc(saga.id);
  const x = vol ? vs(vol.id) : {};
  const defs = side === 'obras' ? [
    ['abrir', '▶ Leer', true],
    ['ficha', '☰ Volúmenes y opciones', true],
    ['favorito', m.fav ? '♥ Quitar de favoritos' : '♡ Favorito', true],
    ['portada', 'Cambiar portada', true],
    ['buscar-portada', 'Buscar portada online', true],
    ['portada-original', 'Portada original', !!(m.cover || m.cv || m.malCover)],
    ['quitar-dispositivo', 'Quitar del dispositivo', loc],
    ['eliminar', 'Eliminar y borrar progreso', loc],
  ] : [
    ['abrir', '▶ Leer', true],
    ['leido', x.done ? '✓ Leído (desmarcar)' : '✓ Marcar leído', true],
    ['portada', 'Usar como portada', true],
    ['descargar', off.has(vol.id) && DX.has(vol.id)
      ? 'Quitar copia sin conexión' : 'Descargar / sin conexión', !loc],
    ['quitar-dispositivo', 'Quitar del dispositivo', loc],
    ['eliminar', 'Eliminar y borrar progreso', loc],
  ];
  return defs.filter(([id, , show]) => show && on[id]);
}
function closeCtxMenu() {
  const menu = $('#ctxMenu');
  if (menu) {
    try { menu.hidePopover?.(); } catch { /* no estaba abierto */ }
    menu.hidden = true;
    menu.replaceChildren();
  }
  ctxState = null;
}
function openCtxMenu(side, sid, vid, x, y) {
  if (curPrefs.menus.contextual === false) return;
  const saga = lib.find((v) => v.id === sid);
  if (!saga) return;
  const vol = vid ? saga.vols.find((v) => v.id === vid) : null;
  if (side === 'volumenes' && !vol) return;
  const items = ctxItems(side, saga, vol);
  if (!items.length) return;
  ctxState = { side, sid, vid };
  const menu = $('#ctxMenu');
  menu.innerHTML = items.map(([id, label]) =>
    `<button type="button" role="menuitem" data-ctx="${esc(id)}"${
      id === 'eliminar' ? ' class="dg"' : ''}>${esc(label)}</button>`).join('');
  // Popover = capa superior: visible también sobre la ficha modal.
  // Sin popover, se mete dentro del diálogo abierto si lo hay.
  const dlg = $('#sheetDlg');
  if (!menu.showPopover && dlg.open && menu.parentElement !== dlg) dlg.appendChild(menu);
  if (!menu.showPopover && !dlg.open && menu.parentElement !== document.body) {
    document.body.appendChild(menu);
  }
  menu.hidden = false;
  try { menu.showPopover?.(); } catch { /* ya abierto */ }
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  menu.querySelector('button')?.focus();
}
function sheetButton(action, vid) {
  // Reutiliza el flujo ya probado de la ficha (confirmaciones incluidas).
  const sel = `#sheetDlg [data-a="${action}"]`
    + (vid ? `[data-v="${CSS.escape(vid)}"]` : '');
  document.querySelector(sel)?.click();
}
async function runCtxAction(action) {
  const st = ctxState;
  closeCtxMenu();
  if (!st) return;
  const saga = lib.find((v) => v.id === st.sid);
  if (!saga) return;
  if (st.side === 'obras') {
    if (action === 'abrir') {
      const r = resumeVol(saga);
      if (r) openReader(r.id);
      else status('Esa obra no tiene volúmenes', 5000);
      return;
    }
    if (action === 'ficha') return openSheet(st.sid);
    if (action === 'favorito') {
      setMeta(st.sid, { fav: !sm(st.sid).fav });
      render();
      return;
    }
    openSheet(st.sid);
    sheetButton({ portada: 'cover', 'buscar-portada': 'mal',
      'portada-original': 'uncover', 'quitar-dispositivo': 'offsaga',
      eliminar: 'delsaga' }[action]);
    return;
  }
  const vol = saga.vols.find((v) => v.id === st.vid);
  if (!vol) return;
  if (action === 'abrir') {
    const dlg = $('#sheetDlg');
    if (dlg.open) dlg.close();
    return openReader(st.vid);
  }
  if (action === 'leido') {
    const on = !vs(st.vid).done;
    const plan = markDonePlan(saga.vols, st.vid, on, cfg.casc, vs);
    if (plan.patches.length > 1 && !confirm(on
      ? `Se marcarán como leídos ${plan.patches.length} volúmenes (este y los anteriores). ¿Continuar?`
      : `Se desmarcarán ${plan.patches.length} volúmenes (este y los siguientes). ¿Continuar?`)) return;
    markDone(saga, st.vid, on, { undoToast: true });
    if ($('#sheetDlg').open) openSheet(st.sid);
    render();
    return;
  }
  if (!$('#sheetDlg').open) openSheet(st.sid);
  if (action === 'portada') return sheetButton('vcover', st.vid);
  if (action === 'descargar') {
    // En caché sin fijar: el botón de la ficha es «pin»; si no, «dl».
    const pin = document.querySelector(
      `#sheetDlg [data-a="pin"][data-v="${CSS.escape(st.vid)}"]`);
    if (pin) { pin.click(); return; }
    return sheetButton('dl', st.vid);
  }
  sheetButton(action === 'eliminar' ? 'delvol' : 'offvol', st.vid);
}
$('#ctxMenu').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ctx]');
  if (b) runCtxAction(b.dataset.ctx);
});
$('#ctxMenu').addEventListener('keydown', (e) => {
  const btns = [...$('#ctxMenu').querySelectorAll('button')];
  const i = btns.indexOf(document.activeElement);
  if (e.key === 'Escape') { e.preventDefault(); closeCtxMenu(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
  else if (e.key === 'ArrowUp') {
    e.preventDefault();
    btns[(i - 1 + btns.length) % btns.length]?.focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#ctxMenu')) closeCtxMenu();
}, true);
addEventListener('resize', closeCtxMenu);
document.addEventListener('scroll', closeCtxMenu, true);
const ctxTarget = (t) => {
  const row = t?.closest?.('.volRow[data-vid]');
  if (row) return { side: 'volumenes', sid: row.dataset.sid, vid: row.dataset.vid };
  const card = t?.closest?.('#main [data-card]');
  if (card) return { side: 'obras', sid: card.dataset.card, vid: null };
  return null;
};
document.addEventListener('contextmenu', (e) => {
  if (R) return;
  const hit = ctxTarget(e.target);
  if (!hit) return;
  e.preventDefault();
  openCtxMenu(hit.side, hit.sid, hit.vid, e.clientX, e.clientY);
});
document.addEventListener('keydown', (e) => {
  if (R || (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10'))) return;
  const hit = ctxTarget(e.target);
  if (!hit) return;
  e.preventDefault();
  const r = e.target.getBoundingClientRect?.() || { left: 16, bottom: 16 };
  openCtxMenu(hit.side, hit.sid, hit.vid, r.left, r.bottom);
});
// Pulsación larga en táctil (sin interferir con el scroll: si se mueve, cancela).
let ctxPress = null;
document.addEventListener('pointerdown', (e) => {
  if (R || e.pointerType === 'mouse') return;
  const hit = ctxTarget(e.target);
  if (!hit) return;
  ctxPress = { ...hit, x: e.clientX, y: e.clientY,
    timer: setTimeout(() => {
      ctxSuppressClickUntil = Date.now() + 500;
      openCtxMenu(hit.side, hit.sid, hit.vid, e.clientX, e.clientY);
    }, 550) };
});
const cancelCtxPress = (e) => {
  if (!ctxPress) return;
  if (e?.type === 'pointermove'
    && Math.hypot(e.clientX - ctxPress.x, e.clientY - ctxPress.y) < 10) return;
  clearTimeout(ctxPress.timer);
  ctxPress = null;
};
document.addEventListener('pointermove', cancelCtxPress);
document.addEventListener('pointerup', cancelCtxPress);
document.addEventListener('pointercancel', cancelCtxPress);
document.addEventListener('click', (e) => {
  if (Date.now() < ctxSuppressClickUntil && ctxTarget(e.target)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
$('#filesIn').addEventListener('change', async (e) => {
  try { await importLocalFiles(e.target.files); } finally { e.target.value = ''; }
});
$('#folderIn').addEventListener('change', async (e) => {
  try { await importLocalFiles(e.target.files); } finally { e.target.value = ''; }
});

document.addEventListener('load', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.coverImg) return;
  coverMem.add(img.src);
  img.classList.add('lista');
}, true);

// Miniatura caducada: se descarta y se busca portada alternativa.
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.coverImg) return;
  brokenThumbs.add(img.src);
  img.remove();
  const s = lib.find((x) => x.id === img.dataset.coverImg);
  if (!s) return;
  if (sm(s.id).malCover === img.src) {
    // v1.8: sin conexión no se descarta una portada buena ni se repinta
    // todo; solo con red se da por caducada y se busca alternativa.
    if (navigator.onLine === false) return;
    setMeta(s.id, { malCover: '', malFailAt: Date.now() });
    queueCover(s);
  } else {
    queueCover(s);
  }
}, true);

$('#sheetDlg').addEventListener('click', async (e) => {
  const dlg = $('#sheetDlg');
  if (e.target === dlg) return closeSheet();
  const open = e.target.closest('[data-open]');
  if (open) {
    dlg.close();
    return openReader(open.dataset.open);
  }
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const id = cur;
  const s = lib.find((x) => x.id === id);
  if (!s) return;
  const a = b.dataset.a;
  const v = b.dataset.v;
  if (a === 'close') return closeSheet();
  if (a === 'type') setMeta(id, { type: sm(id).type === b.dataset.t ? '' : b.dataset.t });
  if (a === 'fav') setMeta(id, { fav: !sm(id).fav });
  if (a === 'uncover') setMeta(id, { cover: '', cv: '', malCover: '', malTried: true });
  if (a === 'vcover') {
    try {
      b.textContent = '…';
      await volCover(s, v);
    } catch (er) { status('Portada: ' + er.message, 5000); }
  }
  if (a === 'delvol' || a === 'delsaga' || a === 'offvol' || a === 'offsaga') {
    const all = a === 'delsaga' || a === 'offsaga';
    const keepProgress = a === 'offvol' || a === 'offsaga';
    if (!confirm(keepProgress
      ? (all
        ? `¿Quitar «${s.name}» de este dispositivo? El progreso se conserva y se re-enlazará si vuelves a importar los PDFs.`
        : '¿Quitar este volumen de este dispositivo? El progreso se conserva.')
      : (all
        ? `¿Eliminar «${s.name}», sus PDFs de este dispositivo y su progreso en todos los dispositivos?`
        : '¿Eliminar este volumen y su progreso en todos los dispositivos?'))) return;
    await delLocal(id, all ? null : v, { keepProgress });
    if (!lib.find((x) => x.id === id)) return closeSheet();
    render();
  }
  if (a === 'cover') return $('#cvIn').click();
  if (a === 'mal') {
    b.textContent = 'Buscando…';
    b.disabled = true;
    let candidates = [];
    try {
      candidates = await findCovers(s.name, 6);
    } catch (er) {
      b.disabled = false;
      b.textContent = 'Buscar portada';
      status('Portadas: ' + er.message + '. Se reintentará cuando haya conexión.', 6000, true);
      return;
    }
    b.disabled = false;
    b.textContent = 'Buscar portada';
    const pick = $('#coverPick');
    if (!candidates.length) {
      pick.innerHTML = '<p style="color:var(--mu);font-size:13px">No se encontraron portadas para «'
        + esc(cleanCoverName(s.name) || s.name) + '».</p>';
      return;
    }
    pick.innerHTML = '<div class="coverPick">' + candidates.map((c, i) =>
      `<button data-pick="${i}" title="${esc(c.title)}"><img src="${esc(c.url)}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${esc(c.source)} · ${esc(c.title)}</span></button>`).join('') + '</div>';
    pick.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.onclick = () => {
        setMeta(id, {
          malCover: candidates[Number(btn.dataset.pick)].url,
          cover: '', cv: '', malTried: false,
        });
        openSheet(id);
        render();
      };
    });
    return;
  }
  if (a === 'done') {
    const on = !vs(v).done;
    const plan = markDonePlan(s.vols, v, on, cfg.casc, vs);
    if (plan.patches.length > 1 && !confirm(on
      ? `Se marcarán como leídos ${plan.patches.length} volúmenes (este y los anteriores). ¿Continuar?`
      : `Se desmarcarán ${plan.patches.length} volúmenes (este y los siguientes). ¿Continuar?`)) return;
    markDone(s, v, on, { undoToast: true });
  }
  if (a === 'pin') {
    DX.add(v);
    AC = AC.filter((x) => x !== v);
    saveKV('dx', [...DX]);
    saveKV('ac', AC);
    status('Fijado sin conexión');
  }
  if (a === 'dl') {
    if (off.has(v) && DX.has(v) && !downloads.has(v)) {
      if (!confirm('¿Quitar la copia sin conexión de este volumen?')) return;
      await pdfDel(v).catch(() => {});
      off.delete(v);
      DX.delete(v);
      saveKV('dx', [...DX], true);
    } else {
      return downloadVol(v, b);
    }
  }
  openSheet(id);
  render();
});
$('#sheetDlg').addEventListener('cancel', () => { render(); });

$('#cvIn').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !cur) return;
  try {
    const bmp = await createImageBitmap(f);
    // Recorte centrado a 2:3, como las portadas de la biblioteca.
    const target = 2 / 3;
    let sw = bmp.width;
    let sh = bmp.height;
    if (sw / sh > target) sw = Math.round(sh * target);
    else sh = Math.round(sw / target);
    const sx = Math.round((bmp.width - sw) / 2);
    const sy = Math.round((bmp.height - sh) / 2);
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 600;
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, 400, 600);
    bmp.close?.();
    setMeta(cur, { cover: c.toDataURL('image/jpeg', 0.8), cv: '', malCover: '', malTried: true });
    openSheet(cur);
    render();
  } catch (er) {
    status('No se pudo usar esa imagen: ' + er.message, 5000);
  }
});

// --- Integración con la carcasa y otras pestañas ---
// Abrir PDFs desde fuera (carcasa launchQueue / mensaje abrir-pdfs /
// soltar): se importa y se abre el lector en el primer PDF. Si aún no
// terminó loadState, queda en cola hasta el ack biblioteca-lista.
const externalQueue = [];
let lastExternalSig = '';
let lastExternalAt = 0;
const filesSig = (files) => files.map((f) => f.name + '|' + f.size).sort().join(';');
async function handleExternalFiles(files, { open = true, force = false } = {}) {
  const list = [...files].filter((f) => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '')));
  if (!list.length) return;
  const sig = filesSig(list);
  // panel-bridge reenvía abrir-pdfs como drop: no importar dos veces.
  if (!force && sig === lastExternalSig && Date.now() - lastExternalAt < 3000) return;
  lastExternalSig = sig;
  lastExternalAt = Date.now();
  if (!ready) { externalQueue.push({ files: list, open }); return; }
  await importLocalFiles(list);
  if (!open) return;
  const first = localLib.flatMap((x) => x.vols)
    .find((v) => list.some((f) => v.path === (f.webkitRelativePath || f.name)
      || (v.name === cleanPdfName(f.name) && (v.size || 0) === (f.size || 0))));
  if (first) openReader(first.id);
}
window.__bibliotecaManejaPdfs = true;
window.__abrirPdfsBiblioteca = (files) => handleExternalFiles(files, { open: true });
addEventListener('anime-biblioteca:abrir-pdfs', (e) => {
  e.preventDefault();
  handleExternalFiles(e.detail?.files || [], { open: true });
});
addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  if (inShell && e.source !== window.parent) return;
  const m = e.data;
  if (!m || m.source !== 'anime-biblioteca') return;
  if (m.panel && !['biblioteca', 'todas', 'all'].includes(m.panel)) return;
  if (m.type === 'abrir-pdfs' && Array.isArray(m.files)) {
    handleExternalFiles(m.files, { open: true });
  } else if (m.type === 'personalizacion') {
    // {source:'anime-biblioteca',type:'personalizacion',prefs:{...}}
    // Validado: objeto plano y tamaño acotado; normalizePrefs descarta
    // lo desconocido. Se aplica en vivo sin tocar datos ni progreso.
    const prefs = m.prefs;
    if (prefs && typeof prefs === 'object' && !Array.isArray(prefs)) {
      try {
        if (JSON.stringify(prefs).length <= 100000) applyPrefs(prefs);
      } catch { /* prefs no serializable: se ignora */ }
    }
  } else if (m.type === 'panel-visible') {
    // {type:'panel-visible',visible:boolean} de la carcasa: al ocultar
    // se guarda progreso y se suelta el wake lock; al volver, se
    // readquiere si el lector sigue abierto.
    panelVisible = m.visible !== false;
    if (!panelVisible) { saveNow(); releaseWake(); }
    else acquireWake();
  } else if (m.type === 'panel-oculto') {
    panelVisible = false;
    saveNow();
    releaseWake();
  } else if (m.type === 'tema') {
    if (prefsActive) return; // la apariencia la manda personalización
    const t = m.tema === 'light' || m.tema === 'dark' ? m.tema
      : m.tema === 'auto'
        ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : '';
    if (t && t !== shellTema) { shellTema = t; look(); }
  }
});

addEventListener('anime-biblioteca:personalizacion', (e) => {
  const prefs = e.detail?.prefs;
  if (prefs && typeof prefs === 'object' && !Array.isArray(prefs)) {
    applyPrefs(prefs);
  }
});

// Dos pestañas: BroadcastChannel + storage. Al recibir, re-leer y
// fusionar (nunca pisar db/cfg completos con la copia en memoria).
let externalReloadTimer = 0;
function reloadExternal(key) {
  clearTimeout(externalReloadTimer);
  externalReloadTimer = setTimeout(async () => {
    try {
      if (key === 'cfg') {
        cfg = sanitizeCfg(mergeCfg(cfg, sanitizeCfg(LS('cfg'))));
        F.sort = cfg.sort;
        if (!prefsActive) curPrefs = seedPrefs();
        look();
        applyQuickActions();
        cfgBase = JSON.parse(JSON.stringify(cfg));
        if ($('#cfgd').open && !cfgDirty) fillCfgForm();
        renderSoon();
        return;
      }
      const storedDb = await kvGet('db');
      if (storedDb !== undefined) mergeDb(db, storedDb);
      const storedLib = await kvGet('lib');
      if (storedLib !== undefined) {
        // Si la otra pestaña sincronizó/borró, su lib es la buena: unir
        // resucitaba obras borradas. Solo se une si cambió otra clave.
        driveLib = key === 'lib' ? sanitizeLib(storedLib)
          : mergeLibUnion(driveLib, storedLib);
      }
      const storedLocal = await kvGet('localLib');
      if (storedLocal !== undefined) {
        localLib = (key === 'localLib' ? sanitizeLib(storedLocal)
          : mergeLibUnion(localLib, storedLocal))
          .filter((x) => !db.deleted?.sagas?.[x.id] || db.sagas[x.id]);
      }
      const [ac, dx, pend, ldel] = await Promise.all(
        [kvGet('ac'), kvGet('dx'), kvGet('pendingSync'), kvGet('localDeleted')]);
      if (ldel && typeof ldel === 'object') {
        localDeleted = { ...localDeleted, ...ldel };
        localLib = localLib
          .map((x) => ({ ...x, vols: x.vols.filter((v) => !localDeleted[v.id]) }))
          .filter((x) => x.vols.length && !localDeleted[x.id]);
      }
      if (Array.isArray(ac)) AC = key === 'ac' ? [...ac] : [...new Set([...AC, ...ac])];
      if (Array.isArray(dx)) DX = key === 'dx' ? new Set(dx) : new Set([...DX, ...dx]);
      if (pend !== undefined) pendingSync = pendingSync || !!pend;
      try { off = new Set(await pdfKeys()); offKnown = true; } catch { /* se conserva */ }
      pruneCacheLists();
      refreshLib();
      renderSoon();
      if (cur && $('#sheetDlg').open && lib.find((x) => x.id === cur)) openSheet(cur);
    } catch { /* la próxima escritura vuelve a fusionar */ }
  }, 80);
}
function handlePrefsBroadcast(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.type === 'personalizacion'
    && data.prefs && typeof data.prefs === 'object') {
    applyPrefs(data.prefs);
    return true;
  }
  if (data.key === PREFS_KEY || data.type === 'prefs'
    || data.type === 'preferencias') {
    applyPrefs(data.prefs && typeof data.prefs === 'object'
      ? data.prefs : readStoredPrefs());
    return true;
  }
  return false;
}
if (bc) {
  bc.onmessage = (e) => {
    if (!e.data || e.data.tab === tabId) return;
    if (handlePrefsBroadcast(e.data)) return;
    reloadExternal(e.data.key);
  };
}
// Canales de personalización de la carcasa/otras pestañas: aplicar en
// vivo sin recargar y sin tocar db/progreso.
for (const name of ['anime-biblioteca-prefs', PREFS_KEY, 'anime-biblioteca', 'anime-biblioteca-personalizacion']) {
  try {
    const ch = new BroadcastChannel(name);
    ch.onmessage = (e) => { handlePrefsBroadcast(e.data); };
  } catch { /* sin BroadcastChannel: queda storage */ }
}
addEventListener('storage', (e) => {
  if (e.key === PREFS_KEY || e.key === null) {
    // Personalización cambiada/borrada en otra pestaña o la carcasa.
    applyPrefs(e.key === null ? null : readStoredPrefs());
    if (e.key === PREFS_KEY) return;
  }
  if (e.key === 'cfg' || e.key === 'tema') {
    if (e.key === 'tema') {
      const t = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : '';
      if (t && !prefsActive && !LS('cfg')) { shellTema = t; look(); }
      return;
    }
    reloadExternal('cfg');
  } else if (['db', 'lib', 'localLib', 'ac', 'dx', 'pendingSync'].includes(e.key)) {
    reloadExternal(e.key);
  }
});

// Arrastrar y soltar PDFs sobre la ventana.
let dragDepth = 0;
addEventListener('dragenter', (e) => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  dragDepth++;
  $('#dropHint').hidden = false;
});
addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('#dropHint').hidden = true;
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#dropHint').hidden = true;
  // Drop real del usuario: solo importar. Drop sintético de
  // panel-bridge (abrir-pdfs de la carcasa): importar y abrir lector.
  if (e.dataTransfer.files.length) {
    await handleExternalFiles(e.dataTransfer.files, { open: !e.isTrusted });
  }
});

// ---------- ajustes ----------
const rootRow = (r = { id: '', type: '' }) =>
  `<div class="rr"><input placeholder="Enlace o ID de carpeta" value="${esc(r.id)}" aria-label="Carpeta de Drive"><select aria-label="Categoría de la ruta"><option value="">Sin categoría</option>${TYPES.map((t) =>
    `<option ${r.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="chip" type="button" data-rm aria-label="Quitar ruta">×</button></div>`;
const SEL = {
  s_mode: 'mode', s_fit: 'fit', s_theme: 'theme', s_app: 'app', s_ac: 'ac',
  s_cw: 'cw', s_sort: 'sort', s_img: 'img',
};
const CK = {
  s_rtl: 'rtlManga', s_cov: 'cover', s_tap: 'tap', s_wake: 'wake',
  s_auto: 'auto', s_casc: 'casc', s_cont: 'cont', s_stream: 'stream',
  s_autonext: 'autoNext', s_coverauto: 'coverAuto',
};
function updateConnInfo(known) {
  const el = $('#connInfo');
  if (!el) return;
  if (!cfg.roots.length) {
    el.textContent = 'Sin rutas de Drive: la app funciona solo con PDFs del dispositivo. Añade una carpeta abajo para sincronizar.';
  } else if (known === false) {
    el.textContent = 'Sin sesión de Google en este dispositivo. Pulsa «Sincronizar ahora» para iniciar sesión.';
  } else if (token) {
    el.textContent = 'Conectado a Google Drive'
      + (lastSync ? ` · última sincronización ${new Date(lastSync).toLocaleString('es-ES')}` : '')
      + (pendingSync ? ' · hay cambios pendientes de subir' : '') + '.';
  } else {
    el.textContent = 'Drive configurado'
      + (lastSync ? ` · última sincronización ${new Date(lastSync).toLocaleString('es-ES')}` : '')
      + (pendingSync ? ' · hay cambios pendientes de subir' : '') + '.';
  }
}
async function updateStorageInfo() {
  const el = $('#stinfo');
  try {
    const [estimate, persisted, stats] = await Promise.all([
      navigator.storage?.estimate?.() || {},
      navigator.storage?.persisted?.() || false,
      pdfStats().catch(() => ({ count: off.size, total: 0 })),
    ]);
    el.textContent =
      `${stats.count} PDF${stats.count === 1 ? '' : 's'} en el dispositivo (${fmtBytes(stats.total)}): `
      + `${DX.size} fijado${DX.size === 1 ? '' : 's'} sin conexión, `
      + `${AC.filter((x) => !DX.has(x)).length} en caché automática. `
      + (estimate.quota
        ? `Uso del sitio: ${fmtBytes(estimate.usage || 0)} de ${fmtBytes(estimate.quota)} · almacenamiento ${persisted ? 'persistente' : 'no persistente'}. `
        : '')
      + (() => {
        const orph = findOrphans(localLib, off, db);
        const bits = [];
        if (orph.missingBlobs.length) bits.push(`${orph.missingBlobs.length} volumen(es) local(es) sin PDF en el dispositivo (reimpórtalos para restaurarlos)`);
        if (orph.strayBlobs.length) bits.push(`${orph.strayBlobs.length} PDF(s) guardado(s) sin obra asociada`);
        return bits.length ? 'Huérfanos: ' + bits.join(' · ') + '.' : '';
      })();
  } catch {
    el.textContent = 'No se pudo calcular el almacenamiento.';
  }
}
function fillCfgForm() {
  $('#roots').innerHTML = (cfg.roots.length ? cfg.roots : [{ id: '', type: '' }]).map(rootRow).join('');
  for (const k in SEL) { const el = $('#' + k); if (el) el.value = cfg[SEL[k]]; }
  for (const k in CK) { const el = $('#' + k); if (el) el.checked = !!cfg[CK[k]]; }
  const note = $('#prefsNote');
  if (note) note.hidden = !prefsActive;
  if (prefsActive) {
    $('#s_app').value = resolvedTema();
    $('#s_ac').value = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || curPrefs.acento;
    $('#s_cw').value = String([92, 110, 140].reduce((best, v) =>
      Math.abs(v - curPrefs.tamanoPortadas) < Math.abs(best - curPrefs.tamanoPortadas)
        ? v : best, 110));
  }
  $('#verInfo').textContent = 'Biblioteca Drive v' + VERSION;
  updateConnInfo();
  updateStorageInfo();
}
function openCfg() {
  cfgDirty = false;
  fillCfgForm();
  $('#cfgd').showModal();
}
$('#cfgd').addEventListener('input', () => { cfgDirty = true; });
$('#st').addEventListener('click', openCfg);
$('#roots').addEventListener('click', (e) => {
  const b = e.target.closest('[data-rm]');
  if (b) b.parentNode.remove();
});
$('#addRoot').addEventListener('click', () =>
  $('#roots').insertAdjacentHTML('beforeend', rootRow()));
$('#cx').addEventListener('click', () => $('#cfgd').close());
$('#syncNow').addEventListener('click', async () => {
  $('#cfgd').close();
  await sync(true);
});
$('#save').addEventListener('click', () => {
  const oldRoots = JSON.stringify(cfg.roots);
  const rawRoots = [...document.querySelectorAll('#roots .rr')]
    .map((d) => ({ id: d.children[0].value.trim(), type: d.children[1].value }))
    .filter((r) => r.id);
  const normRoots = normalizeRoots(rawRoots, TYPES);
  cfg.roots = normRoots.roots;
  if (normRoots.invalid.length) {
    status(`Ruta de Drive no válida y descartada: ${normRoots.invalid[0]}`, 8000, true);
  } else if (normRoots.duplicates.length) {
    status('Ruta de Drive duplicada: se dejó una sola vez', 6000, true);
  }
  if (!cfg.roots.length && driveLib.length) {
    // Quitar todas las rutas: la biblioteca de Drive se vacía aquí,
    // el progreso y los PDFs locales se conservan.
    driveLib = [];
    saveKV('lib', driveLib, true);
    refreshLib();
  }
  for (const k in SEL) {
    // Con personalización compartida, tema/acento/portadas los manda
    // ella: no se vuelcan a cfg (y el fondo del lector, s_theme, sí).
    if (prefsActive && ['s_app', 's_ac', 's_cw'].includes(k)) continue;
    const v = $('#' + k).value;
    cfg[SEL[k]] = ['theme', 'cw'].includes(SEL[k]) ? Number(v) : v;
  }
  for (const k in CK) cfg[CK[k]] = $('#' + k).checked;
  F.sort = cfg.sort;
  saveCfg();
  look();
  $('#cfgd').close();
  if (cfg.roots.length && (JSON.stringify(cfg.roots) !== oldRoots || !driveLib.length)) sync(true);
  else render();
  if (R?.pdf) draw();
});

// Copia de seguridad y caché.
function makeBackup() {
  return {
    app: 'Biblioteca Drive',
    version: VERSION,
    exportedAt: new Date().toISOString(),
    db: JSON.parse(dbForSync(db)),
    cfg,
    // Manifiesto local para re-enlazar progreso al reimportar PDFs
    // en otro dispositivo (rutas, tamaños y hash; no los PDFs).
    localManifest: localManifest(localLib),
  };
}
function downloadBackup(suffix = '') {
  const blob = new Blob([JSON.stringify(makeBackup(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'biblioteca-drive-copia' + suffix + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('#exportBtn').addEventListener('click', () => {
  downloadBackup();
  status('Copia exportada');
});
$('#importBtn').addEventListener('click', () => $('#backupIn').click());
function askImportMode(counts, hasCfg) {
  return new Promise((resolve) => {
    const dlg = $('#importDlg');
    if (!dlg) { resolve(confirm('¿Fusionar la copia con tus datos? Cancelar = no importar.') ? 'merge' : null); return; }
    $('#importSummary').textContent =
      `La copia trae ${counts.vols} volúmenes con progreso, ${counts.sagas} obras y ${counts.local} PDFs locales en el manifiesto. `
      + 'Fusionar conserva lo tuyo y lo de la copia (gana lo más reciente por campo). '
      + 'Reemplazar deja solo la copia (las portadas manuales de este dispositivo se conservan). '
      + 'En ambos casos se descarga antes una copia automática de tus datos actuales.';
    $('#importCfgRow').hidden = !hasCfg;
    $('#importCfg').checked = false;
    const done = (mode) => {
      dlg.close();
      resolve(mode ? { mode, applyCfg: hasCfg && $('#importCfg').checked } : null);
    };
    $('#importMerge').onclick = () => done('merge');
    $('#importReplace').onclick = () => {
      if (confirm('¿Reemplazar tus datos por los de la copia? Se descargará antes una copia automática de lo actual.')) done('replace');
    };
    $('#importCancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    dlg.showModal();
  });
}
$('#backupIn').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    if (f.size > 50 * 1024 * 1024) throw new Error('la copia es demasiado grande');
    const data = JSON.parse(await f.text());
    // Validar sin tocar nada: si es inválida, no se aplica ni un campo.
    const valid = validateBackup(data);
    if (!valid.ok) throw new Error(valid.error);
    const choice = await askImportMode(valid.counts, !!valid.cfg);
    if (!choice) { status('Importación cancelada'); return; }
    // Copia previa automática: descargada y guardada en el dispositivo.
    downloadBackup('-antes-de-importar');
    await kvSet('backupPrev', makeBackup()).catch(() => {});
    if (choice.mode === 'replace') {
      const covers = {};
      for (const [id, m] of Object.entries(db.sagas)) if (m.cover) covers[id] = m.cover;
      db = valid.db;
      for (const [id, cover] of Object.entries(covers)) {
        if (db.sagas[id] && !db.sagas[id].cover) db.sagas[id].cover = cover;
      }
    } else {
      mergeDb(db, valid.db);
    }
    if (valid.localManifest.length) {
      const own = await kvGet('localManifest').catch(() => null);
      const byKey = new Map((Array.isArray(own) ? own : [])
        .map((m) => [m.path + '|' + m.size, m]));
      for (const m of valid.localManifest) byKey.set(m.path + '|' + m.size, m);
      await kvSet('localManifest', [...byKey.values()]).catch(() => {});
    }
    persist(choice.mode === 'replace');
    if (choice.applyCfg && valid.cfg) {
      cfg = sanitizeCfg(valid.cfg);
      saveCfg();
      look();
    }
    // Si Ajustes está abierto, refrescar el formulario para que
    // «Guardar» no sobrescriba lo recién importado con valores viejos.
    if ($('#cfgd').open) { cfgDirty = false; fillCfgForm(); }
    const relink = relinkManifest(valid.localManifest, localLib);
    render();
    status(choice.mode === 'replace'
      ? 'Copia importada reemplazando tus datos'
      : 'Copia importada y fusionada con tus datos'
      + (relink.missing.length
        ? ` · ${relink.missing.length} PDF(s) local(es) de la copia no están en este dispositivo: reimpórtalos y se re-enlazará su progreso`
        : ''), 8000, !!relink.missing.length);
  } catch (er) {
    status('No se pudo importar: ' + er.message, 8000, true);
  }
});
$('#clearCacheBtn').addEventListener('click', async () => {
  pruneCacheLists();
  const auto = AC.filter((x) => !DX.has(x));
  for (const id of auto) {
    await pdfDel(id).catch(() => {});
    off.delete(id);
  }
  AC = AC.filter((x) => DX.has(x));
  saveKV('ac', AC, true);
  updateStorageInfo();
  status(auto.length ? `Caché automática borrada (${auto.length})` : 'La caché automática ya estaba vacía');
});

// Instalación PWA.
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('#inst').style.display = '';
});
addEventListener('anime-biblioteca:install-disponible', () => {
  $('#inst').style.display = '';
});
addEventListener('anime-biblioteca:app-instalada', () => {
  $('#inst').style.display = 'none';
});
$('#inst').addEventListener('click', async () => {
  if (!installPrompt && inShell) {
    // El prompt lo captura la carcasa: se le pide a ella.
    if (typeof window.__pedirInstalacion === 'function') window.__pedirInstalacion();
    else postShell('install-pedir');
    return;
  }
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('#inst').style.display = 'none';
});
addEventListener('appinstalled', () => { $('#inst').style.display = 'none'; });

// Abrir PDFs con la app instalada (file_handlers del manifest).
if ('launchQueue' in window) {
  launchQueue.setConsumer(async (params) => {
    if (!params.files?.length) return;
    const files = [];
    for (const handle of params.files) {
      try { files.push(await handle.getFile()); } catch { /* sin permiso */ }
    }
    if (files.length) await handleExternalFiles(files, { open: true });
  });
}

// ---------- arranque ----------
if (history.state?.r) history.replaceState(null, '');
// Personalización compartida desde el primer pintado (sin tocar datos).
applyPrefs(readStoredPrefs());
await loadState();
look();
render();
ready = true;
document.body.dataset.ready = '1';
// Ack real a la carcasa: estado cargado y drop/mensajes atendidos.
postShell('biblioteca-lista', { version: VERSION });
for (const item of externalQueue.splice(0)) {
  await handleExternalFiles(item.files, { open: item.open, force: true });
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

const params = new URLSearchParams(location.search);
if (params.has('continue')) {
  history.replaceState(history.state, '', location.pathname);
  const s = [...lib].sort((a, b) => lastT(b) - lastT(a))[0];
  const r = s && lastT(s) && resumeVol(s);
  if (r) openReader(r.id);
}
if (cfg.roots.length) sync(false).catch(() => {});
else if (pendingSync && pfid) flushPush();

// El service worker lo registra la carcasa (index.html): una sola PWA.
