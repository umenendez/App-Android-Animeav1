// Utilidades puras de Biblioteca Drive.
// Sin DOM ni red: se pueden probar con `node --test tests/biblioteca-datos.test.mjs`.
// Compatibilidad: los formatos antiguos (db, cfg, localLib, copias JSON)
// se aceptan tal cual; los campos nuevos son opcionales y aditivos.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));

// Búsqueda tolerante: sin acentos, sin mayúsculas y con espacios normalizados.
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const nat = (a, b) =>
  String(a?.name ?? a).localeCompare(String(b?.name ?? b), undefined, {
    numeric: true,
    sensitivity: 'base',
  });

export const cleanPdfName = (n) => String(n ?? '').replace(/\.pdf$/i, '').trim();

// Nombre útil para buscar portada: fuera corchetes, guiones bajos y
// coletillas tipo «vol. 3», «tomo 12», «capítulo 40»…
export function cleanCoverName(name) {
  return String(name ?? '')
    .replace(/[\[(].*?[\])]/g, ' ')
    .replace(/[_.]+/g, ' ')
    .replace(/\b(vol(umen)?|tomo|cap(itulo|ítulo)?|ch(apter)?|ep(isodio)?)\s*\.?\s*\d+.*$/i, ' ')
    .replace(/\s+-\s+\d+\s*$/, ' ')
    .replace(/[\s\-–—:]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Hash estable y corto para IDs locales opacos. No es criptográfico:
// solo evita meter rutas con comillas en el DOM y colisiones de nombre.
export function hashId(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const clone = (v) => {
  if (v === null || typeof v !== 'object') return v;
  try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
};
export const deepEqual = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => deepEqual(a[k], b[k]));
};

// ---- Importación local ----
// Planifica una importación local sin tocar disco.
// files: [{ rel, size, lastModified, hash? }] con rel = ruta relativa con '/'.
//
// Reglas:
// - `Biblioteca/SerieA/Vol 1.pdf` y `Biblioteca/SerieB/Vol 1.pdf`
//   son sagas distintas (antes colisionaban en un mismo ID).
// - `SerieA/Vol 1.pdf` es la saga SerieA.
// - Un PDF suelto es su propia obra de un volumen.
// - Los volúmenes salen en orden natural.
// - Colisión de misma ruta con distinto tamaño/fecha/hash (dos archivos
//   distintos que llegan con el mismo nombre, p. ej. al arrastrar de dos
//   carpetas): NO se sobrescribe ni se descarta. La primera conserva
//   ruta e ID históricos; las siguientes se desambiguan con sufijo
//   « (2)», « (3)»… en nombre y ruta, y se marcan con `collision:true`
//   para poder avisar. Reimportar el mismo lote reproduce los mismos
//   IDs/rutas (determinista por orden de llegada + tamaño/fecha/hash).
// - Duplicado exacto (misma ruta, tamaño, fecha y hash si lo hay) en el
//   mismo lote: se cuenta en `duplicates` de la saga y no se duplica.
export function planLocalImport(files) {
  const sagas = new Map();
  const seenRel = new Map(); // rel -> [{sig, vol}]
  for (const f of files || []) {
    const rel = String(f.rel || f.name || '').replace(/\\/g, '/');
    const parts = rel.split('/').filter(Boolean);
    if (!parts.length) continue;
    const fileName = parts[parts.length - 1];
    const volName = cleanPdfName(fileName);
    const sagaParts = parts.slice(0, -1);
    const sagaPath = sagaParts.join('/');
    const sagaName = sagaParts.length ? sagaParts[sagaParts.length - 1] : volName;
    const sagaId = 'local:saga:' + hashId(sagaPath || ('file:' + rel));
    const sig = [f.size || 0, f.lastModified || 0, f.hash || ''].join('|');
    const prior = seenRel.get(rel) || [];
    if (prior.some((p) => p.sig === sig)) {
      const saga = sagas.get(sagaId);
      if (saga) saga.duplicates = (saga.duplicates || 0) + 1;
      continue;
    }
    const n = prior.length; // 0 = primera vez que se ve esta ruta
    let path = rel;
    let name = volName;
    if (n > 0) {
      const suffix = ` (${n + 1})`;
      name = volName + suffix;
      path = (sagaPath ? sagaPath + '/' : '') + name + '.pdf';
      // Si el sufijo también choca con una ruta real del lote, seguir subiendo.
      let extra = n + 1;
      while (seenRel.has(path)) {
        extra++;
        name = `${volName} (${extra})`;
        path = (sagaPath ? sagaPath + '/' : '') + name + '.pdf';
      }
    }
    const volId = 'local:vol:' + hashId(rel + '|' + (f.size || 0) + '|' + (f.lastModified || 0)
      + (f.hash ? '|' + f.hash : '') + (n > 0 ? '|dup' + (n + 1) : ''));
    let saga = sagas.get(sagaId);
    if (!saga) {
      saga = { id: sagaId, name: sagaName, path: sagaPath, rt: '', vols: [] };
      sagas.set(sagaId, saga);
    }
    const vol = {
      id: volId,
      name,
      thumb: '',
      path,
      // Clave para emparejar con el File de origen aunque la ruta se
      // haya desambiguado: ruta original + firma.
      key: rel + '\u0000' + sig,
      size: f.size || 0,
      ...(f.hash ? { hash: String(f.hash) } : {}),
      ...(n > 0 ? { collision: true, origPath: rel } : {}),
    };
    if (!saga.vols.some((v) => v.id === volId)) saga.vols.push(vol);
    prior.push({ sig, vol });
    seenRel.set(rel, prior);
    if (path !== rel && !seenRel.has(path)) seenRel.set(path, [{ sig, vol }]);
  }
  const out = [...sagas.values()];
  for (const s of out) s.vols.sort(nat);
  out.sort(nat);
  return out;
}

// Manifiesto incremental: qué hay de nuevo/cambiado/igual respecto a lo
// ya importado, y qué volúmenes locales no venían en este lote
// (huérfanos de la importación: se informan, nunca se borran solos).
export function diffLocalImport(existingLib, plan) {
  const existing = new Map();
  for (const s of existingLib || []) {
    for (const v of s.vols || []) {
      if (v.path) existing.set(v.path, { saga: s, vol: v });
    }
  }
  const res = { added: [], changed: [], unchanged: [], collisions: [], orphans: [] };
  const plannedPaths = new Set();
  for (const saga of plan || []) {
    for (const v of saga.vols || []) {
      plannedPaths.add(v.path);
      if (v.collision) res.collisions.push(v);
      const known = existing.get(v.path);
      if (!known) res.added.push(v);
      else if ((known.vol.size || 0) !== (v.size || 0)
        || (v.hash && known.vol.hash && v.hash !== known.vol.hash)) res.changed.push(v);
      else res.unchanged.push(v);
    }
  }
  for (const [path, { saga, vol }] of existing) {
    if (!plannedPaths.has(path)) res.orphans.push({ sagaId: saga.id, volId: vol.id, path });
  }
  return res;
}

// Huérfanos de almacenamiento: volúmenes sin blob, blobs sin volumen y
// progreso sin volumen. Solo informe: borrar es decisión del usuario.
export function findOrphans(localLib, blobKeys, db) {
  const volIds = new Set();
  const missingBlobs = [];
  for (const s of localLib || []) {
    for (const v of s.vols || []) {
      volIds.add(v.id);
      if (blobKeys && !blobKeys.has(v.id)) missingBlobs.push(v.id);
    }
  }
  const strayBlobs = blobKeys ? [...blobKeys].filter((id) => isLocalId(id) && !volIds.has(id)) : [];
  const strayProgress = db?.vols
    ? Object.keys(db.vols).filter((id) => isLocalId(id) && !volIds.has(id))
    : [];
  return { missingBlobs, strayBlobs, strayProgress };
}
const isLocalId = (id) => String(id).startsWith('local:');

// Páginas que se ven a la vez en modo página.
export function spread(p, n, double, coverAlone) {
  if (!double) return [p];
  if (coverAlone && p === 1) return [1];
  const a = coverAlone ? (p % 2 ? p - 1 : p) : (p % 2 ? p : p - 1);
  return a + 1 <= n ? [a, a + 1] : [a];
}

export function fmtBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return b + ' B';
  const units = ['KB', 'MB', 'GB'];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v >= 100 ? Math.round(v) : v.toFixed(1).replace('.', ',')) + ' ' + units[i];
}

