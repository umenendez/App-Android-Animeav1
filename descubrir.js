// Descubrir y calendario: datos públicos de AniList, caché local y
// recomendaciones desde la lista de AnimeAV1 (mismo origen, vía carcasa).
(() => {
  /*__PURE_START__*/
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // Nombre principal como en AnimeAV1: romaji, no el título en inglés.
  const tituloDe = (m) => m?.title?.romaji || m?.title?.english || m?.title?.native || 'Sin título';
  const TEMPORADAS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
  const TEMP_ES = { WINTER: 'Invierno', SPRING: 'Primavera', SUMMER: 'Verano', FALL: 'Otoño' };
  function temporadaActual(fecha = new Date()) {
    const mes = fecha.getMonth();
    const idx = mes <= 2 ? 0 : mes <= 5 ? 1 : mes <= 8 ? 2 : 3;
    return { season: TEMPORADAS[idx], year: fecha.getFullYear(), idx };
  }
  function siguienteTemporada({ idx, year }) {
    return idx === 3 ? { season: 'WINTER', year: year + 1 } : { season: TEMPORADAS[idx + 1], year };
  }
  // Géneros AniList -> español. Nunca se muestra ni se guarda un género en
  // inglés sin traducir: lo que no está en esta tabla se omite.
  const GENERO_ES = {
    Action: 'Acción', Adventure: 'Aventura', Comedy: 'Comedia', Drama: 'Drama',
    Ecchi: 'Ecchi', Fantasy: 'Fantasía', Horror: 'Terror',
    'Mahou Shoujo': 'Mahou Shoujo', Mecha: 'Mecha', Music: 'Música',
    Mystery: 'Misterio', Psychological: 'Psicológico', Romance: 'Romance',
    'Sci-Fi': 'Ciencia ficción', 'Slice of Life': 'Slice of life',
    Sports: 'Deportes', Supernatural: 'Sobrenatural', Thriller: 'Thriller',
    'tag:Isekai': 'Isekai', 'tag:Shounen': 'Shounen', 'tag:Seinen': 'Seinen',
    'tag:Shoujo': 'Shoujo', 'tag:Josei': 'Josei',
  };
  // Como se guardan en la lista (estilo del catálogo del usuario: mayúsculas).
  const GENERO_GUARDAR = {
    Action: 'ACCIÓN', Adventure: 'AVENTURA', Comedy: 'COMEDIA', Drama: 'DRAMA',
    Ecchi: 'ECCHI', Fantasy: 'FANTASÍA', Horror: 'TERROR',
    'Mahou Shoujo': 'MAHOU SHOUJO', Mecha: 'MECHA', Music: 'MÚSICA',
    Mystery: 'MISTERIO', Psychological: 'PSICOLÓGICO', Romance: 'ROMANCE',
    'Sci-Fi': 'CIENCIA FICCIÓN', 'Slice of Life': 'SLICE OF LIFE',
    Sports: 'DEPORTES', Supernatural: 'SOBRENATURAL', Thriller: 'THRILLER',
    'tag:Isekai': 'ISEKAI', 'tag:Shounen': 'SHOUNEN', 'tag:Seinen': 'SEINEN',
    'tag:Shoujo': 'SHOUJO', 'tag:Josei': 'JOSEI',
  };
  // Género tal como lo escribe el usuario (español o inglés, con o sin
  // acentos/mayúsculas) -> clave canónica AniList. Las etiquetas del
  // catálogo que no son género (EL RESTO, MONOGATARI, (._.)…) no mapean.
  const DESDE_USUARIO = {
    accion: 'Action', action: 'Action', aventura: 'Adventure', adventure: 'Adventure',
    comedia: 'Comedy', comedy: 'Comedy', drama: 'Drama', ecchi: 'Ecchi',
    fantasia: 'Fantasy', fantasy: 'Fantasy', terror: 'Horror', horror: 'Horror',
    'mahou shoujo': 'Mahou Shoujo', 'chicas magicas': 'Mahou Shoujo', mecha: 'Mecha',
    musica: 'Music', musical: 'Music', music: 'Music', misterio: 'Mystery', mystery: 'Mystery',
    psicologico: 'Psychological', psychological: 'Psychological', romance: 'Romance',
    'ciencia ficcion': 'Sci-Fi', 'sci fi': 'Sci-Fi', scifi: 'Sci-Fi',
    'slice of life': 'Slice of Life', 'recuentos de la vida': 'Slice of Life',
    'vida cotidiana': 'Slice of Life', deportes: 'Sports', deporte: 'Sports', sports: 'Sports',
    sobrenatural: 'Supernatural', supernatural: 'Supernatural',
    thriller: 'Thriller', suspense: 'Thriller', suspenso: 'Thriller',
    isekai: 'tag:Isekai', shounen: 'tag:Shounen', shonen: 'tag:Shounen',
    seinen: 'tag:Seinen', shoujo: 'tag:Shoujo', shojo: 'tag:Shoujo', josei: 'tag:Josei',
  };
  const generoCanonico = (textoUsuario) => DESDE_USUARIO[norm(textoUsuario)] || null;
  const TAGS_UTILES = new Set(['Isekai', 'Shounen', 'Seinen', 'Shoujo', 'Josei']);
  function generosDeMedia(m) {
    const out = [];
    for (const g of m?.genres || []) if (GENERO_ES[g] && !out.includes(g)) out.push(g);
    for (const t of m?.tags || []) {
      if (t && TAGS_UTILES.has(t.name) && (typeof t.rank !== 'number' || t.rank >= 50)) {
        const clave = 'tag:' + t.name;
        if (!out.includes(clave)) out.push(clave);
      }
    }
    return out;
  }
  const generosEsDeMedia = (m) => generosDeMedia(m).map((g) => GENERO_ES[g]);
  // Cadena de géneros para guardar en AnimeAV1: español, estilo del catálogo,
  // con la etiqueta de tipo que el usuario ya usa (MANGA / MANWHA, NOVELA,
  // PELICULA) para que un manga nunca entre disfrazado de anime.
  function generosParaGuardar(m) {
    const partes = [];
    if (m?.type === 'MANGA') partes.push(m.format === 'NOVEL' ? 'NOVELA' : 'MANGA / MANWHA');
    else if (m?.format === 'MOVIE') partes.push('PELICULA');
    for (const g of generosDeMedia(m)) {
      const es = GENERO_GUARDAR[g];
      if (es && !partes.includes(es)) partes.push(es);
      if (partes.length >= 5) break;
    }
    return partes.join(', ');
  }
  const idAniListDeUrl = (url) => {
    const mm = String(url || '').match(/anilist\.co\/(?:anime|manga)\/(\d+)/i);
    return mm ? Number(mm[1]) : null;
  };
  const titulosDe = (m) => [m?.title?.romaji, m?.title?.english, m?.title?.native,
    ...(Array.isArray(m?.synonyms) ? m.synonyms : [])]
    .map(norm).filter(Boolean);
  // ¿En qué listas del usuario está ya esta obra? Casa por ID de AniList
  // o por cualquier título/sinónimo normalizado: «Kusuriya no Hitorigoto»
  // y «The Apothecary Diaries» son la misma.
  function buscarEnListas(m, listas) {
    if (!m || !Array.isArray(listas)) return [];
    const titulos = new Set(titulosDe(m));
    const out = [];
    for (const lista of listas) {
      const serie = (lista?.series || []).find((a) => a && !a.isGroup
        && typeof a.title === 'string'
        && ((Number.isInteger(a.anilistId) && a.anilistId === m.id)
          || idAniListDeUrl(a.url) === m.id || titulos.has(norm(a.title))));
      if (serie) out.push({ lista, serie });
    }
    return out;
  }
  // Nombre tal como lo tiene Unax en AnimeAV1 si ya la tiene; si no, romaji.
  function nombreVisible(m, listas) {
    return buscarEnListas(m, listas)[0]?.serie?.title || tituloDe(m);
  }
  // Lista destino preseleccionada: última elegida para ese tipo de obra,
  // si no la activa, si no la primera.
  function listaPreseleccionada(listas, ultimaId, tipoObra) {
    if (!Array.isArray(listas) || !listas.length) return null;
    const ultima = listas.find((l) => l.id === ultimaId);
    if (ultima) return ultima;
    // Sin historial: por el nombre de la lista («Mangas, manhwas y
    // novelas» para manga, «Animes» para anime), si no la activa.
    const porNombre = listas.find((l) => {
      const n = norm(l.name);
      return tipoObra === 'MANGA'
        ? /manga|manhwa|manhua|novela/.test(n)
        : /anime/.test(n) && !/manga|manhwa|novela/.test(n);
    });
    return porNombre || listas.find((l) => l.activa) || listas[0];
  }
  // Duplicado por ID de AniList (campo o URL guardada) o por cualquier título.
  function esDuplicado(m, lista) {
    if (!m || !Array.isArray(lista)) return false;
    const titulos = new Set(titulosDe(m));
    return lista.some((a) => {
      if (!a || a.isGroup || typeof a.title !== 'string') return false;
      if (Number.isInteger(a.anilistId) && a.anilistId === m.id) return true;
      if (idAniListDeUrl(a.url) === m.id) return true;
      return titulos.has(norm(a.title));
    });
  }
  // Parecido entre títulos 0..1 para validar el resultado del calendario.
  function coincidenciaTitulo(a, b) {
    const na = norm(a), nb = norm(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const ta = new Set(na.split(' ')), tb = new Set(nb.split(' '));
    const comunes = [...ta].filter((t) => tb.has(t)).length;
    if (!comunes) return 0;
    const jaccard = comunes / new Set([...ta, ...tb]).size;
    const contenido = comunes === Math.min(ta.size, tb.size) ? 0.85 : 0;
    return Math.max(jaccard, contenido);
  }
  const FORMATOS_ES = {
    TV: 'TV', TV_SHORT: 'TV corto', MOVIE: 'Película', OVA: 'OVA', ONA: 'ONA',
    SPECIAL: 'Especial', MANGA: 'Manga', NOVEL: 'Novela', ONE_SHOT: 'One-shot',
  };
  function etiquetaTipo(m) {
    if (m?.type !== 'MANGA') return 'Anime';
    if (m.format === 'NOVEL') return 'Novela';
    if (m.countryOfOrigin === 'KR') return 'Manhwa';
    if (m.countryOfOrigin === 'CN' || m.countryOfOrigin === 'TW') return 'Manhua';
    return 'Manga';
  }
  const esMediaValida = (m) => !!m && Number.isInteger(m.id) && m.id > 0
    && (m.type === 'ANIME' || m.type === 'MANGA') && m.isAdult !== true
    && !!m.title && typeof m.title === 'object'
    && [m.title.english, m.title.romaji, m.title.native].some((t) => typeof t === 'string' && t);
  const tsValido = (ts, ahora, maxEdadMs) => typeof ts === 'number' && Number.isFinite(ts)
    && ts <= ahora + 5 * 60 * 1000 && ahora - ts <= maxEdadMs;
  // Caché de la lista de Anime: se exige la misma clave (hoja activa) y una
  // fecha razonable; si no, se descarta en vez de recomendar sobre otra lista.
  function validarListaCache(c, claveEsperada, ahora = Date.now()) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.lista)) return null;
    if (claveEsperada !== null && claveEsperada !== undefined && c.clave !== claveEsperada) return null;
    const maxEdad = claveEsperada == null ? 7 * 24 * 3600 * 1000 : 30 * 24 * 3600 * 1000;
    if (!tsValido(c.ts, ahora, maxEdad)) return null;
    const lista = c.lista.filter((a) => a && typeof a === 'object' && typeof a.title === 'string');
    return lista.length ? lista : null;
  }
  function validarDatosCache(guardado, ahora = Date.now()) {
    if (!guardado || typeof guardado !== 'object' || !guardado.datos) return null;
    if (!tsValido(guardado.ts, ahora, 30 * 24 * 3600 * 1000)) return null;
    const datos = {};
    for (const k of ['temporada', 'proxima', 'tendenciasAnime', 'tendenciasManga']) {
      if (!Array.isArray(guardado.datos[k])) return null;
      datos[k] = guardado.datos[k].filter(esMediaValida);
    }
    return { datos, ts: guardado.ts, temporadaClave: String(guardado.temporadaClave || '') };
  }
  /*__PURE_END__*/

  const $ = (id) => document.getElementById(id);
  const enCarcasa = window.parent !== window;
  // Datos de prueba solo en local: en producción ?mock no hace nada.
  const MOCK = new URLSearchParams(location.search).has('mock')
    && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const CACHE = 'descubrirCacheV1';
  const CACHE_CALENDARIO = 'descubrirCalendarioV1';
  const FORMATOS_ANIME = '[TV, TV_SHORT, MOVIE, OVA, ONA, SPECIAL]';
  const FORMATOS_MANGA = '[MANGA, NOVEL, ONE_SHOT]';
  let datos = null;
  let miLista = []; // serie de la lista activa (calendario/recomendaciones)
  let misListas = []; // todas: [{id,name,activa,total,series}]
  let tipoFiltro = 'TODO';
  let generoFiltro = ''; // clave canónica (género AniList o tag:…)
  let ultimosResultados = null;
  let toastTimer = 0;
  const anadiendo = new Set(); // claves type:id en curso
  // Personalización compartida (theme.js): secciones, acciones rápidas,
  // menú de tarjetas; tema/acento/densidad/portadas van por variables --ab-*.
  const PrefsDesc = window.AnimeBibliotecaPrefs;
  let prefsDesc = PrefsDesc ? PrefsDesc.leer() : null;
  const seccionActiva = (id) => !prefsDesc
    || prefsDesc.descubrir.secciones.find((x) => x.id === id)?.activa !== false;
  // Menú superior de Descubrir: qué sección se ve. «Todo» respeta el orden
  // y las secciones activas de ⚙; una vista concreta muestra solo esa
  // (si está desactivada en ⚙, se avisa en vez de enseñar un vacío).
  let vistaDesc = prefsDesc?.descubrir?.vista || 'todo';
  const vistaPermite = (id) => vistaDesc === 'todo' || vistaDesc === id
    || (vistaDesc === 'tendencias' && id.startsWith('tendencias'));
  const seccionVisible = (id) => seccionActiva(id) && vistaPermite(id);
  function aplicarVista() {
    document.querySelectorAll('#menuVista [data-vista]').forEach((b) => {
      const activa = b.dataset.vista === vistaDesc;
      b.classList.toggle('activo', activa);
      b.setAttribute('aria-selected', String(activa));
      b.tabIndex = activa ? 0 : -1;
    });
    const cal = document.querySelector('[data-sec="calendario"]');
    if (cal) cal.hidden = !seccionVisible('calendario');
    if (datos) pintarTodo();
    else {
      document.querySelectorAll('#contenido [data-sec]').forEach((sec) => {
        if (sec.dataset.sec !== 'calendario') sec.hidden = !seccionVisible(sec.dataset.sec);
      });
    }
  }
  const menuActivo = () => !!prefsDesc?.menus.contextual
    && (prefsDesc.menus.anadir || prefsDesc.menus.anilist || prefsDesc.menus.copiar);
  const ambiguos = new Set();  // timeout sin confirmar: no reintentar a ciegas
  const enListaKeys = new Set();

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const claveMedia = (m) => m.type + ':' + m.id;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  }
  function estado(msg) { $('estado').textContent = msg || ''; }
  const fechaCorta = (ts) => new Date(ts).toLocaleString('es-ES',
    { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // --- AniList con timeout, aborto, backoff ante 429 y datos parciales ---
  async function anilist(query, variables = {}, { signal = null, reintento = 0 } = {}) {
    if (MOCK) return mockAnilist(query, variables);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(new Error('timeout')), 15000);
    const alAbortar = () => ctrl.abort(signal.reason);
    if (signal) {
      if (signal.aborted) ctrl.abort(signal.reason);
      else signal.addEventListener('abort', alAbortar, { once: true });
    }
    try {
      const r = await fetch('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ query, variables }),
        signal: ctrl.signal,
      });
      if (r.status === 429 && reintento < 2) {
        const espera = Math.min(30, Number(r.headers.get('Retry-After')) || 5) * 1000;
        estado('AniList pide esperar un poco; reintentando…');
        await new Promise((res, rej) => {
          const tt = setTimeout(res, espera);
          ctrl.signal.addEventListener('abort', () => { clearTimeout(tt); rej(ctrl.signal.reason); }, { once: true });
        });
        return anilist(query, variables, { signal, reintento: reintento + 1 });
      }
      const j = await r.json().catch(() => null);
      // Datos parciales: si AniList devuelve data aunque haya errors en
      // alguna parte (p. ej. un alias del calendario), se aprovecha.
      if (j?.data) return j.data;
      if (!r.ok) throw new Error('AniList respondió ' + r.status);
      throw new Error(j?.errors?.[0]?.message || 'Error de AniList');
    } finally {
      clearTimeout(t);
      if (signal) signal.removeEventListener('abort', alAbortar);
    }
  }
  const CAMPOS = `id type format countryOfOrigin isAdult season seasonYear averageScore popularity genres
    tags { name rank }
    title { romaji english native } synonyms coverImage { large medium }
    startDate { year month day } nextAiringEpisode { airingAt episode } siteUrl`;

  let promesaDescubrir = null;
  function cargarDescubrir(forzar = false) {
    if (promesaDescubrir) return promesaDescubrir; // refresh sin duplicar
    promesaDescubrir = (async () => {
      const act = temporadaActual(), prox = siguienteTemporada(act);
      const claveTemporada = act.season + '-' + act.year;
      $('titTemporada').textContent = `Temporada actual · ${TEMP_ES[act.season]} ${act.year}`;
      try {
        const guardado = validarDatosCache(JSON.parse(localStorage.getItem(CACHE) || 'null'));
        if (guardado && !forzar) {
          datos = guardado.datos;
          pintarTodo();
          if (guardado.temporadaClave === claveTemporada
            && Date.now() - guardado.ts < 6 * 3600 * 1000) {
            estado('Datos de AniList guardados ' + fechaCorta(guardado.ts) + '.');
            return;
          }
          estado('Mostrando datos guardados; actualizando…');
        }
      } catch (e) {}
      try {
        const d = await anilist(`query ($s: MediaSeason, $y: Int, $s2: MediaSeason, $y2: Int) {
          temporada: Page(perPage: 24) { media(type: ANIME, season: $s, seasonYear: $y, isAdult: false, format_in: ${FORMATOS_ANIME}, sort: POPULARITY_DESC) { ${CAMPOS} } }
          proxima: Page(perPage: 24) { media(type: ANIME, season: $s2, seasonYear: $y2, isAdult: false, format_in: ${FORMATOS_ANIME}, sort: POPULARITY_DESC) { ${CAMPOS} } }
          tendenciasAnime: Page(perPage: 24) { media(type: ANIME, isAdult: false, format_in: ${FORMATOS_ANIME}, sort: TRENDING_DESC) { ${CAMPOS} } }
          tendenciasManga: Page(perPage: 24) { media(type: MANGA, isAdult: false, format_in: ${FORMATOS_MANGA}, sort: TRENDING_DESC) { ${CAMPOS} } }
        }`, { s: act.season, y: act.year, s2: prox.season, y2: prox.year });
        const nuevos = {
          temporada: (d.temporada?.media || []).filter(esMediaValida),
          proxima: (d.proxima?.media || []).filter(esMediaValida),
          tendenciasAnime: (d.tendenciasAnime?.media || []).filter(esMediaValida),
          tendenciasManga: (d.tendenciasManga?.media || []).filter(esMediaValida),
        };
        if (!Object.values(nuevos).some((l) => l.length)) throw new Error('AniList devolvió datos vacíos');
        datos = nuevos;
        try {
          localStorage.setItem(CACHE, JSON.stringify({ ts: Date.now(), temporadaClave: claveTemporada, datos }));
        } catch (e) {}
        estado('Datos de AniList actualizados.');
        pintarTodo();
      } catch (e) {
        estado(datos
          ? 'Sin conexión con AniList: se muestran los últimos datos guardados.'
          : 'No se pudo contactar con AniList. Revisa tu conexión y pulsa ⟳.');
        if (!datos) { datos = { temporada: [], proxima: [], tendenciasAnime: [], tendenciasManga: [] }; pintarTodo(); }
      }
    })().finally(() => { promesaDescubrir = null; });
    return promesaDescubrir;
  }

  // --- Mi lista de AnimeAV1 (vía carcasa; respaldo: caché local validada) ---
  let peticionId = 0;
  const pendientes = new Map();
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    if (enCarcasa && e.source !== window.parent) return;
    const m = e.data;
    if (m?.source === 'anime-biblioteca' && m.type === 'anime-respuesta'
      && pendientes.has(m.id) && m.res && typeof m.res === 'object') {
      pendientes.get(m.id)(m.res);
      pendientes.delete(m.id);
    }
  });
  function pedirAAnime(type, extra = {}, timeoutMs = 12000) {
    if (!enCarcasa) return Promise.resolve({ ok: false, error: 'STANDALONE' });
    return new Promise((resolve) => {
      const id = ++peticionId;
      const t = setTimeout(() => {
        if (pendientes.delete(id)) resolve({ ok: false, error: 'TIMEOUT', ambiguo: type === 'anime-anadida' });
      }, timeoutMs);
      pendientes.set(id, (res) => { clearTimeout(t); resolve(res); });
      parent.postMessage({ source: 'anime-biblioteca', type, id, ...extra }, location.origin);
    });
  }
  const claveListaEsperada = () => {
    try {
      const c = JSON.parse(localStorage.getItem('config') || 'null');
      return c ? `${c.url || ''}|${c.hoja || ''}` : null;
    } catch (e) { return null; }
  };
  let promesaLista = null;
  function cargarMiLista() {
    if (promesaLista) return promesaLista;
    promesaLista = (async () => {
      const r = await pedirAAnime('anime-listas');
      if (r?.ok && Array.isArray(r.listas) && r.listas.length) {
        misListas = r.listas;
        miLista = (r.listas.find((l) => l.activa) || r.listas[0]).series || [];
        return true;
      }
      const r2 = await pedirAAnime('anime-lista');
      if (r2?.ok && Array.isArray(r2.lista)) {
        miLista = r2.lista;
        misListas = [{ id: '', name: 'Mi lista', activa: true, total: r2.lista.filter((a) => !a.isGroup).length, series: r2.lista }];
        return true;
      }
      try {
        const lista = validarListaCache(
          JSON.parse(localStorage.getItem('listaCache') || 'null'), claveListaEsperada());
        if (lista) { miLista = lista; return true; }
      } catch (e) {}
      return false;
    })().finally(() => { promesaLista = null; });
    return promesaLista;
  }
  const enMiLista = (m) => enListaKeys.has(claveMedia(m))
    || buscarEnListas(m, misListas).length > 0 || esDuplicado(m, miLista);
  const enTodasLasListas = (m) => misListas.length > 0
    && buscarEnListas(m, misListas).length >= misListas.length;

  // --- Pintar tarjetas ---
  const porId = new Map();
  function estadoBoton(m) {
    const nombre = nombreVisible(m, misListas);
    if (anadiendo.has(claveMedia(m))) {
      return { icono: '…', clase: 'cargando', deshabilitado: true, etiqueta: `Añadiendo ${nombre}…` };
    }
    if (ambiguos.has(claveMedia(m))) {
      return { icono: '?', clase: 'ambiguo', deshabilitado: true, etiqueta: `Sin confirmar si ${nombre} se añadió: revisa Anime` };
    }
    if (enTodasLasListas(m) || (enMiLista(m) && misListas.length <= 1)) {
      const donde = buscarEnListas(m, misListas).map(({ lista }) => lista.name).join(', ');
      return { icono: '✓', clase: 'en-lista', deshabilitado: true, etiqueta: `En tu lista${donde ? ' (' + donde + ')' : ''}: ${nombre}` };
    }
    if (enMiLista(m)) {
      const donde = buscarEnListas(m, misListas).map(({ lista }) => lista.name).join(', ');
      return { icono: '✓', clase: 'en-lista', deshabilitado: false, etiqueta: `Ya está en ${donde}. Añadir ${nombre} a otra lista` };
    }
    return { icono: '+', clase: '', deshabilitado: false, etiqueta: `Añadir ${nombre} a mi lista` };
  }
  function tarjeta(m, porque = '') {
    const t = nombreVisible(m, misListas);
    const secundario = m.title?.english && norm(m.title.english) !== norm(t) ? m.title.english : '';
    const nota = m.averageScore ? (m.averageScore / 10).toFixed(1) : '';
    const fecha = m.season ? `${TEMP_ES[m.season] || ''} ${m.seasonYear || ''}`.trim()
      : m.startDate?.year ? String(m.startDate.year) : '';
    const meta = [etiquetaTipo(m), FORMATOS_ES[m.format] || '', fecha].filter(Boolean).join(' · ');
    const b = estadoBoton(m);
    const portada = /^https:\/\/s4\.anilist\.co\//.test(m.coverImage?.large || '')
      ? m.coverImage.large : '';
    return `<article class="tarjeta">
      <div class="portada">${portada ? `<img src="${esc(portada)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
      ${m.type === 'MANGA' ? `<span class="tipo-badge">${esc(etiquetaTipo(m))}</span>` : ''}
      ${nota ? `<span class="nota">${nota}</span>` : ''}</div>
      <div class="info"><h3 class="titulo">${esc(t)}</h3>
      ${secundario ? `<div class="meta titulo-sec">${esc(secundario)}</div>` : ''}
      <div class="meta">${esc(meta)}</div>
      <div class="meta">${esc(generosEsDeMedia(m).slice(0, 3).join(', '))}</div>
      ${porque ? `<div class="porque">${esc(porque)}</div>` : ''}
      <div class="acciones-tarjeta">
      <button type="button" class="anadir ${b.clase}" data-key="${claveMedia(m)}" data-id="${m.id}"
        ${b.deshabilitado ? 'disabled' : ''} ${!enCarcasa && !b.deshabilitado ? 'aria-disabled="true"' : ''}
        aria-label="${esc(b.etiqueta)}" title="${esc(b.etiqueta)}"><span aria-hidden="true">${esc(b.icono)}</span></button>
      ${menuActivo() ? `<button type="button" class="menu-btn" data-key="${claveMedia(m)}"
        aria-haspopup="menu" aria-label="Más acciones: ${esc(t)}">⋯</button>` : ''}
      </div>
      </div></article>`;
  }
  const pasaFiltros = (m) => (tipoFiltro === 'TODO' || m.type === tipoFiltro)
    && (!generoFiltro || generosDeMedia(m).includes(generoFiltro));
  function pintarSeccion(id, lista, porqueFn) {
    const filtrada = (lista || []).filter((m) => esMediaValida(m) && pasaFiltros(m));
    filtrada.forEach((m) => porId.set(claveMedia(m), m));
    $(id).innerHTML = filtrada.length
      ? filtrada.map((m) => tarjeta(m, porqueFn ? porqueFn(m) : '')).join('')
      : '<p class="vacio">Nada por aquí con esos filtros.</p>';
    document.querySelector(`[data-sec="${id}"]`)
      ?.toggleAttribute('hidden', !filtrada.length || !seccionVisible(id));
  }
  function pintarGeneros() {
    const generos = new Set();
    Object.values(datos || {}).flat().forEach((m) => generosDeMedia(m).forEach((g) => generos.add(g)));
    if (ultimosResultados) ultimosResultados.forEach((m) => generosDeMedia(m).forEach((g) => generos.add(g)));
    const sel = $('genero');
    const ordenados = [...generos].sort((a, b) => GENERO_ES[a].localeCompare(GENERO_ES[b], 'es'));
    sel.innerHTML = '<option value="">Todos</option>' + ordenados
      .map((g) => `<option value="${esc(g)}">${esc(GENERO_ES[g])}</option>`).join('');
    sel.value = generos.has(generoFiltro) ? generoFiltro : '';
    generoFiltro = sel.value;
  }
  function recomendaciones() {
    if (!datos || !miLista.length) return [];
    const peso = new Map(); const ejemplo = new Map();
    for (const a of miLista) {
      if (a.isGroup) continue;
      const nota = parseFloat(String(a.score || '').replace(',', '.'));
      const w = Number.isFinite(nota) ? Math.max(0, nota - 5)
        : a.status === '✔' ? 2 : a.status === '-' ? 1 : a.status === '@' ? 0.5 : 0;
      if (!w) continue;
      String(a.genre || '').split(',').forEach((g) => {
        const canonico = generoCanonico(g);
        if (!canonico) return;
        peso.set(canonico, (peso.get(canonico) || 0) + w);
        if (!ejemplo.has(canonico) && Number.isFinite(nota) && nota >= 8) ejemplo.set(canonico, a.title);
      });
    }
    if (!peso.size) return [];
    const pool = [...(datos.temporada || []), ...(datos.tendenciasAnime || []), ...(datos.tendenciasManga || [])];
    const vistos = new Set();
    return pool.filter((m) => esMediaValida(m) && !vistos.has(claveMedia(m)) && vistos.add(claveMedia(m)) && !enMiLista(m))
      .map((m) => {
        const comunes = generosDeMedia(m).filter((g) => peso.has(g));
        const puntos = comunes.reduce((s, g) => s + peso.get(g), 0) + (m.averageScore || 0) / 25;
        const g = comunes.sort((a, b) => peso.get(b) - peso.get(a))[0];
        const porque = g ? (ejemplo.has(g)
          ? `Porque te gustó «${ejemplo.get(g)}» (${GENERO_ES[g]})`
          : `Por tu gusto por ${GENERO_ES[g].toLowerCase()}`) : '';
        return { m, puntos, comunes, porque };
      })
      // Exige género común de verdad: la nota sola no recomienda nada.
      .filter((x) => x.comunes.length > 0)
      .sort((a, b) => b.puntos - a.puntos).slice(0, 12);
  }
  function pintarBusqueda() {
    if (ultimosResultados === null) return;
    const sec = $('sec-busqueda');
    sec.hidden = false;
    $('contenido').prepend(sec); // resultados arriba mientras se busca
    pintarSeccion('busqueda', ultimosResultados);
    sec.hidden = false; // pintarSeccion no manda sobre la búsqueda
  }
  function pintarTodo() {
    if (!datos) return;
    porId.clear();
    pintarGeneros();
    pintarSeccion('temporada', datos.temporada);
    pintarSeccion('proxima', datos.proxima);
    pintarSeccion('tendenciasAnime', datos.tendenciasAnime);
    pintarSeccion('tendenciasManga', datos.tendenciasManga);
    const recs = recomendaciones().filter(({ m }) => pasaFiltros(m));
    $('sec-para-ti').hidden = !recs.length || !seccionVisible('paraTi');
    recs.forEach(({ m }) => porId.set(claveMedia(m), m));
    $('paraTi').innerHTML = recs.map(({ m, porque }) => tarjeta(m, porque)).join('');
    pintarBusqueda();
  }
  // Todas las tarjetas de la misma obra (puede salir en varias secciones).
  function actualizarBotones(m) {
    const b = estadoBoton(m);
    document.querySelectorAll(`.anadir[data-key="${claveMedia(m)}"]`).forEach((btn) => {
      btn.disabled = b.deshabilitado;
      btn.className = 'anadir ' + b.clase;
      btn.innerHTML = `<span aria-hidden="true">${esc(b.icono)}</span>`;
      btn.setAttribute('aria-label', b.etiqueta);
      btn.title = b.etiqueta;
      if (!enCarcasa && !b.deshabilitado) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
    });
  }

  // --- Calendario de próximos capítulos ---
  let promesaCalendario = null;
  function cargarCalendario() {
    if (promesaCalendario) return promesaCalendario;
    promesaCalendario = (async () => {
      await cargarMiLista();
      if (datos) pintarTodo(); // recomendaciones ya con tu lista cargada
      // Primero «Viendo», después «Por ver»; corte a 40 avisado, no silencioso.
      const todasSeries = misListas.length
        ? [...new Map(misListas.flatMap((l) => l.series || [])
            .filter((a) => a && !a.isGroup)
            .map((a) => [norm(a.title), a])).values()]
        : miLista;
      const siguiendo = todasSeries.filter((a) => !a.isGroup && (a.status === '-' || a.status === '@'))
        .sort((a, b) => (a.status === '-' ? 0 : 1) - (b.status === '-' ? 0 : 1));
      const nota = $('calendarioNota');
      if (siguiendo.length > 40) {
        nota.hidden = false;
        nota.textContent = `Tienes ${siguiendo.length} series en «Viendo»/«Por ver»: se revisan las 40 primeras (primero las de «Viendo»).`;
      } else nota.hidden = true;
      const revisar = siguiendo.slice(0, 40);
      if (!revisar.length) {
        $('calendario').innerHTML = '<p class="vacio">Cuando tengas series en «Viendo» o «Por ver» en Anime, aquí verás cuándo sale su próximo capítulo.</p>';
        return;
      }
      try {
        const encontrados = [];
        for (let i = 0; i < revisar.length; i += 10) {
          const lote = revisar.slice(i, i + 10);
          const variables = {};
          const declaraciones = [];
          const alias = lote.map((a, j) => {
            const id = idAniListDeUrl(a.url);
            if (id) return `s${j}: Media(id: ${id}, type: ANIME, isAdult: false) { ${CAMPOS} }`;
            variables['q' + j] = a.title;
            declaraciones.push(`$q${j}: String`);
            return `s${j}: Page(perPage: 5) { media(search: $q${j}, type: ANIME, isAdult: false, format_in: ${FORMATOS_ANIME}, sort: SEARCH_MATCH) { ${CAMPOS} } }`;
          }).join('\n');
          const cabecera = declaraciones.length ? `query (${declaraciones.join(', ')})` : 'query';
          const d = await anilist(`${cabecera} { ${alias} }`, variables);
          lote.forEach((a, j) => {
            const bruto = d?.['s' + j];
            const candidatos = Array.isArray(bruto?.media) ? bruto.media
              : bruto && typeof bruto === 'object' ? [bruto] : [];
            let mejor = null;
            for (const m of candidatos) {
              if (!esMediaValida(m) || m.type !== 'ANIME' || !m.nextAiringEpisode?.airingAt) continue;
              const idExacto = idAniListDeUrl(a.url) === m.id;
              const parecido = idExacto ? 1
                : Math.max(...[m.title?.romaji, m.title?.english, m.title?.native,
                    ...(Array.isArray(m.synonyms) ? m.synonyms : [])]
                  .map((t) => coincidenciaTitulo(a.title, t)));
              // Sin coincidencia clara no se inventa un capítulo de otra serie.
              if (parecido < 0.8) continue;
              if (!mejor || parecido > mejor.parecido) mejor = { serie: a, media: m, parecido };
            }
            if (mejor) encontrados.push(mejor);
          });
        }
        pintarCalendario(encontrados);
        try {
          localStorage.setItem(CACHE_CALENDARIO, JSON.stringify({
            ts: Date.now(),
            items: encontrados.map(({ serie, media }) => ({
              titulo: serie.title, episodio: media.nextAiringEpisode.episode,
              airingAt: media.nextAiringEpisode.airingAt,
              portada: media.coverImage?.medium || media.coverImage?.large || '',
            })),
          }));
        } catch (e) {}
      } catch (e) {
        try {
          const c = JSON.parse(localStorage.getItem(CACHE_CALENDARIO) || 'null');
          const items = Array.isArray(c?.items) ? c.items.filter((it) => it
            && typeof it.titulo === 'string' && Number.isFinite(it.airingAt)
            && Number.isFinite(it.episodio) && tsValido(c.ts, Date.now(), 30 * 24 * 3600 * 1000)) : [];
          if (items.length) {
            pintarCalendario(items.map((it) => ({
              serie: { title: it.titulo },
              media: {
                coverImage: { medium: /^https:\/\/s4\.anilist\.co\//.test(it.portada || '') ? it.portada : '' },
                nextAiringEpisode: { episode: it.episodio, airingAt: it.airingAt },
              },
            })));
            estado('Calendario guardado el ' + fechaCorta(c.ts) + ' (sin conexión con AniList).');
            return;
          }
        } catch (err) {}
        $('calendario').innerHTML = '<p class="vacio">No se pudo cargar el calendario. Pulsa ⟳ para reintentar.</p>';
      }
    })().finally(() => { promesaCalendario = null; });
    return promesaCalendario;
  }
  function pintarCalendario(items) {
    const ahora = Date.now();
    const ordenados = items
      .map(({ serie, media }) => ({ serie, media, cuando: media.nextAiringEpisode.airingAt * 1000 }))
      .filter((x) => x.cuando > ahora - 3600 * 1000)
      .sort((a, b) => a.cuando - b.cuando);
    if (!ordenados.length) {
      $('calendario').innerHTML = '<p class="vacio">Ninguna de tus series tiene próximo capítulo anunciado en AniList.</p>';
      return;
    }
    let html = '', diaAnterior = '';
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    for (const { serie, media, cuando } of ordenados) {
      const f = new Date(cuando);
      const dia = f.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
      if (dia !== diaAnterior) { html += `<div class="dia">${esc(dia)}</div>`; diaAnterior = dia; }
      const difDias = Math.round((new Date(f).setHours(0, 0, 0, 0) - hoy) / 86400000);
      const etiqueta = difDias <= 0 ? 'Hoy' : difDias === 1 ? 'Mañana' : `En ${difDias} días`;
      const horas = Math.max(0, Math.round((cuando - ahora) / 3600000));
      const cuenta = horas < 1 ? 'en menos de 1 h' : horas < 48 ? `en ${horas} h` : `en ${Math.round(horas / 24)} días`;
      const hora = f.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      const portada = media.coverImage?.medium || media.coverImage?.large || '';
      html += `<div class="cap">${/^https:\/\/s4\.anilist\.co\//.test(portada)
        ? `<img src="${esc(portada)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
        <div class="que"><b>${esc(serie.title)}</b><span>Capítulo ${esc(media.nextAiringEpisode.episode)}</span></div>
        <div class="cuando"><b>${etiqueta} · ${hora}</b><span>${cuenta}</span></div></div>`;
    }
    $('calendario').innerHTML = html;
  }

  // --- Buscador y filtros ---
  let buscarTimer = 0;
  let buscarSeq = 0;
  let buscarCtrl = null;
  $('buscador').addEventListener('input', (e) => {
    clearTimeout(buscarTimer);
    const q = e.target.value.trim();
    buscarSeq++;
    buscarCtrl?.abort();
    if (q.length < 2) {
      ultimosResultados = null;
      $('sec-busqueda').hidden = true;
      return;
    }
    const seq = buscarSeq;
    buscarTimer = setTimeout(async () => {
      buscarCtrl = new AbortController();
      estado('Buscando en AniList…');
      try {
        const d = await anilist(`query ($q: String) {
          Page(perPage: 24) { media(search: $q, isAdult: false, format_in: [TV, TV_SHORT, MOVIE, OVA, ONA, SPECIAL, MANGA, NOVEL, ONE_SHOT], sort: SEARCH_MATCH) { ${CAMPOS} } } }`,
        { q }, { signal: buscarCtrl.signal });
        if (seq !== buscarSeq) return; // respuesta vieja: no repintar
        ultimosResultados = (d.Page?.media || []).filter(esMediaValida);
        estado(ultimosResultados.length ? '' : 'Sin resultados en AniList para «' + q + '».');
        pintarGeneros();
        pintarBusqueda();
      } catch (err) {
        if (seq !== buscarSeq || err?.name === 'AbortError') return;
        estado('');
        toast('No se pudo buscar en AniList');
      }
    }, 400);
  });
  document.querySelectorAll('#filtros .chip').forEach((c) =>
    c.addEventListener('click', () => {
      document.querySelectorAll('#filtros .chip').forEach((x) => {
        const activo = x === c;
        x.classList.toggle('activo', activo);
        x.setAttribute('aria-pressed', String(activo));
      });
      tipoFiltro = c.dataset.tipo;
      pintarTodo(); // también repinta los resultados de búsqueda
    }));
  document.querySelectorAll('#menuVista [data-vista]').forEach((b) =>
    b.addEventListener('click', () => {
      vistaDesc = b.dataset.vista;
      // Persiste en la personalización compartida (sobrevive a recargar
      // y se exporta con el resto de ajustes).
      if (PrefsDesc && prefsDesc) {
        const nuevas = PrefsDesc.leer();
        nuevas.descubrir.vista = vistaDesc;
        prefsDesc = PrefsDesc.guardar(nuevas);
        prefsDescJson = JSON.stringify(prefsDesc);
      }
      aplicarVista();
      document.getElementById('contenido')?.scrollIntoView({ block: 'start' });
    }));
  $('menuVista').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const botones = [...document.querySelectorAll('#menuVista [data-vista]')];
    const i = botones.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    botones[(i + (e.key === 'ArrowRight' ? 1 : -1) + botones.length) % botones.length].focus();
  });
  $('genero').addEventListener('change', (e) => { generoFiltro = e.target.value; pintarTodo(); });
  $('btnActualizar').addEventListener('click', async () => {
    const btn = $('btnActualizar');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    try { await Promise.allSettled([cargarDescubrir(true), cargarCalendario()]); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  });

  // --- Añadir a mi lista (botón de la tarjeta y menú contextual) ---
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.anadir');
    if (!b || b.disabled) return;
    const m = porId.get(b.dataset.key);
    if (m) anadirMedia(m);
  });
  const CLAVE_ULTIMA_LISTA = 'descubrirUltimaLista';
  function ultimaListaPara(tipo) {
    try { return JSON.parse(localStorage.getItem(CLAVE_ULTIMA_LISTA) || '{}')[tipo] || ''; }
    catch (e) { return ''; }
  }
  function guardarUltimaLista(tipo, listaId) {
    try {
      const o = JSON.parse(localStorage.getItem(CLAVE_ULTIMA_LISTA) || '{}');
      o[tipo] = listaId;
      localStorage.setItem(CLAVE_ULTIMA_LISTA, JSON.stringify(o));
    } catch (e) {}
  }
  // Selector de lista destino: con varias listas deja elegir (la última
  // usada para ese tipo viene preseleccionada); con una sola añade directo.
  function elegirLista(m) {
    return new Promise((resolve) => {
      if (misListas.length <= 1) { resolve(misListas[0] || null); return; }
      const dlg = $('selectorLista');
      const donde = buscarEnListas(m, misListas);
      const ultimaId = ultimaListaPara(m.type);
      const preseleccionada = listaPreseleccionada(misListas, ultimaId, m.type);
      $('selectorObra').textContent = `«${nombreVisible(m, misListas)}» (${etiquetaTipo(m)}) se añadirá como «Por ver».`;
      const caja = $('selectorListas');
      caja.textContent = '';
      let resuelto = false;
      const terminar = (lista) => {
        if (resuelto) return;
        resuelto = true;
        if (dlg.open) dlg.close();
        resolve(lista);
      };
      for (const lista of misListas) {
        const yaEsta = donde.some(({ lista: l }) => l.id === lista.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'selector-opcion' + (lista.id === preseleccionada?.id ? ' preseleccionada' : '');
        b.disabled = yaEsta;
        const nombre = document.createElement('span');
        nombre.className = 'selector-nombre';
        nombre.textContent = lista.name;
        const detalle = document.createElement('span');
        detalle.className = 'selector-detalle';
        detalle.textContent = yaEsta ? '✓ Ya está en esta lista'
          : `${lista.total ?? (lista.series || []).filter((a) => !a.isGroup).length} series${lista.activa ? ' · lista activa' : ''}${lista.id === ultimaId ? ' · última usada' : ''}`;
        b.append(nombre, detalle);
        b.addEventListener('click', () => terminar(lista));
        caja.append(b);
      }
      $('selectorCancelar').onclick = () => terminar(null);
      dlg.oncancel = () => terminar(null);
      dlg.onclick = (e) => { if (e.target === dlg) terminar(null); };
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
      caja.querySelector('.preseleccionada:not(:disabled), button:not(:disabled)')?.focus();
    });
  }
  async function anadirMedia(m) {
    if (!m || anadiendo.has(claveMedia(m))) return;
    if (!enCarcasa) {
      toast('Abre Descubrir desde la app principal para añadir a tu lista.');
      return;
    }
    if (!misListas.length) await cargarMiLista();
    if (enTodasLasListas(m) || (enMiLista(m) && misListas.length <= 1)) {
      actualizarBotones(m);
      toast(`«${nombreVisible(m, misListas)}» ya está en tu lista`);
      return;
    }
    const destino = await elegirLista(m);
    if (!destino) return; // cancelar no añade nada
    if (buscarEnListas(m, [destino]).length) {
      toast(`Ya está en «${destino.name}»`);
      actualizarBotones(m);
      return;
    }
    anadiendo.add(claveMedia(m));
    actualizarBotones(m); // feedback inmediato en todas sus tarjetas
    const serie = {
      title: tituloDe(m), // romaji, como lo guarda AnimeAV1
      url: m.siteUrl || '',
      status: '@',
      genre: generosParaGuardar(m),
      score: '',
      cover: m.coverImage?.large || '',
      anilistId: m.id,
      tipo: m.type,
      format: m.format || '',
    };
    const r = await pedirAAnime('anime-anadida',
      { serie, listaId: destino.id || undefined }, 15000);
    anadiendo.delete(claveMedia(m));
    if (r?.ok) {
      enListaKeys.add(claveMedia(m));
      destino.series = destino.series || [];
      destino.series.push({ title: serie.title, url: serie.url, status: '@', genre: serie.genre, anilistId: m.id });
      destino.total = (destino.total || 0) + 1;
      if (destino.activa) miLista = destino.series;
      if (destino.id) guardarUltimaLista(m.type, destino.id);
      actualizarBotones(m);
      toast(`«${serie.title}» añadido a «${destino.name}» (Por ver)`);
    } else if (r?.error === 'YA_EXISTE') {
      destino.series = destino.series || [];
      if (!buscarEnListas(m, [destino]).length) {
        destino.series.push({ title: serie.title, url: serie.url, status: '@', genre: serie.genre, anilistId: m.id });
      }
      actualizarBotones(m);
      toast(`Ya estaba en «${destino.name}»`);
    } else if (r?.ambiguo) {
      toast('Sin confirmación de Anime; comprobando tus listas…');
      await cargarMiLista();
      if (buscarEnListas(m, misListas).length) {
        enListaKeys.add(claveMedia(m));
        toast(`«${serie.title}» sí se había añadido`);
      } else {
        ambiguos.add(claveMedia(m));
        toast('No se pudo confirmar si se añadió. Revisa tu lista en Anime antes de reintentarlo.');
      }
      actualizarBotones(m);
    } else {
      actualizarBotones(m);
      toast('No se pudo añadir: ' + (r?.error || 'error'));
    }
  }

  // --- Personalización aplicada a Descubrir ---
  function aplicarPrefsDescubrir() {
    if (!prefsDesc) return;
    const contenido = $('contenido');
    const creditos = contenido.querySelector('.creditos');
    // Orden y visibilidad de secciones (mover <section> no recarga nada).
    prefsDesc.descubrir.secciones.forEach(({ id, activa }) => {
      const sec = contenido.querySelector(`[data-sec="${id}"]`);
      if (!sec) return;
      contenido.insertBefore(sec, creditos);
      if (!activa || !vistaPermite(id)) sec.hidden = true;
      else if (id === 'calendario') sec.hidden = false;
      // paraTi y las de datos se desocultan al repintar si tienen contenido.
    });
    if (ultimosResultados === null) contenido.insertBefore($('sec-busqueda'), creditos);
    else contenido.prepend($('sec-busqueda'));
    // Acciones rápidas de cabecera: orden y visibilidad elegidos.
    const barra = $('accionesRapidas');
    prefsDesc.accionesRapidas.forEach(({ id, activa }) => {
      const b = barra.querySelector(`[data-accion="${id}"]`);
      if (b) { b.hidden = !activa; barra.append(b); }
    });
    if (datos) pintarTodo();
    cerrarMenuTarjeta();
  }
  let prefsDescJson = JSON.stringify(prefsDesc);
  PrefsDesc?.suscribir((nuevas) => {
    const json = JSON.stringify(nuevas);
    if (json === prefsDescJson) return; // storage + postMessage pueden duplicar
    prefsDescJson = json;
    prefsDesc = nuevas;
    vistaDesc = nuevas.descubrir?.vista || 'todo';
    aplicarPrefsDescubrir();
    aplicarVista();
  });
  const avisarCarcasa = (type, extra = {}) => {
    if (enCarcasa) parent.postMessage({ source: 'anime-biblioteca', type, ...extra }, location.origin);
  };
  $('btnPersonalizarDesc').addEventListener('click', () => {
    if (enCarcasa) avisarCarcasa('abrir-personalizacion');
    else toast('La personalización vive en la app principal (carcasa).');
  });
  $('btnIrAnime').addEventListener('click', () => avisarCarcasa('ir', { panel: 'anime' }));
  $('btnIrBiblioteca').addEventListener('click', () => avisarCarcasa('ir', { panel: 'biblioteca' }));

  // --- Menú contextual de tarjeta (⋯, clic derecho o pulsación larga) ---
  const menuTarjeta = $('menuTarjeta');
  let menuMedia = null;
  let menuOrigen = null;
  function cerrarMenuTarjeta(devolverFoco = false) {
    if (menuTarjeta.hidden) return;
    menuTarjeta.hidden = true;
    menuTarjeta.textContent = '';
    menuMedia = null;
    if (devolverFoco) menuOrigen?.focus();
    menuOrigen = null;
  }
  function abrirMenuTarjeta(m, x, y, origen) {
    if (!m || !menuActivo()) return;
    menuMedia = m;
    menuOrigen = origen || null;
    menuTarjeta.textContent = '';
    const b = estadoBoton(m);
    const acciones = [];
    if (prefsDesc.menus.anadir) {
      acciones.push({ texto: b.etiqueta, deshabilitada: b.deshabilitado, fn: () => anadirMedia(m) });
    }
    if (prefsDesc.menus.anilist && /^https:\/\/anilist\.co\/(anime|manga)\/\d+/.test(m.siteUrl || '')) {
      acciones.push({
        texto: 'Abrir en AniList ↗',
        fn: () => window.open(m.siteUrl, '_blank', 'noopener,noreferrer'),
      });
    }
    if (prefsDesc.menus.copiar) {
      acciones.push({
        texto: 'Copiar título',
        fn: async () => {
          try {
            await navigator.clipboard.writeText(tituloDe(m));
            toast('Título copiado');
          } catch (e) { toast('No se pudo copiar el título'); }
        },
      });
    }
    if (!acciones.length) return;
    acciones.forEach(({ texto, deshabilitada, fn }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.textContent = texto;
      btn.disabled = !!deshabilitada;
      btn.addEventListener('click', () => { cerrarMenuTarjeta(); fn(); });
      menuTarjeta.append(btn);
    });
    menuTarjeta.hidden = false;
    const ancho = menuTarjeta.offsetWidth;
    const alto = menuTarjeta.offsetHeight;
    menuTarjeta.style.left = Math.max(12, Math.min(x, innerWidth - ancho - 12)) + 'px';
    menuTarjeta.style.top = Math.max(12, Math.min(y, innerHeight - alto - 12)) + 'px';
    menuTarjeta.querySelector('button:not(:disabled)')?.focus();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-btn');
    if (b) {
      const r = b.getBoundingClientRect();
      abrirMenuTarjeta(porId.get(b.dataset.key), r.left, r.bottom + 6, b);
      return;
    }
    if (!menuTarjeta.hidden && !e.target.closest('#menuTarjeta')) cerrarMenuTarjeta();
  });
  document.addEventListener('contextmenu', (e) => {
    const tarjetaEl = e.target.closest('.tarjeta');
    if (!tarjetaEl || !menuActivo()) return;
    const clave = tarjetaEl.querySelector('.anadir')?.dataset.key;
    const m = clave ? porId.get(clave) : null;
    if (!m) return;
    e.preventDefault();
    abrirMenuTarjeta(m, e.clientX, e.clientY, tarjetaEl.querySelector('.menu-btn'));
  });
  menuTarjeta.addEventListener('keydown', (e) => {
    const botones = [...menuTarjeta.querySelectorAll('button:not(:disabled)')];
    const i = botones.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); cerrarMenuTarjeta(true); }
    else if (e.key === 'ArrowDown' && botones.length) {
      e.preventDefault(); botones[(i + 1) % botones.length].focus();
    } else if (e.key === 'ArrowUp' && botones.length) {
      e.preventDefault(); botones[(i - 1 + botones.length) % botones.length].focus();
    } else if (e.key === 'Tab') cerrarMenuTarjeta();
  });
  addEventListener('resize', () => cerrarMenuTarjeta());
  document.addEventListener('scroll', () => cerrarMenuTarjeta(), { passive: true, capture: true });

  // --- Datos de prueba (?mock=1, solo localhost) ---
  function mockAnilist(query, variables = {}) {
    const en = (h) => Math.floor(Date.now() / 1000) + h * 3600;
    const mk = (id, t, type, genres, score, horas, extra = {}) => ({
      id, type, format: type === 'MANGA' ? 'MANGA' : 'TV', countryOfOrigin: type === 'MANGA' ? 'KR' : 'JP',
      isAdult: false, season: 'WINTER', seasonYear: 2026,
      averageScore: score, popularity: 1000 - id, genres, tags: extra.tags || [],
      title: { romaji: t, english: extra.english || t, native: t }, synonyms: extra.synonyms || [],
      coverImage: { large: '', medium: '' }, startDate: { year: 2026, month: 1, day: 1 },
      nextAiringEpisode: horas ? { airingAt: en(horas), episode: 5 } : null,
      siteUrl: 'https://anilist.co/' + (type === 'MANGA' ? 'manga/' : 'anime/') + id,
    });
    if (query.includes('media(search: $q')) {
      return Promise.resolve({ Page: { media: [mk(7, 'Resultado de prueba', 'ANIME', ['Action'], 82)] } });
    }
    if (query.includes('Page(perPage: 5)') || query.includes('Media(id:')) {
      const out = {};
      for (const m of query.matchAll(/s(\d+): (Page|Media)/g)) {
        const j = m[1];
        const titulo = variables['q' + j] || 'Serie de prueba';
        const media = mk(100 + Number(j), titulo, 'ANIME', ['Action'], 80, Number(j) === 0 ? 3 : 30);
        out['s' + j] = m[2] === 'Page' ? { media: [media] } : media;
      }
      return Promise.resolve(out);
    }
    const anime = [mk(161645, 'Kusuriya no Hitorigoto', 'ANIME', ['Drama', 'Romance'], 87, 5,
      { english: 'The Apothecary Diaries', synonyms: ["The Pharmacist's Monologue"] }),
    mk(1, 'Serie de temporada', 'ANIME', ['Action', 'Fantasy'], 85, 0,
      { tags: [{ name: 'Isekai', rank: 80 }] }),
    mk(2, 'Otra serie', 'ANIME', ['Comedy'], 78)];
    const manga = [mk(3, 'Manhwa de prueba', 'MANGA', ['Action'], 88)];
    return Promise.resolve({
      temporada: { media: anime }, proxima: { media: [mk(4, 'Serie que viene', 'ANIME', ['Drama'], 0)] },
      tendenciasAnime: { media: anime }, tendenciasManga: { media: manga },
    });
  }

  aplicarPrefsDescubrir();
  aplicarVista();
  cargarDescubrir();
  cargarCalendario();
})();