// ---- Cuota / tamaños ----
export const BIG_PDF_BYTES = 150 * 1024 * 1024;
// ¿Cabe `needed` bytes más? Sin datos de cuota no se bloquea (ok:true,
// unknown:true): el aviso es previo, no una barrera inventada.
export function quotaCheck(usage, quota, needed) {
  const q = Number(quota) || 0;
  const u = Number(usage) || 0;
  const need = Math.max(0, Number(needed) || 0);
  if (!q) return { ok: true, unknown: true, free: Infinity, needed: need };
  const free = Math.max(0, q - u);
  return { ok: need <= free, unknown: false, free, needed: need, ratio: q ? (u + need) / q : 0 };
}

// ---- Raíces de Drive ----
export function parseDriveRootId(raw) {
  const r = String(raw ?? '').trim();
  if (!r) return '';
  const m = r.match(/folders\/([\w-]+)/) || r.match(/[?&]id=([\w-]+)/);
  const id = m ? m[1] : r;
  return /^[\w-]{10,}$/.test(id) ? id : '';
}
// Valida, quita duplicados (gana la primera categoría) e informa.
export function normalizeRoots(list, types = []) {
  const roots = [];
  const seen = new Set();
  const invalid = [];
  const duplicates = [];
  for (const r of Array.isArray(list) ? list : []) {
    const id = parseDriveRootId(r?.id ?? r);
    if (!id) { if (String(r?.id ?? r ?? '').trim()) invalid.push(String(r?.id ?? r)); continue; }
    if (seen.has(id)) { duplicates.push(id); continue; }
    seen.add(id);
    roots.push({ id, type: types.includes(r?.type) ? r.type : '' });
  }
  return { roots, invalid, duplicates };
}

// ---- Sincronización: esperas ----
// Debounce con techo: agrupar cambios sin esperar más de maxWait desde
// el primer cambio pendiente (antes, leer sin parar podía posponer la
// subida indefinidamente).
export function nextPushDelay(firstPendingAt, now, debounce = 6000, maxWait = 30000) {
  if (!firstPendingAt) return debounce;
  const waited = Math.max(0, now - firstPendingAt);
  return Math.max(0, Math.min(debounce, maxWait - waited));
}
// Backoff exponencial con techo y jitter determinista opcional.
export function backoffDelay(attempt, base = 5000, cap = 5 * 60 * 1000, jitter = 0) {
  const a = Math.max(0, Math.floor(Number(attempt)) || 0);
  return Math.min(cap, base * 2 ** a) + Math.max(0, Number(jitter) || 0);
}

// ---- Base de datos de progreso/metadatos ----

export function emptyDb() {
  return { sagas: {}, vols: {}, deleted: { sagas: {}, vols: {} } };
}

const MAX_ENTRIES = 30000;
const MAX_ID = 300;
const MAX_STR = 10000;
const MAX_BM = 2000;
const clampTime = (t) => {
  const n = Number(t) || 0;
  // Fechas imposibles (reloj mal puesto en otro dispositivo) no deben
  // ganar para siempre: se acotan a un futuro razonable.
  return Math.min(Math.max(0, n), Date.now() + 7 * 86400000);
};

function sanitizeEntry(v, kind) {
  const clean = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (k === '_ft') {
      if (isObj(val)) {
        clean._ft = {};
        for (const [fk, ft] of Object.entries(val).slice(0, 64)) {
          const t = clampTime(ft);
          if (t) clean._ft[fk] = t;
        }
      }
      continue;
    }
    if (k === 'cover') {
      if (typeof val === 'string' && val.length <= 2_000_000) clean.cover = val;
      continue;
    }
    if (k === 'malCover') {
      if (typeof val === 'string' && val.length <= 2000) clean.malCover = val;
      continue;
    }
    if (typeof val === 'string') { if (val.length <= MAX_STR) clean[k] = val; continue; }
    if (typeof val === 'number') { if (Number.isFinite(val)) clean[k] = val; continue; }
    if (typeof val === 'boolean' || val === null) { clean[k] = val; continue; }
    if (Array.isArray(val)) {
      if (k === 'bm') {
        clean.bm = [...new Set(val.map((x) => Math.floor(Number(x)))
          .filter((x) => x >= 1 && x <= 100000))].sort((a, b) => a - b).slice(0, MAX_BM);
      } else if (val.length <= 500) {
        clean[k] = clone(val);
      }
      continue;
    }
    if (isObj(val)) {
      // Objetos pequeños conocidos (bmDel: página -> fecha). El resto se
      // conserva acotado para no perder campos futuros, sin dejar que
      // una db corrupta infle el almacenamiento.
      const entries = Object.entries(val).slice(0, 2000);
      const out = {};
      for (const [ok, ov] of entries) {
        if (typeof ov === 'number' && Number.isFinite(ov)) out[ok] = k === 'bmDel' ? clampTime(ov) : ov;
        else if (typeof ov === 'string' && ov.length <= 500) out[ok] = ov;
        else if (typeof ov === 'boolean') out[ok] = ov;
      }
      clean[k] = out;
    }
  }
  if ('t' in clean) clean.t = clampTime(clean.t);
  if (kind === 'vols') {
    // Sin inventar campos: un campo ausente debe perder contra el
    // mismo campo del otro dispositivo en la fusión.
    if ('p' in clean) clean.p = Math.min(100000, Math.max(1, Math.floor(Number(clean.p)) || 1));
    if ('n' in clean) clean.n = Math.min(100000, Math.max(0, Math.floor(Number(clean.n)) || 0));
    if ('done' in clean) clean.done = !!clean.done;
    if ('o' in clean) clean.o = Math.min(1, Math.max(0, Number(clean.o) || 0));
    if (clean.done && clean.n > 0) clean.p = Math.max(clean.p || 1, clean.n);
    if (clean.n > 0 && clean.p > clean.n) clean.p = clean.n;
  }
  return clean;
}

// Acepta datos de localStorage, de Drive o de una copia importada y
// devuelve siempre la forma esperada. Lo corrupto se descarta, no rompe.
export function sanitizeDb(raw) {
  const db = emptyDb();
  if (!isObj(raw)) return db;
  for (const kind of ['sagas', 'vols']) {
    if (!isObj(raw[kind])) continue;
    let count = 0;
    for (const [id, v] of Object.entries(raw[kind])) {
      if (count >= MAX_ENTRIES) break;
      if (!isObj(v) || !id || id.length > MAX_ID) continue;
      db[kind][id] = sanitizeEntry(v, kind);
      count++;
    }
  }
  if (isObj(raw.deleted)) {
    for (const kind of ['sagas', 'vols']) {
      if (!isObj(raw.deleted[kind])) continue;
      let count = 0;
      for (const [id, t] of Object.entries(raw.deleted[kind])) {
        if (count >= MAX_ENTRIES) break;
        if (!id || id.length > MAX_ID) continue;
        const when = clampTime(t);
        if (when) { db.deleted[kind][id] = when; count++; }
      }
    }
  }
  return db;
}

// Biblioteca (driveLib/localLib) saneada y acotada, sin perder campos
// conocidos ni el orden. IDs duplicados: gana la primera aparición.
export function sanitizeLib(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seenSagas = new Set();
  for (const s of raw.slice(0, 5000)) {
    if (!isObj(s) || typeof s.id !== 'string' || !s.id || s.id.length > MAX_ID) continue;
    if (seenSagas.has(s.id)) continue;
    seenSagas.add(s.id);
    const seenVols = new Set();
    const vols = [];
    for (const v of (Array.isArray(s.vols) ? s.vols : []).slice(0, 5000)) {
      if (!isObj(v) || typeof v.id !== 'string' || !v.id || v.id.length > MAX_ID) continue;
      if (seenVols.has(v.id)) continue;
      seenVols.add(v.id);
      vols.push({
        id: v.id,
        name: String(v.name ?? '').slice(0, 500),
        thumb: typeof v.thumb === 'string' && v.thumb.length <= 2000 ? v.thumb : '',
        ...(typeof v.path === 'string' && v.path ? { path: v.path.slice(0, 1000) } : {}),
        ...(typeof v.hash === 'string' && v.hash ? { hash: v.hash.slice(0, 200) } : {}),
        size: Math.max(0, Number(v.size) || 0),
        ...(v.modifiedTime ? { modifiedTime: String(v.modifiedTime).slice(0, 64) } : {}),
        ...(v.md5 ? { md5: String(v.md5).slice(0, 64) } : {}),
      });
    }
    out.push({
      id: s.id,
      name: String(s.name ?? '').slice(0, 500),
      rt: typeof s.rt === 'string' ? s.rt.slice(0, 64) : '',
      ...(typeof s.path === 'string' ? { path: s.path.slice(0, 1000) } : {}),
      ...(typeof s.rootId === 'string' && s.rootId ? { rootId: s.rootId.slice(0, MAX_ID) } : {}),
      vols,
    });
  }
  return out;
}

const fieldTime = (entry, field) => {
  if (!isObj(entry) || !(field in entry)) return 0;
  return (isObj(entry._ft) && Number(entry._ft[field])) || Number(entry.t) || 0;
};

// Sella solo los campos que cambian de verdad. Si el parche no cambia
// nada devuelve null: abrir/cerrar un volumen sin avanzar no debe
// re-sellar el progreso ni ganar contra otro dispositivo que sí leyó.
export function stampPatch(entry, patch, now = Date.now()) {
  const base = isObj(entry) ? entry : {};
  const changed = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!deepEqual(base[k], v)) changed[k] = v;
  }
  if (!Object.keys(changed).length) return null;
  const out = { ...base, ...changed, t: now, _ft: { ...(isObj(base._ft) ? base._ft : {}) } };
  for (const k of Object.keys(changed)) out._ft[k] = now;
  return out;
}

// Parche de progreso mínimo y coherente: solo campos que cambian.
// `o` (offset en scroll) con tolerancia para no sellar por ruido.
export function progressPatch(current, next) {
  const cur = isObj(current) ? current : {};
  const patch = {};
  const n = Math.max(0, Math.floor(Number(next?.n)) || 0);
  let p = Math.max(1, Math.floor(Number(next?.p)) || 1);
  if (n > 0) p = Math.min(p, n);
  const done = next?.done !== undefined ? !!next.done : undefined;
  if (done && n > 0) p = Math.max(p, n);
  if (cur.p !== p) patch.p = p;
  if (n && cur.n !== n) patch.n = n;
  if (done !== undefined && !!cur.done !== done) patch.done = done;
  if (next?.o !== undefined && next.o !== null) {
    const o = Math.min(1, Math.max(0, Number(next.o) || 0));
    if (cur.o === undefined || Math.abs(cur.o - o) > 0.002 || patch.p !== undefined) {
      patch.o = Math.round(o * 1000) / 1000;
    }
  }
  return patch;
}

// Plan de «marcar leído» (con cascada opcional): parches mínimos por
// volumen y foto previa para poder deshacer. No muta nada.
export function markDonePlan(vols, vid, on, casc, stateOf) {
  const list = Array.isArray(vols) ? vols : [];
  const i = list.findIndex((v) => v.id === vid);
  if (i < 0) return { patches: [], undo: [] };
  const range = casc ? (on ? list.slice(0, i + 1) : list.slice(i)) : [list[i]];
  const patches = [];
  const undo = [];
  for (const v of range) {
    const x = stateOf(v.id) || {};
    // Desmarcar no inventa progreso en volúmenes sin empezar.
    if (!on && !x.done && (x.p || 1) <= 1) continue;
    const patch = progressPatch(x, {
      done: on,
      n: x.n || 0,
      p: on ? Math.max(x.p || 1, x.n || x.p || 1) : 1,
    });
    if (Object.keys(patch).length) {
      patches.push({ id: v.id, patch });
      undo.push({ id: v.id, prev: { p: x.p, n: x.n, done: x.done, o: x.o } });
    }
  }
  return { patches, undo };
}

// Volumen a reanudar, con guardas: lista vacía, lv desconocido o
// progreso corrupto no rompen ni devuelven undefined si hay volúmenes.
export function pickResumeVol(vols, lv, stateOf) {
  const list = (Array.isArray(vols) ? vols : []).filter((v) => v && v.id);
  if (!list.length) return null;
  const st = (v) => stateOf(v.id) || {};
  const i = list.findIndex((v) => v.id === lv);
  if (i >= 0) {
    if (!st(list[i]).done) return list[i];
    return list[i + 1] || list[i];
  }
  return list.find((v) => (st(v).p || 0) > 1 && !st(v).done)
    || list.find((v) => !st(v).done)
    || list[0];
}

// Marcadores: unión por página con tombstones por página (bmDel).
// Quitar una marca en un dispositivo no resucita por la unión, y
// volver a marcarla después (fecha mayor) la recupera.
export function mergeBookmarks(local, remote) {
  const pages = new Map(); // página -> fecha de alta conocida
  const dels = {};
  for (const e of [local, remote]) {
    if (!isObj(e)) continue;
    const bmT = fieldTime(e, 'bm');
    for (const p of Array.isArray(e.bm) ? e.bm : []) {
      const page = Math.floor(Number(p));
      if (page >= 1) pages.set(page, Math.max(pages.get(page) || 0, bmT));
    }
    if (isObj(e.bmDel)) {
      for (const [p, t] of Object.entries(e.bmDel)) {
        const page = Math.floor(Number(p));
        if (page >= 1) dels[page] = Math.max(dels[page] || 0, clampTime(t));
      }
    }
  }
  const bm = [...pages.entries()]
    .filter(([page, at]) => !(dels[page] > at))
    .map(([page]) => page)
    .sort((a, b) => a - b)
    .slice(0, MAX_BM);
  // Podar tombstones ya superados por un alta posterior.
  for (const [page, at] of pages) if (dels[page] && at >= dels[page]) delete dels[page];
  return { bm, bmDel: dels };
}

// Fusión por campos, no por objeto entero: si en el móvil marcas favorito
// y en la tablet cambias el tipo, se quedan las dos cosas. Cada campo
// lleva su marca en `_ft`; los datos antiguos usan la marca general `t`.
export function mergeEntry(local, remote) {
  if (!isObj(local)) return isObj(remote) ? clone(sanitizeEntry(remote, 'vols')) : local;
  if (!isObj(remote)) return local;
  const out = { ...local };
  const ft = { ...(isObj(local._ft) ? local._ft : {}) };
  for (const key of Object.keys(remote)) {
    if (key === '_ft' || key === 't' || key === 'bm' || key === 'bmDel') continue;
    // La portada manual en base64 no viaja a Drive: si el remoto no la
    // trae (undefined) se conserva la local. Si trae '' es que se borró.
    if (key === 'cover' && remote.cover === undefined) continue;
    if (fieldTime(remote, key) >= fieldTime(local, key)) {
      out[key] = clone(remote[key]);
      const t = fieldTime(remote, key);
      if (t) ft[key] = t;
    }
  }
  // Portada local conservada cuando el remoto ni la menciona.
  if (remote.cover === undefined && local.cover !== undefined && out.cover === undefined) {
    out.cover = local.cover;
  }
  if ('bm' in local || 'bm' in remote || 'bmDel' in local || 'bmDel' in remote) {
    const { bm, bmDel } = mergeBookmarks(local, remote);
    out.bm = bm;
    if (Object.keys(bmDel).length) out.bmDel = bmDel;
    else delete out.bmDel;
    ft.bm = Math.max(fieldTime(local, 'bm'), fieldTime(remote, 'bm')) || ft.bm;
    if (!ft.bm) delete ft.bm;
  }
  out._ft = ft;
  out.t = Math.max(Number(local.t) || 0, Number(remote.t) || 0);
  // Progreso coherente tras fusionar campos de dispositivos distintos.
  if (out.done && out.n > 0) out.p = Math.max(out.p || 1, out.n);
  if (out.n > 0 && out.p > out.n) out.p = out.n;
  return out;
}

// Fusiona `remote` dentro de `local` (mutando local) y lo devuelve.
// Los borrados viajan como tombstones con fecha para que no resuciten.
export function mergeDb(local, remoteRaw) {
  const remote = sanitizeDb(remoteRaw);
  if (!isObj(local.sagas)) local.sagas = {};
  if (!isObj(local.vols)) local.vols = {};
  if (!isObj(local.deleted)) local.deleted = { sagas: {}, vols: {} };
  for (const kind of ['sagas', 'vols']) {
    if (!isObj(local.deleted[kind])) local.deleted[kind] = {};
    for (const [id, t] of Object.entries(remote.deleted[kind])) {
      const when = Number(t) || 0;
      if (when > (Number(local.deleted[kind][id]) || 0)) local.deleted[kind][id] = when;
    }
    for (const [id, entry] of Object.entries(remote[kind])) {
      local[kind][id] = mergeEntry(local[kind][id], entry);
    }
    // Aplicar tombstones: borra si el borrado es más nuevo que la entrada;
    // si la entrada es más nueva, el tombstone sobra.
    for (const [id, t] of Object.entries(local.deleted[kind])) {
      const entry = local[kind][id];
      if (!entry) continue;
      if ((Number(t) || 0) >= (Number(entry.t) || 0)) delete local[kind][id];
      else delete local.deleted[kind][id];
    }
  }
  return local;
}

// Purga segura de tombstones: solo muy antiguos (un dispositivo que
// vuelva antes de ese plazo sigue viendo el borrado) y con techo de
// cantidad conservando los más recientes. Devuelve cuántos quitó.
export function pruneTombstones(db, now = Date.now(), maxAge = 365 * 86400000, cap = 10000) {
  let removed = 0;
  for (const kind of ['sagas', 'vols']) {
    const map = db?.deleted?.[kind];
    if (!isObj(map)) continue;
    for (const [id, t] of Object.entries(map)) {
      if (now - (Number(t) || 0) > maxAge && !db[kind]?.[id]) {
        delete map[id];
        removed++;
      }
    }
    const ids = Object.keys(map);
    if (ids.length > cap) {
      ids.sort((a, b) => (map[a] || 0) - (map[b] || 0));
      for (const id of ids.slice(0, ids.length - cap)) { delete map[id]; removed++; }
    }
  }
  return removed;
}

// Lo que se sube a Drive: sin portadas manuales en base64 (se quedan en
// cada dispositivo) para que el JSON siga siendo pequeño.
export function dbForSync(db) {
  return JSON.stringify(db, (k, v) =>
    k === 'cover' && typeof v === 'string' && v.startsWith('data:') ? undefined : v);
}

// ---- Copia de seguridad (JSON) ----
// Manifiesto local para re-enlazar tras restaurar en otro dispositivo:
// rutas, tamaños y hash si se conoce. No incluye los PDFs.
export function localManifest(localLib) {
  const vols = [];
  for (const s of localLib || []) {
    for (const v of s.vols || []) {
      vols.push({
        sagaId: s.id, sagaName: s.name || '', volId: v.id, name: v.name || '',
        path: v.path || '', size: v.size || 0, ...(v.hash ? { hash: v.hash } : {}),
      });
    }
  }
  return vols;
}
// Empareja el manifiesto de una copia con la biblioteca local actual:
// por ruta+tamaño, luego hash, luego nombre+tamaño. Informa de lo que
// falta reimportar; no inventa enlaces ambiguos (si hay varios
// candidatos iguales, va a `ambiguous`).
export function relinkManifest(manifest, localLib) {
  const local = localManifest(localLib);
  const byPath = new Map(local.filter((v) => v.path).map((v) => [v.path + '|' + v.size, v]));
  const byHash = new Map(local.filter((v) => v.hash).map((v) => [v.hash, v]));
  const byName = new Map();
  for (const v of local) {
    const k = norm(v.name) + '|' + v.size;
    byName.set(k, [...(byName.get(k) || []), v]);
  }
  const linked = [];
  const missing = [];
  const ambiguous = [];
  for (const m of Array.isArray(manifest) ? manifest : []) {
    const hit = (m.path && byPath.get(m.path + '|' + (m.size || 0)))
      || (m.hash && byHash.get(m.hash));
    if (hit) { linked.push({ from: m, to: hit }); continue; }
    const cands = byName.get(norm(m.name) + '|' + (m.size || 0)) || [];
    if (cands.length === 1) linked.push({ from: m, to: cands[0] });
    else if (cands.length > 1) ambiguous.push(m);
    else missing.push(m);
  }
  return { linked, missing, ambiguous };
}

// Valida una copia SIN tocar nada. Acepta el formato actual
// {app,version,exportedAt,db,cfg,localManifest?} y copias antiguas
// {db,cfg} o una db suelta {sagas,vols}. Si no vale, ok:false y el
// llamador no debe aplicar nada.
export function validateBackup(data) {
  const fail = (error) => ({ ok: false, error });
  if (!isObj(data)) return fail('no parece una copia de Biblioteca Drive');
  let rawDb = null;
  let cfg = null;
  let manifest = [];
  if (isObj(data.db)) {
    rawDb = data.db;
    cfg = isObj(data.cfg) ? data.cfg : null;
    manifest = Array.isArray(data.localManifest) ? data.localManifest : [];
  } else if (isObj(data.sagas) || isObj(data.vols)) {
    rawDb = data;
  } else {
    return fail('no parece una copia de Biblioteca Drive');
  }
  for (const kind of ['sagas', 'vols']) {
    if (rawDb[kind] !== undefined && !isObj(rawDb[kind])) {
      return fail(`la copia tiene «${kind}» corrupto`);
    }
    if (isObj(rawDb[kind]) && Object.keys(rawDb[kind]).length > MAX_ENTRIES) {
      return fail('la copia es demasiado grande');
    }
  }
  if (rawDb.deleted !== undefined && !isObj(rawDb.deleted)) {
    return fail('la copia tiene los borrados corruptos');
  }
  const db = sanitizeDb(rawDb);
  const cleanManifest = manifest.slice(0, MAX_ENTRIES)
    .filter((m) => isObj(m))
    .map((m) => ({
      sagaId: String(m.sagaId || '').slice(0, MAX_ID),
      sagaName: String(m.sagaName || '').slice(0, 500),
      volId: String(m.volId || '').slice(0, MAX_ID),
      name: String(m.name || '').slice(0, 500),
      path: String(m.path || '').slice(0, 1000),
      size: Math.max(0, Number(m.size) || 0),
      ...(m.hash ? { hash: String(m.hash).slice(0, 200) } : {}),
    }));
  return {
    ok: true,
    db,
    cfg,
    localManifest: cleanManifest,
    counts: {
      sagas: Object.keys(db.sagas).length,
      vols: Object.keys(db.vols).length,
      local: cleanManifest.length,
    },
  };
}

// ---- cfg por campos (dos pestañas) ----
// cfg lleva `_ft` opcional con la fecha de cada campo. Fusionar dos
// cfg no pisa campos que la otra pestaña cambió después.
export function stampCfg(prev, next, now = Date.now()) {
  const out = { ...next };
  const ft = { ...(isObj(prev?._ft) ? prev._ft : {}), ...(isObj(next?._ft) ? next._ft : {}) };
  for (const k of Object.keys(next)) {
    if (k === '_ft') continue;
    if (!deepEqual(prev?.[k], next[k])) ft[k] = now;
  }
  out._ft = ft;
  return out;
}
export function mergeCfg(local, remote) {
  if (!isObj(remote)) return local;
  const out = { ...local };
  const ft = { ...(isObj(local?._ft) ? local._ft : {}) };
  for (const k of Object.keys(remote)) {
    if (k === '_ft') continue;
    const rt = (isObj(remote._ft) && Number(remote._ft[k])) || 0;
    const lt = (isObj(local?._ft) && Number(local._ft[k])) || 0;
    // Sin marcas (cfg antiguo) gana el remoto solo si el local tampoco
    // tiene marca: es el comportamiento histórico de recargar cfg.
    if (rt >= lt) {
      out[k] = clone(remote[k]);
      if (rt) ft[k] = rt;
    }
  }
  out._ft = ft;
  return out;
}

// ---- Portadas online: reintentos ----
// malTried = «buscado y no encontrado» (no permanente: caduca).
// malFailAt = error de red/servicio: reintento con espera, nunca marca
// permanente. Sin red no se marca nada.
export const COVER_RETRY_MS = 6 * 3600000;
export const COVER_NOTFOUND_MS = 30 * 86400000;
export function coverSearchDue(meta, now = Date.now(), online = true) {
  const m = isObj(meta) ? meta : {};
  if (!online) return false;
  if (m.malCover || m.cover) return false;
  if (m.malFailAt && now - m.malFailAt < COVER_RETRY_MS) return false;
  if (m.malTried) {
    const at = Number(m.malTriedAt) || 0;
    // malTried antiguo sin fecha: se respeta una temporada y luego se
    // puede reintentar (antes era para siempre).
    if (!at) return false;
    if (now - at < COVER_NOTFOUND_MS) return false;
  }
  return true;
}

// ---- Personalización compartida (animeBibliotecaPrefsV1) ----
// Contrato tolerante con la carcasa/editor de personalización. Forma
// canónica recomendada:
// {
//   version: 1,
//   apariencia: { tema:'oscuro|negro|claro|auto', acento:'#f05252',
//     densidad:'compacta|normal|comoda', radioTarjetas:12,
//     sombraTarjetas:'ninguna|suave|normal|fuerte',
//     bordeTarjetas:'ninguno|suave|normal|fuerte' },
//   biblioteca: { tamanoPortadas:110, layoutObras:'rejilla|lista',
//     layoutVolumenes:'rejilla|lista', columnas:0, columnasVolumenes:0 },
//   accionesRapidas: { biblioteca:['buscar','sincronizar',...] },
//   menus: { biblioteca:{ obras:{favorito:true}, volumenes:{descargar:true} } },
//   atajos: { buscar:'/', sincronizar:'s', ajustes:',', personalizar:'p' }
// }
// Se aceptan alias en inglés, campos planos en la raíz, acciones como
// objetos {id,visible,orden} o mapa id->bool, menús planos o como lista
// de acciones activas y atajos anidados en atajos.biblioteca. Todo valor
// desconocido o inválido cae al default AnimeAV1 (o a `base` si la
// actualización es parcial). Normalizar nunca toca datos ni progreso.
export const PREFS_KEY = 'animeBibliotecaPrefsV1';
export const PREFS_QUICK_ACTIONS = [
  'buscar', 'sincronizar', 'anadir-archivos', 'anadir-carpeta',
  'favoritos', 'vista', 'personalizar', 'ajustes',
];
export const PREFS_MENU_ACTIONS = {
  obras: ['abrir', 'ficha', 'favorito', 'portada', 'buscar-portada',
    'portada-original', 'quitar-dispositivo', 'eliminar'],
  volumenes: ['abrir', 'leido', 'portada', 'descargar',
    'quitar-dispositivo', 'eliminar'],
};
// Acciones que un menú contextual nunca puede perder.
export const PREFS_MENU_CRITICAL = {
  obras: ['abrir', 'ficha'],
  volumenes: ['abrir', 'leido'],
};
// Acentos con nombre del esquema compartido (theme.js), con variante
// legible en claro y en oscuro.
export const PREFS_ACENTOS = {
  rojo: { claro: '#b91c1c', oscuro: '#ff8a8a' },
  azul: { claro: '#1d4ed8', oscuro: '#93c5fd' },
  verde: { claro: '#15803d', oscuro: '#6ee7a0' },
  morado: { claro: '#7e22ce', oscuro: '#d8b4fe' },
  naranja: { claro: '#c2410c', oscuro: '#fdba74' },
};
export const PREFS_DEFAULTS = {
  tema: 'auto', // esquema compartido: auto/claro/oscuro
  acento: '#f05252', // rojo AnimeAV1 si no hay acento con nombre
  acentoNombre: 'rojo',
  densidad: 'compacta', // AnimeAV1 es compacta
  tamanoPortadas: 110,
  radioTarjetas: 12,
  sombraTarjetas: 'suave',
  bordeTarjetas: 'normal',
  layoutObras: 'rejilla',
  layoutVolumenes: 'lista',
  columnas: 0, // 0 = adaptativas según ancho y tamaño de portada
  columnasVolumenes: 0,
  accionesRapidas: ['buscar', 'sincronizar', 'anadir-archivos',
    'anadir-carpeta', 'personalizar', 'ajustes'],
  menus: {
    contextual: true,
    obras: Object.fromEntries(PREFS_MENU_ACTIONS.obras.map((a) => [a, true])),
    volumenes: Object.fromEntries(PREFS_MENU_ACTIONS.volumenes.map((a) => [a, true])),
  },
  // Solo el atajo compartido de personalización por defecto; el resto
  // se activa si prefs.atajos lo configura (sin secuestrar teclas).
  atajos: {
    buscar: '', sincronizar: '', anadirArchivos: '', anadirCarpeta: '',
    favoritos: '', vista: '', personalizar: 'ctrl+,', ajustes: '',
  },
};

const prefKey = (s) => norm(s).replace(/[\s_-]+/g, '');
const pickPref = (obj, keys) => {
  if (!isObj(obj)) return undefined;
  const byKey = new Map(Object.keys(obj).map((k) => [prefKey(k), obj[k]]));
  for (const k of keys) {
    const v = byKey.get(prefKey(k));
    if (v !== undefined) return v;
  }
  return undefined;
};
const prefSection = (raw, keys) => {
  const v = pickPref(raw, keys);
  return isObj(v) ? v : {};
};
const prefEnum = (value, map, fallback) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return map[value ? 'true' : 'false'] ?? fallback;
  if (typeof value === 'number') return map[String(value)] ?? fallback;
  return map[prefKey(value)] ?? fallback;
};
const prefNum = (value, min, max, fallback) => {
  const n = typeof value === 'string' ? parseFloat(value) : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const QUICK_ALIASES = {
  buscar: 'buscar', search: 'buscar', busqueda: 'buscar',
  sincronizar: 'sincronizar', sync: 'sincronizar', sincronizacion: 'sincronizar',
  anadirarchivos: 'anadir-archivos', archivos: 'anadir-archivos',
  anadirpdfs: 'anadir-archivos', pdfs: 'anadir-archivos',
  addfiles: 'anadir-archivos', files: 'anadir-archivos',
  anadircarpeta: 'anadir-carpeta', carpeta: 'anadir-carpeta',
  addfolder: 'anadir-carpeta', folder: 'anadir-carpeta',
  favoritos: 'favoritos', favorito: 'favoritos', favorites: 'favoritos',
  favourites: 'favoritos',
  vista: 'vista', layout: 'vista', view: 'vista', alternarvista: 'vista',
  personalizar: 'personalizar', personalizacion: 'personalizar',
  customize: 'personalizar', customise: 'personalizar',
  ajustes: 'ajustes', settings: 'ajustes', configuracion: 'ajustes',
};
function normalizeQuickActions(value, fallback, explicit = false) {
  if (value === undefined || value === null) return [...fallback];
  // accionesRapidas puede venir ya como la lista de biblioteca o como
  // { biblioteca: [...] } / { biblioteca: { id: bool } }.
  let list = value;
  let explicitBib = false;
  if (isObj(value)) {
    const inner = pickPref(value, ['biblioteca', 'library']);
    if (inner !== undefined) { list = inner; explicitBib = true; }
  }
  if (!explicitBib && !explicit) {
    // Esquema compartido: accionesRapidas es la lista de la CARCASA
    // (actualizar/personalizar/anime/biblioteca). Eso no es la cabecera
    // de este panel: si no trae ninguna acción propia de Biblioteca,
    // se conservan las de por defecto en vez de vaciar la cabecera.
    const rawIds = Array.isArray(list)
      ? list.map((x) => (isObj(x) ? pickPref(x, ['id', 'accion']) : x))
      : isObj(list) ? Object.keys(list) : [];
    const own = rawIds.some((id) => {
      const canon = QUICK_ALIASES[prefKey(id)];
      return canon && canon !== 'personalizar';
    });
    if (!own) return [...fallback];
  }
  const items = [];
  const push = (rawId, visible, orden) => {
    const id = QUICK_ALIASES[prefKey(rawId)];
    if (!id || visible === false) return;
    if (items.some((x) => x.id === id)) return;
    items.push({ id, orden: Number.isFinite(Number(orden)) ? Number(orden) : items.length });
  };
  if (Array.isArray(list)) {
    list.slice(0, 32).forEach((item, i) => {
      if (typeof item === 'string') push(item, true, i);
      else if (isObj(item)) {
        push(pickPref(item, ['id', 'accion', 'action', 'nombre', 'name']),
          pickPref(item, ['visible', 'activo', 'activa', 'enabled', 'mostrar']) !== false,
          pickPref(item, ['orden', 'order', 'posicion']) ?? i);
      }
    });
  } else if (isObj(list)) {
    Object.entries(list).slice(0, 32).forEach(([id, v], i) => {
      if (isObj(v)) {
        push(id, pickPref(v, ['visible', 'activo', 'activa', 'enabled', 'mostrar']) !== false,
          pickPref(v, ['orden', 'order', 'posicion']) ?? (100 + i));
      } else push(id, v !== false && v !== 0, 100 + i);
    });
  } else return [...fallback];
  return items.sort((a, b) => a.orden - b.orden).map((x) => x.id);
}

const MENU_ALIASES = {
  abrir: 'abrir', open: 'abrir', leer: 'abrir', read: 'abrir',
  ficha: 'ficha', volumenes: 'ficha', detalle: 'ficha', details: 'ficha',
  opciones: 'ficha',
  favorito: 'favorito', favoritos: 'favorito', favorite: 'favorito',
  portada: 'portada', cambiarportada: 'portada', cover: 'portada',
  usarportada: 'portada',
  buscarportada: 'buscar-portada', portadaonline: 'buscar-portada',
  findcover: 'buscar-portada',
  portadaoriginal: 'portada-original', quitarportada: 'portada-original',
  leido: 'leido', marcarleido: 'leido', done: 'leido', read2: 'leido',
  descargar: 'descargar', download: 'descargar', sinconexion: 'descargar',
  fijar: 'descargar', offline: 'descargar',
  quitardispositivo: 'quitar-dispositivo', quitar: 'quitar-dispositivo',
  remove: 'quitar-dispositivo',
  eliminar: 'eliminar', borrar: 'eliminar', delete: 'eliminar',
};
function normalizeMenuSide(value, side, fallback) {
  const out = { ...fallback };
  const apply = (rawId, on) => {
    const id = MENU_ALIASES[prefKey(rawId)];
    if (id && PREFS_MENU_ACTIONS[side].includes(id)) out[id] = !!on;
  };
  if (Array.isArray(value)) {
    // Lista = solo estas activas (las críticas se fuerzan después).
    for (const a of PREFS_MENU_ACTIONS[side]) out[a] = false;
    value.slice(0, 32).forEach((item) => {
      if (typeof item === 'string') apply(item, true);
      else if (isObj(item)) {
        apply(pickPref(item, ['id', 'accion', 'action']),
          pickPref(item, ['visible', 'activo', 'enabled']) !== false);
      }
    });
  } else if (isObj(value)) {
    for (const [id, v] of Object.entries(value).slice(0, 32)) {
      apply(id, isObj(v)
        ? pickPref(v, ['visible', 'activo', 'enabled']) !== false
        : v !== false && v !== 0);
    }
  }
  for (const a of PREFS_MENU_CRITICAL[side]) out[a] = true;
  return out;
}
function normalizeMenus(value, fallback) {
  const base = () => ({
    contextual: fallback.contextual !== false,
    obras: { ...fallback.obras }, volumenes: { ...fallback.volumenes },
  });
  if (value === false) return { ...base(), contextual: false };
  if (!isObj(value) && !Array.isArray(value)) return base();
  let root = value;
  if (isObj(value)) {
    const inner = pickPref(value, ['biblioteca', 'library']);
    if (inner !== undefined) root = inner;
  }
  if (Array.isArray(root)) {
    return {
      ...base(),
      obras: normalizeMenuSide(root, 'obras', fallback.obras),
      volumenes: normalizeMenuSide(root, 'volumenes', fallback.volumenes),
    };
  }
  if (!isObj(root)) return base();
  // Esquema compartido: menus:{contextual,anadir,anilist,copiar}.
  const contextual = pickPref(root, ['contextual', 'activado', 'enabled']);
  const obras = pickPref(root, ['obras', 'obra', 'works', 'sagas', 'series']);
  const volumenes = pickPref(root, ['volumenes', 'volumen', 'volumes', 'vols', 'tomos']);
  // Sin sub-secciones, el propio objeto es un mapa plano para ambos lados.
  const flat = obras === undefined && volumenes === undefined ? root : undefined;
  return {
    contextual: contextual === undefined
      ? fallback.contextual !== false : contextual !== false,
    obras: normalizeMenuSide(obras ?? flat, 'obras', fallback.obras),
    volumenes: normalizeMenuSide(volumenes ?? flat, 'volumenes', fallback.volumenes),
  };
}

const SHORTCUT_ALIASES = {
  buscar: 'buscar', search: 'buscar',
  sincronizar: 'sincronizar', sync: 'sincronizar',
  anadirarchivos: 'anadirArchivos', archivos: 'anadirArchivos',
  addfiles: 'anadirArchivos',
  anadircarpeta: 'anadirCarpeta', carpeta: 'anadirCarpeta',
  addfolder: 'anadirCarpeta',
  favoritos: 'favoritos', favorites: 'favoritos',
  vista: 'vista', layout: 'vista', view: 'vista',
  personalizar: 'personalizar', personalizacion: 'personalizar',
  customize: 'personalizar',
  ajustes: 'ajustes', settings: 'ajustes',
};
// 'ctrl+shift+k' / 'Shift+F' / '/' -> forma canónica comparable, o '' si
// está desactivado o no es válido. Solo modificadores + una tecla.
export function parseShortcut(value) {
  if (value === false || value === null || value === undefined) return '';
  if (isObj(value)) value = pickPref(value, ['tecla', 'key', 'combinacion', 'combo', 'atajo']);
  if (Array.isArray(value)) value = value[0];
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw || ['ninguno', 'none', 'off', 'desactivado'].includes(raw)) return '';
  const parts = raw.split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 5) return '';
  const key = parts[parts.length - 1];
  const mods = new Set();
  for (const p of parts.slice(0, -1)) {
    if (['ctrl', 'control'].includes(p)) mods.add('ctrl');
    else if (['alt', 'option'].includes(p)) mods.add('alt');
    else if (['shift', 'mayus'].includes(p)) mods.add('shift');
    else if (['meta', 'cmd', 'command', 'win'].includes(p)) mods.add('meta');
    else return '';
  }
  const named = {
    esc: 'escape', escape: 'escape', espacio: ' ', space: ' ',
    enter: 'enter', intro: 'enter', tab: 'tab',
    arriba: 'arrowup', abajo: 'arrowdown',
    izquierda: 'arrowleft', derecha: 'arrowright',
  };
  const k = named[key] || key;
  if (k.length !== 1 && !/^(f\d{1,2}|arrow(up|down|left|right)|escape|enter|tab|home|end|pageup|pagedown|delete|backspace)$/.test(k)) return '';
  // Una letra mayúscula sin modificadores se entiende como shift+letra;
  // con modificadores («Control+K», forma canónica de theme.js) no.
  const lastRaw = String(value).trim().split('+').pop().trim();
  if (/^[A-Z]$/.test(lastRaw) && !mods.size) mods.add('shift');
  return [...['ctrl', 'alt', 'shift', 'meta'].filter((m) => mods.has(m)), k].join('+');
}
// ¿El evento de teclado coincide con el atajo configurado?
export function shortcutMatches(event, value) {
  const want = parseShortcut(value);
  if (!want || !event) return false;
  const got = [
    event.ctrlKey && 'ctrl', event.altKey && 'alt',
    event.shiftKey && 'shift', event.metaKey && 'meta',
    String(event.key || '').toLowerCase(),
  ].filter(Boolean).join('+');
  if (got === want) return true;
  // Símbolos que ya implican shift en muchos teclados ('?', '!', '_'):
  // aceptar el evento sin exigir shift si el atajo es solo el símbolo.
  return !want.includes('+') && want.length === 1
    && String(event.key || '') === want
    && !event.ctrlKey && !event.altKey && !event.metaKey;
}
function normalizeShortcuts(value, fallback) {
  const out = { ...fallback };
  if (!isObj(value)) return out;
  let root = value;
  const inner = pickPref(value, ['biblioteca', 'library', 'global', 'globales']);
  if (isObj(inner)) root = { ...value, ...inner };
  for (const [id, v] of Object.entries(root).slice(0, 32)) {
    const canon = SHORTCUT_ALIASES[prefKey(id)];
    if (canon) out[canon] = parseShortcut(v);
  }
  return out;
}

export function normalizePrefs(raw, base) {
  const d = isObj(base) ? { ...PREFS_DEFAULTS, ...base } : PREFS_DEFAULTS;
  const root = isObj(raw) ? raw : {};
  const ap = prefSection(root, ['apariencia', 'appearance', 'temaVisual', 'visual']);
  // Rama canónica paneles.biblioteca (theme.js) sobre la sección antigua.
  const bib = { ...prefSection(root, ['biblioteca', 'library']),
    ...prefSection(prefSection(root, ['paneles']), ['biblioteca', 'library']) };
  const cards = prefSection(root, ['tarjetas', 'cards']);
  const layoutRaw = pickPref(bib, ['layout', 'diseno', 'vista'])
    ?? pickPref(root, ['layout', 'diseno']);
  const layout = isObj(layoutRaw) ? layoutRaw : {};
  const get = (...groups) => {
    for (const [obj, keys] of groups) {
      const v = pickPref(obj, keys);
      if (v !== undefined) return v;
    }
    return undefined;
  };
  const temaRaw = get([ap, ['tema', 'theme', 'modo']],
    [root, ['tema', 'theme', 'temaApp', 'appTheme']]);
  const acentoRaw = get([ap, ['acento', 'accent', 'colorAcento', 'accentColor']],
    [root, ['acento', 'accent', 'colorAcento']]);
  const acentoNombre = PREFS_ACENTOS[prefKey(acentoRaw)]
    ? prefKey(acentoRaw) : (acentoRaw === undefined ? d.acentoNombre : '');
  const acento = (() => {
    const s = String(acentoRaw ?? '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    if (/^#[0-9a-f]{3}$/.test(s)) return '#' + [...s.slice(1)].map((c) => c + c).join('');
    // Acento con nombre: hex base; la variante claro/oscuro la elige
    // el panel según el tema resuelto (PREFS_ACENTOS).
    if (acentoNombre) return PREFS_ACENTOS[acentoNombre].oscuro;
    return d.acento;
  })();
  const portadasRaw = pickPref(root, ['portadas', 'covers']);
  const escalaPortadas = isObj(portadasRaw)
    ? pickPref(portadasRaw, ['biblioteca', 'library']) : portadasRaw;
  const coverRaw = get(
    [bib, ['tamanoPortadas', 'portadas', 'coverSize', 'tamano', 'cw']],
    [ap, ['tamanoPortadas', 'coverSize']],
    [root, ['tamanoPortadas', 'coverSize', 'cw']])
    // Esquema compartido: portadas.biblioteca es escala 0.7–1.5 sobre 110.
    ?? (Number(escalaPortadas) > 0 && Number(escalaPortadas) <= 2
      ? Math.round(110 * Number(escalaPortadas)) : escalaPortadas);
  const coverPreset = prefEnum(coverRaw, {
    muypequenas: 76, pequenas: 92, pequena: 92, small: 92,
    medianas: 110, mediana: 110, medium: 110, normal: 110,
    grandes: 140, grande: 140, large: 140,
    muygrandes: 168, xl: 168,
  }, undefined);
  const radioRaw = get(
    [cards, ['radio', 'radius', 'redondez']],
    [ap, ['radioTarjetas', 'cardRadius', 'radio', 'redondez']],
    [bib, ['radioTarjetas', 'cardRadius']],
    [root, ['radioTarjetas', 'cardRadius']]);
  const radioPreset = prefEnum(radioRaw, {
    ninguno: 0, cuadradas: 0, suave: 8, normal: 12,
    redondeado: 18, redondeadas: 18, muyredondeado: 24, pill: 24,
  }, undefined);
  const level = {
    false: 'ninguna', true: 'normal', 0: 'ninguna', 1: 'suave', 2: 'normal', 3: 'fuerte',
    ninguna: 'ninguna', ninguno: 'ninguna', sin: 'ninguna', none: 'ninguna',
    suave: 'suave', soft: 'suave', normal: 'normal', media: 'normal',
    fuerte: 'fuerte', strong: 'fuerte', marcada: 'fuerte', marcado: 'fuerte',
  };
  const layoutOf = (value, fallback) => prefEnum(value, {
    rejilla: 'rejilla', grid: 'rejilla', cuadricula: 'rejilla', mosaico: 'rejilla',
    lista: 'lista', list: 'lista', filas: 'lista',
  }, fallback);
  const colsOf = (value, fallback) => {
    if (value === undefined || value === null) return fallback;
    if (['auto', 'adaptativas', 'adaptativa', ''].includes(prefKey(value))) return 0;
    return prefNum(value, 0, 12, fallback);
  };
  return {
    acentoNombre,
    tema: prefEnum(temaRaw, {
      oscuro: 'dark', dark: 'dark', noche: 'dark',
      negro: 'black', black: 'black',
      claro: 'light', light: 'light',
      auto: 'auto', automatico: 'auto', sistema: 'auto', system: 'auto',
    }, d.tema),
    acento,
    densidad: prefEnum(get(
      [ap, ['densidad', 'density']], [bib, ['densidad', 'density']],
      [root, ['densidad', 'density']]), {
      compacta: 'compacta', compacto: 'compacta', compact: 'compacta',
      normal: 'normal', media: 'normal',
      comoda: 'comoda', comodo: 'comoda', amplia: 'comoda',
      espaciosa: 'comoda', comfortable: 'comoda',
    }, d.densidad),
    tamanoPortadas: coverPreset ?? prefNum(coverRaw, 72, 180, d.tamanoPortadas),
    radioTarjetas: radioPreset ?? prefNum(radioRaw, 0, 28, d.radioTarjetas),
    sombraTarjetas: (() => {
      const v = prefEnum(get(
        [cards, ['sombra', 'shadow']],
        [ap, ['sombraTarjetas', 'cardShadow', 'sombra']],
        [root, ['sombraTarjetas', 'cardShadow']]), level, d.sombraTarjetas);
      return v === 'ninguna' || v === 'suave' || v === 'normal' || v === 'fuerte' ? v : d.sombraTarjetas;
    })(),
    bordeTarjetas: (() => {
      const v = prefEnum(get(
        [cards, ['borde', 'border']],
        [ap, ['bordeTarjetas', 'cardBorder', 'borde']],
        [root, ['bordeTarjetas', 'cardBorder']]), level, d.bordeTarjetas);
      // En el borde el nivel cero se llama «ninguno».
      return v === 'ninguna' ? 'ninguno' : v;
    })(),
    layoutObras: layoutOf(get(
      [bib, ['layoutObras', 'vistaObras', 'obras', 'worksLayout']],
      [layout, ['obras', 'works', 'sagas']],
      [root, ['layoutObras', 'vistaObras']],
      // layout suelto como texto = layout de obras
      [isObj(layoutRaw) ? {} : { layout: layoutRaw }, ['layout']]), d.layoutObras),
    layoutVolumenes: layoutOf(get(
      [bib, ['layoutVolumenes', 'vistaVolumenes', 'volumenes', 'volumesLayout']],
      [layout, ['volumenes', 'volumes', 'vols']],
      [root, ['layoutVolumenes', 'vistaVolumenes']]), d.layoutVolumenes),
    columnas: colsOf(get(
      [bib, ['columnas', 'columnasObras', 'columns']],
      [layout, ['columnas', 'columns']],
      [root, ['columnas', 'columns']]), d.columnas),
    columnasVolumenes: colsOf(get(
      [bib, ['columnasVolumenes', 'volumesColumns']],
      [layout, ['columnasVolumenes']],
      [root, ['columnasVolumenes']]), d.columnasVolumenes),
    accionesRapidas: (() => {
      const delPanel = pickPref(bib, ['accionesRapidas', 'quickActions', 'acciones']);
      return normalizeQuickActions(
        delPanel ?? get([root, ['accionesRapidas', 'quickActions', 'acciones']]),
        d.accionesRapidas, delPanel !== undefined);
    })(),
    menus: (() => {
      const delPanel = pickPref(bib, ['menus', 'menuContextual', 'menu']);
      const global = get([root, ['menus', 'menuContextual', 'contextMenus', 'contextMenu']]);
      if (delPanel === undefined) return normalizeMenus(global, d.menus);
      // contextual apagado en el esquema global apaga también este panel.
      const fusion = isObj(delPanel) && isObj(global)
        && pickPref(global, ['contextual']) === false
        ? { ...delPanel, contextual: false } : delPanel;
      return normalizeMenus(fusion, d.menus);
    })(),
    atajos: (() => {
      const raiz = get([root, ['atajos', 'shortcuts', 'teclas']]);
      const delPanel = pickPref(bib, ['atajos', 'shortcuts']);
      return normalizeShortcuts(
        isObj(raiz) && isObj(delPanel) ? { ...raiz, ...delPanel }
          : (delPanel ?? raiz), d.atajos);
    })(),
  };
}
