// Descubrir: últimas novedades por fuente (AnimeAV1, Manhwaweb y fuentes
// manuales con receta), reconocimiento contra tus listas y caché offline.
(() => {
  /*__PURE_START__*/
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD')
    .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  // Nombre principal como en AnimeAV1: romaji, no el título en inglés.
  const tituloDe = (m) => m?.title?.romaji || m?.title?.english || m?.title?.native || 'Sin título';
  const idAniListDeUrl = (url) => {
    const mm = String(url || '').match(/anilist\.co\/(?:anime|manga)\/(\d+)/i);
    return mm ? Number(mm[1]) : null;
  };
  // Normalización fuerte para casar títulos: además de acentos/signos,
  // variantes romaji habituales (ou/o, shi/si, chi/ti, tsu/tu, ji/zi,
  // wo/o, vocales largas). Se aplica igual a ambos lados.
  const normFuerte = (s) => norm(s).split(' ').filter(Boolean).map((t) => t
    .replace(/ou/g, 'o').replace(/uu/g, 'u').replace(/oo/g, 'o')
    .replace(/shi/g, 'si').replace(/chi/g, 'ti').replace(/tsu/g, 'tu')
    .replace(/ji/g, 'zi').replace(/^wo$/, 'o')
    .replace(/n(?=[bmp])/g, 'm')).join(' ');
  // Slug de un enlace guardado: en animeav1.com/media/<slug> el slug es el
  // romaji completo con guiones, aunque el título visible sea corto
  // («Chii Fuyo»). También sirve para otros sitios (manhwaweb, etc.).
  function slugDeUrl(url) {
    const crudo = String(url || '').trim();
    if (!crudo) return '';
    let ruta = crudo;
    try { ruta = new URL(crudo).pathname; } catch (e) { ruta = crudo.split(/[?#]/)[0]; }
    const partes = ruta.split('/').map((p) => {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    }).filter(Boolean);
    let slug = partes[partes.length - 1] || '';
    // Episodio/capítulo numérico al final (/media/<slug>/8): el slug es
    // el segmento anterior.
    if (/^\d+(?:[.,]\d+)?$/.test(slug) && partes.length > 1) {
      slug = partes[partes.length - 2];
    }
    // Segmentos genéricos de capítulo/episodio no son el título.
    if (/^(capitulo|cap|episodio|episode|ver|leer|watch|read)[-_]?\d*$/i.test(slug)
      && partes.length > 1) slug = partes[partes.length - 2];
    slug = slug.replace(/\.(html?|php)$/i, '')
      .replace(/[-_](capitulo|cap|episodio|episode)[-_]\d+.*$/i, '')
      .replace(/[-_]\d{6,}.*$/, '') // id numérico largo del sitio + capítulo
      .replace(/[-_]\d+$/, '');
    const texto = slug.replace(/[-_]+/g, ' ').trim();
    return texto.split(' ').filter(Boolean).length >= 2 ? texto : '';
  }
  // Todas las señales de una entrada de AnimeAV1: título visible, slug del
  // enlace (y del último capítulo) y cualquier otro campo de título/enlace.
  function senalesEntrada(a) {
    const out = [];
    if (!a || typeof a !== 'object') return out;
    for (const [clave, valor] of Object.entries(a)) {
      if (typeof valor !== 'string' || !valor.trim()) continue;
      if (/cover|portada|genre|genero|status|score/i.test(clave)) continue;
      if (/title|titulo|nombre|alias|sinonimo/i.test(clave)) out.push(valor);
      else if (/url|enlace|link/i.test(clave)) {
        const slug = slugDeUrl(valor);
        if (slug) out.push(slug);
      }
    }
    return [...new Set(out)];
  }
  const idsEntrada = (a) => {
    const ids = new Set();
    if (Number.isInteger(a?.anilistId)) ids.add(a.anilistId);
    for (const [clave, valor] of Object.entries(a || {})) {
      if (typeof valor === 'string' && /url|enlace|link/i.test(clave)) {
        const id = idAniListDeUrl(valor);
        if (id) ids.add(id);
      }
    }
    return ids;
  };
  // Base de franquicia: quita sufijos de temporada/parte/cour y romanos
  // finales («Kusuriya no Hitorigoto 3rd Season» -> «kusuriya no hitorigoto»).
  // No quita números que son parte del título («Mob Psycho 100»).
  function baseFranquicia(titulo) {
    let t = normFuerte(titulo);
    const antes = t;
    t = t.replace(/\s+(?:\d+(?:st|nd|rd|th)\s+)?(?:season|temporada)\s*\d*$/, '')
      .replace(/\s+(?:season|temporada)\s+\d+$/, '')
      // «One Punch Man 3 Part 2»: el número antes de Part es la temporada.
      .replace(/\s+\d+\s+(?:part|parte|cour)\s+\d+$/, '')
      .replace(/\s+(?:part|parte|cour)\s+\d+$/, '')
      .replace(/\s+(?:final\s+season|season\s+final)$/, '');
    // «Solo Leveling Season 2 -Arise from the Shadow-»: temporada con
    // subtítulo detrás.
    t = t.replace(/\s+(?:season|temporada)\s+\d+\s+.*$/, '');
    if (t === antes) {
      const m = t.match(/^(.*\S)\s+(ii|iii|iv|v|vi)$/);
      if (m && m[1].split(' ').length >= 2) t = m[1];
      // Número final de temporada («Frieren 2», «One Punch Man 3»): solo
      // 2-12 y con base de 2+ palabras, para no tocar «Mob Psycho 100».
      const n = t.match(/^(.*\S)\s+(\d{1,2})$/);
      if (n && Number(n[2]) >= 2 && Number(n[2]) <= 12
        && n[1].split(' ').length >= 2) t = n[1];
    }
    return t.trim();
  }
  const titulosDe = (m) => [m?.title?.romaji, m?.title?.english, m?.title?.native,
    ...(Array.isArray(m?.synonyms) ? m.synonyms : [])]
    .filter((t) => typeof t === 'string' && t.trim());
  // Relaciones AniList que son la misma franquicia (otra temporada).
  const RELACIONES_FRANQUICIA = new Set(['PREQUEL', 'SEQUEL', 'PARENT']);
  const relacionesDe = (m) => (Array.isArray(m?.relations?.edges) ? m.relations.edges : [])
    .filter((e) => e?.node && RELACIONES_FRANQUICIA.has(e.relationType))
    .map((e) => e.node);
  // Categoría de formato: el anime y el manga de la misma obra NO son la
  // misma entrada. «Kusuriya» manga/novela no debe salir ✓ por tener el
  // anime, ni al revés; se marca «Ya tienes el anime/el manga» y se deja
  // añadir el otro formato a su lista.
  function categoriaMedia(m) {
    if (m?.type === 'MANGA') return m.format === 'NOVEL' ? 'NOVELA' : 'MANGA';
    if (m?.type === 'ANIME') return 'ANIME';
    return null;
  }
  function categoriaEntrada(serie, lista) {
    const tipo = String(serie?.tipo || serie?.type || '').toUpperCase();
    const formato = String(serie?.format || serie?.formato || '').toUpperCase();
    if (tipo === 'MANGA' || formato === 'MANGA' || formato === 'ONE_SHOT') return 'MANGA';
    if (formato === 'NOVEL' || formato === 'NOVELA') return 'NOVELA';
    if (tipo === 'ANIME' || ['TV', 'TV_SHORT', 'MOVIE', 'OVA', 'ONA', 'SPECIAL'].includes(formato)) return 'ANIME';
    const generos = norm(serie?.genre || serie?.genero || '');
    if (/(^| )novela( |$)/.test(generos)) return 'NOVELA';
    if (/manga|manhwa|manhua/.test(generos)) return 'MANGA';
    const url = String(serie?.url || '');
    if (/anilist\.co\/manga\//i.test(url)) return 'MANGA';
    if (/manhwaweb\.com\//i.test(url)) return 'LECTURA';
    if (/anilist\.co\/anime\//i.test(url) || /animeav1\.com\//i.test(url)) return 'ANIME';
    const nombreLista = norm(lista?.name || '');
    if (/manga|manhwa|manhua|novela/.test(nombreLista) && !/anime/.test(nombreLista)) return 'LECTURA';
    if (/anime/.test(nombreLista) && !/manga|manhwa|novela/.test(nombreLista)) return 'ANIME';
    // Lista mixta sin etiqueta de formato: las entradas de lectura de
    // Unax llevan MANGA / MANWHA o NOVELA en géneros; sin eso, es anime.
    return 'ANIME';
  }
  const formatoCompatible = (m, serie, lista) => {
    const cm = categoriaMedia(m), ce = categoriaEntrada(serie, lista);
    if (!cm || !ce) return true;
    if (ce === 'LECTURA') return cm === 'MANGA' || cm === 'NOVELA';
    return cm === ce;
  };
  const nombreCategoria = (c) => ({ ANIME: 'el anime', MANGA: 'el manga', NOVELA: 'la novela', LECTURA: 'la versión de lectura' }[c] || 'otra versión');
  function distanciaEdicion(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
    for (let j = 1; j <= b.length; j++) {
      let prev = dp[0]; dp[0] = j;
      for (let i = 1; i <= a.length; i++) {
        const tmp = dp[i];
        dp[i] = Math.min(dp[i] + 1, dp[i - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[a.length];
  }
  // Índice de matching construido una vez por carga de listas: por ID, por
  // título/slug exacto normalizado y por base de franquicia.
  const PALABRAS_VACIAS = new Set(['wa','no','wo','o','ni','na','shi','si','ore','ga','to','de','mo','ya','kara','made','suru','naru','aru','iru']);
  const tokensSignificativos = (tokens) =>
    [...tokens].filter((x) => x.length >= 4 && !PALABRAS_VACIAS.has(x));
  function construirIndice(listas, alias = {}) {
    const porId = new Map(), porTitulo = new Map(), porBase = new Map(), porToken = new Map(), entradas = [];
    const mete = (mapa, clave, ref) => {
      if (!clave) return;
      if (!mapa.has(clave)) mapa.set(clave, []);
      mapa.get(clave).push(ref);
    };
    for (const lista of Array.isArray(listas) ? listas : []) {
      for (const serie of lista?.series || []) {
        if (!serie || serie.isGroup || typeof serie.title !== 'string') continue;
        // Señales normalizadas una sola vez: el respaldo difuso las
        // reutiliza sin recalcularlas por tarjeta (con 490 series y
        // distancia de edición por entrada, eso congelaba Descubrir
        // varios segundos al cambiar de fuente).
        const senalesNorm = senalesEntrada(serie).map((senal) => {
          const ns = normFuerte(senal);
          const tokens = new Set(ns.split(' ').filter(Boolean));
          return { ns, tokens, sig: new Set(tokensSignificativos(tokens)),
            compacto: ns.replace(/ /g, '') };
        }).filter((s) => s.ns);
        const ref = { lista, serie, senalesNorm };
        entradas.push(ref);
        idsEntrada(serie).forEach((id) => mete(porId, id, ref));
        const tokensVistos = new Set();
        for (const { ns, tokens } of senalesNorm) {
          mete(porTitulo, ns, ref);
          const base = baseFranquicia(ns);
          if (base) mete(porBase, base, ref);
          for (const t of tokens) {
            if (t.length >= 3 && !PALABRAS_VACIAS.has(t) && !tokensVistos.has(t)) {
              tokensVistos.add(t);
              mete(porToken, t, ref);
            }
          }
        }
      }
    }
    return { porId, porTitulo, porBase, porToken, entradas, alias: alias || {}, cache: new Map() };
  }
  const claveAlias = (m) => (m?.type || '') + ':' + (m?.id ?? '');
  // Reconocimiento completo: exacta = esa obra está; franquicia = tiene otra
  // temporada de la misma serie. Devuelve referencias {lista, serie, via}.
  function reconocerEnIndice(m, indice) {
    const vacio = { exacta: [], franquicia: [], otroFormato: [] };
    if (!m || !indice) return vacio;
    // Caché por obra dentro del índice: una tarjeta pide el
    // reconocimiento varias veces (título, botón, menú) y no debe
    // recalcularlo. El índice se reconstruye si cambian listas/alias.
    const claveCache = (m.type || '') + ':' + (m.id ?? '') + ':'
      + titulosDe(m).map(normFuerte).join('|');
    if (indice.cache?.has(claveCache)) return indice.cache.get(claveCache);
    const resultado = reconocerSinCache(m, indice);
    indice.cache?.set(claveCache, resultado);
    return resultado;
  }
  function reconocerSinCache(m, indice) {
    const exacta = new Map(), franquicia = new Map(), otroFormato = new Map();
    const claveRef = (r) => (r.lista?.id || '') + '|' + normFuerte(r.serie.title)
      + '|' + String(r.serie.url || '');
    // Lo que casa por título pero es otro formato (tiene el anime, la
    // tarjeta es el manga) no es exacta: va a otroFormato.
    const anade = (mapa, refs, via, forzar = false) => (refs || []).forEach((r) => {
      const destino = !forzar && !formatoCompatible(m, r.serie, r.lista) ? otroFormato : mapa;
      if (!destino.has(claveRef(r))) destino.set(claveRef(r), { ...r, via });
    });
    // 1) Vínculo manual guardado (manda aunque sea otro formato: lo eligió él).
    const alias = indice.alias[claveAlias(m)];
    if (alias) {
      const ref = indice.entradas.find((r) =>
        (alias.listaId ? r.lista?.id === alias.listaId : true)
        && normFuerte(r.serie.title) === normFuerte(alias.titulo || ''));
      if (ref) anade(exacta, [ref], 'vinculo', true);
    }
    // 2) ID de AniList (campo o enlace) y títulos/slugs exactos.
    anade(exacta, indice.porId.get(m.id), 'id');
    const titulosMedia = titulosDe(m);
    for (const t of titulosMedia) anade(exacta, indice.porTitulo.get(normFuerte(t)), 'titulo');
    // 3) Franquicia: relaciones AniList y base sin sufijo de temporada.
    for (const rel of relacionesDe(m)) {
      anade(franquicia, indice.porId.get(rel.id), 'relacion');
      for (const t of titulosDe(rel)) {
        anade(franquicia, indice.porTitulo.get(normFuerte(t)), 'relacion');
      }
    }
    for (const t of [...titulosMedia, ...relacionesDe(m).flatMap(titulosDe)]) {
      const base = baseFranquicia(t);
      if (base && base !== normFuerte(t)) anade(franquicia, indice.porBase.get(base), 'temporada');
    }
    // 4) Respaldo difuso con umbral alto: tokens contenidos o edición
    //    cercana, solo si hay un único candidato claro.
    if (!exacta.size) {
      const candidatos = [];
      const titulosNorm = titulosMedia.map(normFuerte);
      const datosMedia = titulosNorm.map((nt) => {
        const tokens = new Set(nt.split(' ').filter(Boolean));
        return { nt, tokens, sig: tokensSignificativos(tokens), compacto: nt.replace(/ /g, '') };
      });
      // Solo candidatas que comparten algún token con la obra: recorrer
      // las 490 entradas con distancia de edición por tarjeta era la
      // congelación de ~5 s al cambiar de fuente.
      const candidatas = new Set();
      if (indice.porToken) {
        for (const { tokens } of datosMedia) {
          for (const t of tokens) {
            if (t.length >= 3 && !PALABRAS_VACIAS.has(t)) {
              (indice.porToken.get(t) || []).forEach((r) => candidatas.add(r));
            }
          }
        }
      } else {
        indice.entradas.forEach((r) => candidatas.add(r));
      }
      for (const ref of candidatas) {
        let mejor = 0;
        const senales = ref.senalesNorm || senalesEntrada(ref.serie).map((senal) => {
          const ns = normFuerte(senal);
          const tokens = new Set(ns.split(' ').filter(Boolean));
          return { ns, tokens, sig: new Set(tokensSignificativos(tokens)), compacto: ns.replace(/ /g, '') };
        });
        for (const { ns, tokens: ta, sig: sigEntrada, compacto: ca } of senales) {
          for (const { nt, tokens: tb, sig: sigMedia, compacto: cb } of datosMedia) {
            // Otra temporada/película de la misma franquicia nunca es
            // exacta por parecido, en ninguna dirección.
            if (nt !== ns && (baseFranquicia(nt) === ns
              || baseFranquicia(ns) === nt)) continue;
            const comunes = [...ta].filter((x) => tb.has(x)).length;
            const jaccard = comunes / new Set([...ta, ...tb]).size;
            // Contenido de tokens solo es exacto si lo que sobra son
            // palabras vacías; si sobran palabras con significado
            // («One Piece» vs «One Piece Film Red») es otra obra.
            const sobran = [...ta, ...tb].filter((x) => !(ta.has(x) && tb.has(x)));
            const contenido = comunes === Math.min(ta.size, tb.size)
              && Math.min(ta.size, tb.size) >= 2
              && sobran.every((x) => PALABRAS_VACIAS.has(x) || x.length <= 2)
              ? 0.9 : 0;
            // Distancia de edición solo si las longitudes ya se parecen
            // (con umbral 0,88 no puede casar si difieren más del 12 %).
            const edicion = Math.min(ca.length, cb.length) >= 6
              && Math.abs(ca.length - cb.length) <= Math.max(ca.length, cb.length) * 0.12
              ? 1 - distanciaEdicion(ca, cb) / Math.max(ca.length, cb.length) : 0;
            const compartidos = sigMedia.filter((x) => sigEntrada.has(x));
            const porTokens = sigMedia.length >= 4 && compartidos.length >= 4
              && compartidos.length / sigMedia.length >= 0.6
              && sigMedia.slice(0, 3).every((x) => sigEntrada.has(x)) ? 0.92 : 0;
            mejor = Math.max(mejor, jaccard, contenido, porTokens, edicion >= 0.88 ? edicion : 0);
            if (mejor >= 0.92) break;
          }
          if (mejor >= 0.92) break;
        }
        if (mejor >= 0.88) candidatos.push({ ref, mejor });
      }
      candidatos.sort((a, b) => b.mejor - a.mejor);
      if (candidatos.length === 1
        || (candidatos.length > 1 && candidatos[0].mejor - candidatos[1].mejor >= 0.08)) {
        anade(exacta, [candidatos[0].ref], 'parecido');
      }
    }
    // Lo exacto manda: una entrada exacta no se repite como franquicia
    // ni como otro formato.
    for (const k of exacta.keys()) { franquicia.delete(k); otroFormato.delete(k); }
    return {
      exacta: [...exacta.values()],
      franquicia: [...franquicia.values()],
      otroFormato: [...otroFormato.values()],
    };
  }
  function reconocerEnListas(m, listas, alias = {}) {
    return reconocerEnIndice(m, construirIndice(listas, alias));
  }
  // ¿En qué listas está ya esta obra exacta? (compatibilidad v1.2.0)
  function buscarEnListas(m, listas, alias = {}) {
    return reconocerEnListas(m, listas, alias).exacta;
  }
  // Nombre tal como lo tiene Unax en AnimeAV1 si ya la tiene; si no, romaji.
  function nombreVisible(m, listas, alias = {}) {
    return buscarEnListas(m, listas, alias)[0]?.serie?.title || tituloDe(m);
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
  // Duplicado exacto en una lista suelta (matching reforzado).
  function esDuplicado(m, lista, alias = {}) {
    if (!m || !Array.isArray(lista)) return false;
    return reconocerEnListas(m, [{ id: '', name: '', series: lista }], alias).exacta.length > 0;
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
  // Reintento ante 429 acotado: segundos a esperar o null si ya no se
  // reintenta (nunca carga infinita). Retry-After se respeta con techo.
  function planReintento429(retryAfterSeg, intento, maxReintentos = 2, esperaMaxSeg = 15) {
    if (intento >= maxReintentos) return null;
    const pedido = Number(retryAfterSeg);
    const base = Number.isFinite(pedido) && pedido > 0 ? pedido : 5 * (intento + 1);
    return Math.min(esperaMaxSeg, Math.max(1, Math.ceil(base)));
  }
  // Caché de reconocimiento (type:id -> {titulo, estado, base, ts}): al
  // recargar, las tarjetas ya reconocidas no salen con + ni con el nombre
  // largo mientras la lista termina de cargar.
  function validarCacheReconocidos(guardado, ahora = Date.now()) {
    if (!guardado || typeof guardado !== 'object' || Array.isArray(guardado)) return {};
    const out = {};
    for (const [clave, v] of Object.entries(guardado)) {
      if (!/^(ANIME|MANGA):\d+$/.test(clave) || !v || typeof v !== 'object') continue;
      if (!['exacta', 'franquicia', 'otro'].includes(v.estado)) continue;
      if (typeof v.titulo !== 'string' || !v.titulo.trim()) continue;
      if (!tsValido(v.ts, ahora, 90 * 24 * 3600 * 1000)) continue;
      out[clave] = { titulo: v.titulo, estado: v.estado, base: String(v.base || ''), ts: v.ts };
    }
    return out;
  }

  // --- Fuentes de novedades (AnimeAV1, Manhwaweb y manuales) ---
  const TIPOS_FUENTE = ['ANIME', 'MANGA', 'MANHWA', 'NOVELA'];
  function urlFuenteValida(u) {
    try {
      const x = new URL(String(u || '').trim());
      return (x.protocol === 'https:' || x.protocol === 'http:')
        && !x.username && !x.password && !!x.hostname ? x.href : '';
    } catch (e) { return ''; }
  }
  function validarFuente(f) {
    if (!f || typeof f !== 'object') return null;
    const nombre = String(f.nombre || '').trim().slice(0, 60);
    const url = urlFuenteValida(f.url);
    if (!nombre || !url) return null;
    const tipo = TIPOS_FUENTE.includes(f.tipo) ? f.tipo : 'ANIME';
    const receta = {};
    for (const k of ['item', 'titulo', 'enlace', 'portada', 'capitulo', 'cuando', 'siguiente']) {
      const v = String(f.receta?.[k] || '').trim().slice(0, 200);
      if (v) receta[k] = v;
    }
    return {
      id: String(f.id || '').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'fuente',
      nombre, url, tipo, receta, manual: f.manual !== false,
    };
  }
  const hashTexto = (s) => {
    let h = 5381;
    for (const c of String(s || '')) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    return h || 1;
  };
  function extraerCapitulo(texto, url = '') {
    const t = String(texto || '');
    const m = t.match(/(?:episodio|cap[ií]tulo|cap\.?|episode|chapter)\s*(\d+(?:[.,]\d+)?)/i)
      || String(url).match(/\/(\d+(?:[.,]\d+)?)\/?(?:[?#].*)?$/)
      || String(url).match(/[-_](\d+(?:[.,]\d+)?)(?:_\d+)?\/?(?:[?#].*)?$/);
    return m ? m[1].replace(',', '.') : '';
  }
  function tituloDesdeSlug(url) {
    const slug = slugDeUrl(url);
    return slug ? slug.replace(/\b\w/g, (c) => c.toUpperCase()) : '';
  }
  // Portada vertical de AnimeAV1: en novedades cada tarjeta lleva la
  // miniatura apaisada del episodio (cdn.animeav1.com/thumbnails/<id>.jpg,
  // alt «backdrop») y recortarla en la tarjeta 2/3 descuadraba caras y
  // cabezas. La portada vertical de la ficha es el mismo id en
  // /covers/<id>.jpg (comprobado el 22-12-2026: Sekai Saikyou no Majo,
  // Hajimemashita es thumbnails/4482.jpg en novedades y covers/4482.jpg
  // en su ficha), así que se deriva sin pedir la ficha de cada serie.
  // También arregla lo ya guardado en caché, que se normaliza al leer.
  function portadaVerticalAnimeAV1(url) {
    const m = String(url || '').match(
      /^(https?:\/\/cdn\.animeav1\.com)\/(?:thumbnails|backdrops)\/(\d+)\.(jpe?g|png|webp|avif)(\?.*)?$/i);
    return m ? `${m[1]}/covers/${m[2]}.${m[3].toLowerCase()}` : String(url || '');
  }
  // Item de novedades normalizado y seguro: solo http/https, textos acotados.
  function normalizarItemFuente(crudo, fuente) {
    if (!crudo || typeof crudo !== 'object') return null;
    const url = urlFuenteValida(crudo.url);
    const titulo = String(crudo.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 220);
    if (!url || !titulo) return null;
    const fichaUrl = urlFuenteValida(crudo.fichaUrl) || url;
    const portada = portadaVerticalAnimeAV1(urlFuenteValida(crudo.portada));
    return {
      titulo,
      // Sin texto de tarjeta no se deduce el capítulo de la URL: en la
      // biblioteca de Manhwaweb el slug acaba en _<id> y saldría un
      // «capítulo 1» inventado en cada serie.
      capitulo: String(crudo.capitulo
        || extraerCapitulo(crudo.texto || '',
          /\/(?:leer|read|ver|capitulo|chapter|episodio)\//i.test(url)
            || /\/media\/[^/]+\/\d+\/?(?:[?#].*)?$/.test(url) ? url : '')).slice(0, 20),
      cuando: String(crudo.cuando || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      url, fichaUrl,
      portada: portada || '',
      // El tipo por item manda (Manhwaweb mezcla manga/manhwa/novela y
      // la caché lo perdía al renormalizar con el tipo de la fuente).
      tipo: TIPOS_FUENTE.includes(crudo.tipo) ? crudo.tipo
        : (fuente?.tipo || 'ANIME'),
      fuenteId: fuente?.id || '',
    };
  }
  // «hace X» a partir de una marca de tiempo (ms), como lo pintan las
  // fuentes. Inválida o futura -> '' (sin inventar).
  function haceCuanto(ts, ahora = Date.now()) {
    const t = Number(ts);
    if (!Number.isFinite(t) || t <= 0 || t > ahora) return '';
    const min = Math.floor((ahora - t) / 60000);
    if (min < 1) return 'hace un minuto';
    if (min < 60) return `hace ${min} minuto${min === 1 ? '' : 's'}`;
    const h = Math.floor(min / 60);
    if (h < 24) return h === 1 ? 'hace una hora' : `hace ${h} horas`;
    const d = Math.floor(h / 24);
    if (d < 7) return d === 1 ? 'hace un día' : `hace ${d} días`;
    const sem = Math.floor(d / 7);
    return sem === 1 ? 'hace una semana' : `hace ${sem} semanas`;
  }
  // Manhwaweb es una SPA: su portada HTML es una cáscara vacía sin
  // tarjetas y sin CORS, así que las novedades se leen de la misma API
  // pública JSON que usa su propio frontend (api.manhwaweb.com, ruta
  // /latest/new-manhwa), a través del proxy del Worker. Forma real
  // comprobada el 22-12-2026: { manhwas: { manhwas_esp: [ { name_manhwa,
  // chapter, create (ms), img, id_rel/id_manhwa, _tipo } ], _manhwas
  // (+18), manhwas_raw } }. Solo se usa «manhwas_esp» (la pestaña
  // «Principal» de su web); ni el +18 ni los raws se mezclan.
  function itemsManhwawebJson(datos, fuente, ahora = Date.now()) {
    // Dos formas reales de su API:
    // - Últimas novedades (/latest/new-manhwa):
    //   { manhwas: { manhwas_esp: [{ name_manhwa, chapter, create, img,
    //     id_rel, _tipo }] } } — con capítulo, obligatorio para no inventar.
    // - Biblioteca (/manhwa/library?buscar=&estado=&tipo=&erotico=no&
    //   demografia=&order_item=popularidad&order_dir=desc&page=0):
    //   { data: [{ real_id, the_real_name, _imagen, _status, _erotico,
    //     _tipo? }], next: bool } — series sin capítulo en la respuesta;
    //   exigirlo dejaba la vista de populares vacía (v1.7.2).
    const esBiblioteca = Array.isArray(datos?.data);
    const lista = esBiblioteca ? datos.data : datos?.manhwas?.manhwas_esp;
    if (!Array.isArray(lista)) return [];
    const tipoDe = (t) => t === 'novela' ? 'NOVELA'
      : t === 'manhwa' ? 'MANHWA'
      : (t === 'manga' || t === 'manhua') ? 'MANGA'
      : (fuente?.tipo || 'MANHWA');
    const indicePorUrl = new Map(), items = [];
    for (const n of lista) {
      if (!n || typeof n !== 'object') continue;
      const id = String(n.real_id ?? n.id_rel ?? n.id_manhwa ?? '').trim();
      if (!id || /[\s/?#]/.test(id)) continue;
      const url = 'https://manhwaweb.com/manhwa/' + encodeURIComponent(id);
      const capCrudo = n.chapter ?? n.num_chapter ?? n._num_chapter;
      const capitulo = (typeof capCrudo === 'number' && Number.isFinite(capCrudo))
        ? String(capCrudo) : extraerCapitulo(String(capCrudo || ''), '');
      if (!esBiblioteca && !capitulo) continue; // sin capítulo no se inventa desde el id
      const item = normalizarItemFuente({
        titulo: n.the_real_name || n.name_esp || n.name_manhwa || n.name,
        capitulo, cuando: haceCuanto(n.create, ahora),
        url, fichaUrl: url, portada: n._imagen || n.imagen || n.img,
      }, { ...(fuente || {}),
        tipo: tipoDe(String(n._tipo || n.tipo || '').toLowerCase()) });
      if (!item || (!esBiblioteca && !item.capitulo)) continue;
      // Misma ficha repetida en la tanda: manda el capítulo reciente.
      if (indicePorUrl.has(url)) {
        const i = indicePorUrl.get(url);
        items[i] = itemMasReciente(items[i], item);
        continue;
      }
      indicePorUrl.set(url, items.length);
      items.push(item);
      if (items.length >= 60) break;
    }
    return items;
  }
  // ¿La respuesta JSON dice si hay página siguiente? La biblioteca de
  // Manhwaweb devuelve { data: [...], next: true|false }; el resto, null.
  function hayMasManhwawebJson(datos) {
    return typeof datos?.next === 'boolean' ? datos.next : null;
  }

  // --- v1.4.0: estado de fuentes, asistente guiado e IA opcional (puro) ---
  const IDS_DEFECTO = ['animeav1', 'manhwaweb'];
  // Migración desde v1.3.2: el objeto antiguo no traía «ocultas» (las de
  // serie no se podían eliminar); todo lo demás se conserva tal cual.
  function normalizarEstadoFuentes(o) {
    const base = { manuales: [], orden: [], activa: '', ocultas: [] };
    if (!o || typeof o !== 'object' || Array.isArray(o)) return base;
    const idsVistos = new Set(IDS_DEFECTO);
    const manuales = [];
    for (const f of (Array.isArray(o.manuales) ? o.manuales : [])
      .map(validarFuente).filter(Boolean)) {
      if (idsVistos.has(f.id)) {
        let n = 2;
        while (idsVistos.has(f.id + '-' + n)) n++;
        f.id = (f.id + '-' + n).slice(0, 40);
      }
      idsVistos.add(f.id);
      manuales.push(f);
      if (manuales.length >= 30) break;
    }
    return {
      manuales,
      orden: (Array.isArray(o.orden) ? o.orden : [])
        .filter((x) => typeof x === 'string').slice(0, 40),
      activa: typeof o.activa === 'string' ? o.activa.slice(0, 40) : '',
      ocultas: [...new Set((Array.isArray(o.ocultas) ? o.ocultas : [])
        .filter((x) => IDS_DEFECTO.includes(x)))],
    };
  }
  function detectarTipoFuente(url) {
    const u = String(url || '').toLowerCase();
    if (/manhwa|webtoon/.test(u)) return 'MANHWA';
    if (/novel|novela/.test(u)) return 'NOVELA';
    if (/manga|comic|cómic/.test(u)) return 'MANGA';
    if (/anime|donghua/.test(u)) return 'ANIME';
    return '';
  }
  // ¿La URL parece una ficha/capítulo en vez de la página de novedades?
  function avisoUrlFuente(url) {
    const valida = urlFuenteValida(url);
    if (!valida) return { esFicha: false, sugerencia: '', aviso: '' };
    const x = new URL(valida);
    const ruta = x.pathname.replace(/\/+$/, '');
    const segmentos = ruta.split('/').filter(Boolean);
    const ultimo = segmentos[segmentos.length - 1] || '';
    const esCapitulo = /(capitulo|capítulo|chapter|episodio|episode|leer|read|ver)[-_ ]?\d+/i.test(ruta)
      || /\/\d+(?:[.,]\d+)?$/.test(ruta) && segmentos.length >= 2
      || /[-_]\d+(?:[.,]\d+)?(?:_\d+)?$/.test(ultimo) && segmentos.length >= 2;
    const esFicha = !esCapitulo && segmentos.length >= 2
      && /^(media|anime|manga|manhwa|novela|serie|series|title|obra|ficha)$/i.test(segmentos[0] || '');
    if (!esCapitulo && !esFicha) return { esFicha: false, sugerencia: '', aviso: '' };
    // Sugerencia: la sección padre si existe, si no la raíz del sitio.
    const seccion = /^(novedades|ultimos|últimos|latest|updates?|recientes)$/i.test(segmentos[0] || '')
      ? '/' + segmentos[0] + '/' : '/';
    const padre = seccion;
    return {
      esFicha: true,
      sugerencia: x.origin + padre,
      aviso: esCapitulo
        ? 'Esa dirección parece un capítulo concreto, no la página de la fuente.'
        : 'Esa dirección parece la ficha de una serie, no la página de la fuente.',
    };
  }
  function sugerirNombreFuente(url, tituloPagina = '') {
    const t = String(tituloPagina || '').replace(/\s+/g, ' ').trim()
      .split(/\s*[|–—·]\s*/)[0].split(/\s+-\s+/)[0].trim();
    if (t && t.length >= 2 && t.length <= 60
      && !/^(inicio|home|novedades|últimos|ultimos|latest|updates?)$/i.test(t)) return t;
    try {
      const host = new URL(String(url || '')).hostname.replace(/^www\./, '');
      const base = host.split('.')[0].replace(/[-_]+/g, ' ').trim();
      return base ? base.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60) : '';
    } catch (e) { return ''; }
  }
  // Extracto limpio para la IA opcional: sin scripts/estilos/svg ni
  // comentarios, recortado. Nunca lleva lista, cuenta ni cookies.
  function limpiarHtmlParaIA(html, max = 30000) {
    return String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|svg|noscript|iframe|form)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(meta|input|link|base)\b[^>]*>/gi, ' ')
      .replace(/\s(?:on\w+|style|data-[\w-]*(?:token|csrf|key|secret|auth)[\w-]*)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
      .replace(/([?&](?:token|key|secret|auth|signature|sig)=)[^"'&\s]+/gi, '$1…')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, Math.max(1000, max));
  }
  const selectorSeguro = (v) => {
    const s = String(v || '').trim().slice(0, 200);
    if (!s || /[{};<>\\]/.test(s) || /javascript:|expression\s*\(/i.test(s)) return '';
    if (typeof document !== 'undefined') {
      try { document.createElement('div').querySelector(s); } catch (e) { return ''; }
    } else if (/^[^a-zA-Z.#\[*:]/.test(s)) return '';
    return s;
  };
  // La IA solo propone selectores: se validan y se prueban localmente.
  function validarRecetaIA(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const receta = {};
    for (const k of ['item', 'titulo', 'enlace', 'portada', 'capitulo', 'cuando', 'siguiente']) {
      const v = selectorSeguro(o[k]);
      if (v) receta[k] = v;
    }
    if (!receta.item) return null;
    return { receta, explicacion: String(o.explicacion || '').replace(/\s+/g, ' ').trim().slice(0, 300) };
  }
  function extraerJsonIA(texto) {
    const t = String(texto || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { return JSON.parse(t); } catch (e) {}
    const ini = t.indexOf('{'), fin = t.lastIndexOf('}');
    if (ini < 0 || fin <= ini) return null;
    try { return JSON.parse(t.slice(ini, fin + 1)); } catch (e) { return null; }
  }
  function endpointChatIA(endpoint) {
    const limpio = String(endpoint || '').trim().replace(/\/+$/, '');
    if (!limpio) return '';
    let x;
    try { x = new URL(limpio); } catch (e) { return ''; }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname);
    if (x.protocol !== 'https:' && !(local && x.protocol === 'http:')) return '';
    if (x.username || x.password) return '';
    return /\/chat\/completions$/i.test(x.pathname) ? x.href : x.href + '/chat/completions';
  }
  // Puntuación de un grupo candidato a novedades (asistente heurístico).
  function puntuarCandidato(c) {
    if (!c || typeof c !== 'object') return -Infinity;
    const n = Math.min(Number(c.total) || 0, 40);
    if (n < 2) return -Infinity;
    let p = n * 2
      + (Number(c.conPortada) || 0) * 3
      + (Number(c.conCapitulo) || 0) * 4
      + (Number(c.titulosDistintos) || 0) * 2
      + (Number(c.urlsDistintas) || 0);
    if (/nav|menu|footer|header|sidebar|social|login|comentario|comment/i.test(String(c.selector || ''))) p -= 60;
    if ((Number(c.textoMedio) || 0) > 400) p -= 25;
    return p;
  }
  function resumenPruebaFuente(items) {
    const lista = Array.isArray(items) ? items : [];
    const urls = lista.map((i) => i?.url).filter(Boolean);
    return {
      total: lista.length,
      duplicados: urls.length - new Set(urls).size,
      sinCapitulo: lista.filter((i) => !i?.capitulo).length,
      sinPortada: lista.filter((i) => !i?.portada).length,
      titulosVacios: lista.filter((i) => !String(i?.titulo || '').trim()).length,
    };
  }

  // --- v1.6.0: Descubrir infinito (paginación, puro) ---
  // Tope de tarjetas en memoria por fuente: a partir de ahí se para con
  // aviso en vez de dejar que el móvil sufra con miles de nodos.
  const MAX_ITEMS_DESCUBRIR = 600;
  // Clave de deduplicación entre páginas: la ficha normalizada. La
  // misma serie no se repite aunque cambie el capítulo o venga sin él
  // (p. ej. episodio de portada y ficha del catálogo de AnimeAV1).
  function claveItemFuente(item) {
    const normUrl = (u) => {
      const valida = urlFuenteValida(u);
      if (!valida) return '';
      const x = new URL(valida);
      x.hash = '';
      let ruta = x.pathname.replace(/\/+$/, '') || '/';
      // La misma serie con otro capítulo es la misma tarjeta también
      // en fuentes manuales: fuera el sufijo de capítulo/episodio.
      ruta = ruta
        .replace(/\/(?:cap[ií]tulo|chapter|episodio|episode|cap)[-/]?\d+(?:[._]\d+)?$/i, '')
        .replace(/(\/media\/[^/]+)\/\d+(?:[._]\d+)?$/i, '$1') || '/';
      return x.protocol + '//' + x.hostname.toLowerCase()
        + (x.port ? ':' + x.port : '') + ruta + x.search;
    };
    return normUrl(item?.fichaUrl || item?.url);
  }
  // Fusiona una página nueva tras lo ya cargado sin duplicados y con
  // tope de memoria. Devuelve también cuántos entraron de verdad.
  // v1.9.0: si la misma ficha vuelve con un capítulo más reciente, la
  // tarjeta se actualiza en su sitio (no se duplica ni se queda con el
  // capítulo viejo); «actualizados» dice qué cambió para repintar.
  function fusionarItemsDescubrir(actuales, nuevos, max = MAX_ITEMS_DESCUBRIR) {
    const items = [];
    const indicePorClave = new Map();
    let anadidos = 0, duplicados = 0;
    const actualizados = [];
    const mete = (item, esNuevo) => {
      const clave = claveItemFuente(item);
      if (!clave) { duplicados++; return; }
      if (indicePorClave.has(clave)) {
        duplicados++;
        const i = indicePorClave.get(clave);
        const antes = items[i];
        const despues = itemMasReciente(antes, item);
        if (despues !== antes) {
          items[i] = despues;
          if (esNuevo) actualizados.push({ antes, despues });
        }
        return;
      }
      if (items.length >= max) return;
      indicePorClave.set(clave, items.length);
      items.push(item);
      if (esNuevo) anadidos++;
    };
    for (const item of (Array.isArray(actuales) ? actuales : [])) mete(item, false);
    // La base ya traía duplicados (caché antigua): no cuentan como
    // duplicados de esta página.
    duplicados = 0;
    for (const item of (Array.isArray(nuevos) ? nuevos : [])) {
      if (items.length >= max && !indicePorClave.has(claveItemFuente(item))) break;
      mete(item, true);
    }
    return { items, anadidos, duplicados, actualizados,
      limitado: items.length >= max };
  }
  // De dos tarjetas de la misma ficha, la del capítulo más reciente;
  // si empatan, se completan portada/cuando que falten. Devuelve el
  // objeto anterior tal cual si no hay nada que mejorar.
  function itemMasReciente(antes, despues) {
    const capAntes = numeroCapitulo(antes?.capitulo);
    const capDespues = numeroCapitulo(despues?.capitulo);
    if (capDespues !== null && (capAntes === null || capDespues > capAntes)) {
      return {
        ...antes, ...despues,
        portada: despues.portada || antes.portada || '',
        cuando: despues.cuando || antes.cuando || '',
      };
    }
    if ((!antes?.portada && despues?.portada)
      || (!antes?.cuando && despues?.cuando)) {
      return {
        ...antes,
        portada: antes.portada || despues.portada || '',
        cuando: antes.cuando || despues.cuando || '',
      };
    }
    return antes;
  }
  // Deduplicar una tanda por ficha conservando el capítulo reciente y
  // la posición de la primera aparición.
  function deduplicarItemsDescubrir(items) {
    return fusionarItemsDescubrir([], items).items;
  }

  // --- v1.9.0 bloque A: «Nuevo desde tu última visita» (puro) ---
  // Identidad estable de una novedad: ficha normalizada + capítulo
  // cuando la fuente lo dice. Sin capítulo (biblioteca/populares) la
  // identidad es solo la ficha, así que una serie nueva en la lista
  // también cuenta como nueva una sola vez.
  function numeroCapitulo(valor) {
    if (valor === null || valor === undefined || valor === '') return null;
    const n = Number(String(valor).trim().replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n <= 100000 ? n : null;
  }
  function textoCapitulo(valor) {
    const n = numeroCapitulo(valor);
    return n === null ? '' : String(n);
  }
  function identidadNovedad(item) {
    const ficha = claveItemFuente(item);
    if (!ficha) return '';
    const cap = textoCapitulo(item?.capitulo);
    return cap ? ficha + '|' + cap : ficha;
  }
  const MAX_VISTOS_POR_FUENTE = 800;
  // Registro guardado tolerante: {v:1, fuentes:{id:{ts, claves:[…]}}}.
  // Lo que no encaje se descarta sin romper (clave nueva descubrirVistos1).
  function estadoVistosDescubrir(guardado, ahora = Date.now()) {
    const salida = { v: 1, fuentes: {} };
    const fuentes = guardado?.fuentes;
    if (!fuentes || typeof fuentes !== 'object' || Array.isArray(fuentes)) {
      return salida;
    }
    for (const [id, registro] of Object.entries(fuentes).slice(0, 40)) {
      if (!id || id.length > 60 || !registro || typeof registro !== 'object') continue;
      const claves = [...new Set((Array.isArray(registro.claves)
        ? registro.claves : [])
        .filter((c) => typeof c === 'string' && c && c.length <= 600))]
        .slice(-MAX_VISTOS_POR_FUENTE);
      const ts = Number(registro.ts);
      salida.fuentes[id] = {
        ts: Number.isFinite(ts) && ts > 0 && ts <= ahora + 5 * 60 * 1000
          ? ts : ahora,
        claves,
      };
    }
    return salida;
  }
  // Qué hay de nuevo en una primera página frente al registro de la
  // fuente. Sin registro es la primera visita: no hay avalancha, se
  // siembra como visto (marcarVistosDescubrir) y no se marca nada.
  function nuevosDesdeUltimaVisita(items, registro, activado = true) {
    const lista = deduplicarItemsDescubrir(items);
    if (!registro || !Array.isArray(registro.claves)) {
      return { primeraVez: true, claves: [], total: 0 };
    }
    if (!activado) return { primeraVez: false, claves: [], total: 0 };
    const vistos = new Set(registro.claves);
    const claves = lista.map(identidadNovedad)
      .filter((clave) => clave && !vistos.has(clave));
    return { primeraVez: false, claves, total: claves.length };
  }
  // Añade las identidades de una primera página al registro (siembra
  // de la primera visita y marcado tras verla), con tope por fuente
  // quedándose con lo más reciente. No muta el estado recibido.
  function marcarVistosDescubrir(estado, fuenteId, items, ahora = Date.now()) {
    const base = estadoVistosDescubrir(estado, ahora);
    if (!fuenteId) return base;
    const anteriores = base.fuentes[fuenteId]?.claves || [];
    const claves = [...anteriores];
    const ya = new Set(claves);
    for (const item of deduplicarItemsDescubrir(items)) {
      const clave = identidadNovedad(item);
      if (clave && !ya.has(clave)) { ya.add(clave); claves.push(clave); }
    }
    base.fuentes[fuenteId] = {
      ts: ahora, claves: claves.slice(-MAX_VISTOS_POR_FUENTE),
    };
    return base;
  }
  // Cuándo se da una fuente por vista: tras unos segundos visible
  // (temporizador) o al salir/cambiar de fuente si se vio un mínimo.
  // Pasar de refilón (<1,5 s) no quema las marcas.
  const MS_MARCAR_VISTOS = 4000;
  const MS_MINIMO_SALIR = 1500;
  function debeMarcarVistos(visibleMs, motivo = 'salir') {
    const ms = Number(visibleMs) || 0;
    return motivo === 'temporizador'
      ? ms >= MS_MARCAR_VISTOS : ms >= MS_MINIMO_SALIR;
  }
  // Buscador de Descubrir: nombre visible (el de tu lista si la
  // tienes), título de la fuente, nombre de la fuente, slug de la
  // ficha/enlace, capítulo y tipo, todo normalizado igual que la
  // consulta (acentos y guiones del slug incluidos).
  function textoBusquedaDescubrir(item, nombreFuente = '', nombreVisible = '') {
    const ruta = (u) => {
      try { return decodeURIComponent(new URL(String(u || '')).pathname); }
      catch (e) { return ''; }
    };
    return normFuerte([
      item?.titulo, nombreVisible, nombreFuente,
      slugDeUrl(item?.fichaUrl), slugDeUrl(item?.url),
      ruta(item?.fichaUrl), ruta(item?.url),
      item?.capitulo, item?.tipo,
    ].filter(Boolean).join(' '));
  }
  function coincideBusquedaDescubrir(item, consulta, opciones = {}) {
    const q = normFuerte(consulta);
    if (!q) return true;
    return textoBusquedaDescubrir(item, opciones.nombreFuente || '',
      opciones.nombreVisible || '').includes(q);
  }
  // Estados reales de Anime (popup.js ESTADOS): símbolo y nombre.
  const ESTADOS_ANADIR = [
    { valor: '@', nombre: 'Por ver' },
    { valor: '-', nombre: 'Viendo' },
    { valor: '✔', nombre: 'Visto' },
    { valor: '✖', nombre: 'Sin ver' },
    { valor: '📉', nombre: 'Dropeado' },
  ];
  const nombreEstadoAnadir = (valor) =>
    ESTADOS_ANADIR.find((e) => e.valor === valor)?.nombre || 'Por ver';
  const estadoAnadirValido = (valor) =>
    ESTADOS_ANADIR.some((e) => e.valor === valor) ? valor : '@';
  // Capítulo inicial válido: vacío = sin capítulo; si no, número
  // (admite decimales tipo 12.5 y coma) entre 0 y 100000.
  function normalizarCapituloInicial(valor) {
    if (valor === null || valor === undefined
      || String(valor).trim() === '') {
      return { ok: true, valor: null, texto: '' };
    }
    const n = numeroCapitulo(valor);
    return n === null
      ? { ok: false, valor: null, texto: '' }
      : { ok: true, valor: n, texto: textoCapitulo(n) };
  }
  // Prerrelleno con el último conocido solo cuando tiene sentido:
  // Viendo/Visto vas (o ibas) al día; en Por ver/Sin ver/Dropeado
  // empezar por el último capítulo sería marcarlo como visto.
  function capituloInicialSugerido(item, estado) {
    const conocido = numeroCapitulo(item?.capitulo);
    if (conocido === null) return null;
    return (estado === '-' || estado === '✔') ? conocido : null;
  }
  // Serie que viaja a Anime al añadir desde Descubrir. Compatibilidad:
  // title/url/status/genre/score/cover/tipo/format son los de siempre
  // (status ya lo honra Anime); estado (el mismo símbolo que status,
  // para que ninguna traducción por etiqueta lo pise), estadoNombre,
  // capitulo, ultimoCapitulo, capituloInicial y
  // ultimoCapituloConocido son campos nuevos tolerantes, y
  // lastEpisodeUrl solo va cuando el capítulo elegido es el conocido
  // y la fuente da su enlace.
  function payloadAnadirDescubrir(item, opciones = {}) {
    const estado = estadoAnadirValido(opciones.estado);
    const inicial = normalizarCapituloInicial(opciones.capituloInicial);
    const conocido = numeroCapitulo(item?.capitulo);
    const serie = {
      title: item?.titulo || '',
      url: item?.fichaUrl || item?.url || '',
      status: estado,
      estado,
      estadoNombre: nombreEstadoAnadir(estado),
      genre: item?.tipo === 'NOVELA' ? 'NOVELA'
        : item?.tipo === 'ANIME' ? '' : 'MANGA / MANWHA',
      score: '',
      cover: item?.portada || '',
      tipo: opciones.tipoMedia || (item?.tipo === 'ANIME' ? 'ANIME' : 'MANGA'),
      format: opciones.formato || '',
    };
    if (inicial.ok && inicial.valor !== null) {
      serie.capitulo = inicial.valor;
      serie.ultimoCapitulo = inicial.valor;
      serie.capituloInicial = inicial.valor;
      if (conocido !== null && inicial.valor === conocido
        && (estado === '-' || estado === '✔')
        && item?.url && item.url !== item.fichaUrl) {
        serie.lastEpisodeUrl = item.url;
      }
    }
    if (conocido !== null) serie.ultimoCapituloConocido = conocido;
    return serie;
  }
  // Caducidad visible de la caché de novedades.
  const MS_CACHE_VIEJA = 6 * 3600 * 1000;
  function cacheEsVieja(ts, ahora = Date.now()) {
    const t = Number(ts);
    return Number.isFinite(t) && t > 0 && ahora - t > MS_CACHE_VIEJA;
  }
  function textoActualizadoCache(ts, ahora = Date.now()) {
    const t = Number(ts);
    if (!Number.isFinite(t) || t <= 0 || t > ahora) return '';
    if (ahora - t < 45000) return 'Actualizado ahora mismo';
    const hace = haceCuanto(t, ahora);
    return hace ? 'Actualizado ' + hace : '';
  }
  function textoEdadCache(ts, ahora = Date.now()) {
    const t = Number(ts);
    if (!Number.isFinite(t) || t <= 0 || t > ahora) return '';
    const hace = ahora - t < 45000 ? 'ahora mismo' : haceCuanto(t, ahora);
    if (!hace) return '';
    return cacheEsVieja(t, ahora)
      ? `lo guardado ${hace} (caché vieja: puede estar desactualizada)`
      : `lo guardado ${hace}`;
  }
  // Errores de fuente por tipo, con consejo breve en español. Acepta
  // el Error de traerTexto (code/status) o un objeto equivalente.
  function mensajeErrorFuente(error, nombreFuente = 'La fuente') {
    const nombre = String(nombreFuente || 'La fuente');
    const codigo = String(error?.code || '');
    const mensaje = String(error?.message || error || '');
    let status = Number(error?.status) || 0;
    if (!status) {
      const m = mensaje.match(/\b(401|403|404|429|5\d\d)\b/);
      if (m) status = Number(m[1]);
    }
    if (codigo === 'WORKER_SIN_ACTUALIZAR') {
      return { tipo: 'worker', status: 403, texto: mensaje
        || 'Tu Worker todavía no permite leer esta fuente: redespliega worker-completo.js en Cloudflare y reintenta.' };
    }
    if (codigo === 'SIN_ITEMS' || codigo === 'FUENTE_GRANDE'
      || /selector|demasiado grande/i.test(mensaje)) {
      return { tipo: 'contenido', status, texto: mensaje
        || `${nombre} no devolvió series reconocibles; puede haber cambiado su página.` };
    }
    if (status === 401) {
      return { tipo: '401', status, texto: `${nombre} pide iniciar sesión (401). Descubrir solo lee páginas públicas: abre la fuente en el navegador o elige otra página pública.` };
    }
    if (status === 403) {
      return { tipo: '403', status, texto: `${nombre} bloquea la lectura automática (403). Puedes abrirla en el navegador o ajustar su receta; no se salta ningún bloqueo.` };
    }
    if (status === 404) {
      return { tipo: '404', status, texto: `La página de novedades de ${nombre} ya no existe (404). Revisa su dirección o vuelve a añadirla con el asistente.` };
    }
    if (status === 429 || codigo === 'FUENTE_429') {
      return { tipo: '429', status: 429, texto: `${nombre} está limitando las peticiones (429). Espera unos minutos y reintenta; recargar seguido lo empeora.` };
    }
    if (status >= 500) {
      return { tipo: '5xx', status, texto: `${nombre} está fallando (${status}). Suele ser temporal: reintenta en un rato.` };
    }
    if (codigo === 'FUENTE_TIMEOUT' || /tardó demasiado|timeout/i.test(mensaje)) {
      return { tipo: 'red', status, texto: `${nombre} tardó demasiado en responder. Comprueba tu conexión y reintenta en un rato.` };
    }
    if (codigo === 'FUENTE_RED' || codigo === 'FUENTE_ILEGIBLE'
      || /sin red|no se pudo leer|failed to fetch|network/i.test(mensaje)) {
      return { tipo: 'red', status, texto: `No se pudo conectar con ${nombre}. Comprueba tu conexión; si la web abre en el navegador, puede bloquear la lectura automática o no dar CORS.` };
    }
    return { tipo: 'otro', status, texto: mensaje
      || `No se pudo cargar ${nombre}. Reintenta en un rato.` };
  }
  // URL de la página N de cada fuente (1 = primera, la de siempre).
  // AnimeAV1: la portada solo trae los últimos episodios sin paginar;
  // la continuación es su catálogo ordenado por estreno reciente
  // (catalogo?order=latest_released&page=N, patrón comprobado en
  // extensiones públicas y en su catálogo real el 22-12-2026).
  // Manhwaweb: su API JSON acepta el parámetro de página vía proxy;
  // si lo ignorara, la deduplicación detecta la página repetida y se
  // prueba la siguiente estrategia (ver ESTRATEGIAS_MANHWAWEB).
  const ESTRATEGIAS_MANHWAWEB = ['page0', 'page', 'p', 'ruta'];
  function urlPaginaFuente(fuente, pagina, estrategia = 'page') {
    const n = Math.max(1, Math.floor(Number(pagina) || 1));
    if (!fuente) return '';
    if (fuente.id === 'animeav1' || esHost(fuente.url, 'animeav1.com')) {
      return n <= 1 ? (fuente.url || 'https://animeav1.com/')
        : `https://animeav1.com/catalogo?order=latest_released&page=${n - 1}`;
    }
    if (fuente.id === 'manhwaweb' || apiConocidaFuente(fuente.url)) {
      const api = fuente.api || apiConocidaFuente(fuente.url);
      if (n <= 1) return api;
      const x = new URL(api);
      if (/\/manhwa\/library\/?$/.test(x.pathname)) {
        // Biblioteca: la API cuenta páginas desde 0 y la URL pegada ya
        // trae la inicial (page=0 en populares). La página interna 2 es
        // page=inicial+1, conservando filtros y orden tal cual.
        const inicial = Math.max(0,
          Math.floor(Number(x.searchParams.get('page')) || 0));
        x.searchParams.set('page', String(inicial + n - 1));
        return x.href;
      }
      if (estrategia === 'ruta') return api.replace(/\/+$/, '') + '/' + n;
      // Su API cuenta páginas desde 0 (igual que la de biblioteca):
      // la segunda página interna es page=1, no page=2.
      x.searchParams.set(estrategia === 'p' ? 'p' : 'page',
        String(estrategia === 'page0' ? n - 1 : n));
      return x.href;
    }
    // Manual: solo se deriva si la propia URL ya lleva patrón de página.
    return urlPaginaManual(fuente.url, n);
  }
  // Deriva la página N de una URL manual que ya pagina: ?page=, ?p=,
  // ?pagina=, /page/N/ o /pagina/N/. Sin patrón -> '' (no pagina).
  function urlPaginaManual(url, pagina) {
    const valida = urlFuenteValida(url);
    if (!valida) return '';
    const n = Math.max(1, Math.floor(Number(pagina) || 1));
    const x = new URL(valida);
    for (const param of ['page', 'pagina', 'p']) {
      if (x.searchParams.has(param)) {
        x.searchParams.set(param, String(n));
        return x.href;
      }
    }
    const m = x.pathname.match(/^(.*\/(?:page|pagina)\/)\d+(\/.*)?$/i);
    if (m) {
      x.pathname = m[1] + n + (m[2] || '/');
      return x.href;
    }
    return '';
  }
  // Enlace «siguiente» en el HTML de una fuente manual: rel="next" o
  // un enlace cuyo texto/clase lo diga. Devuelve URL absoluta o ''.
  function detectarSiguienteUrl(html, base) {
    const texto = String(html || '');
    const candidatos = [];
    const re = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
    let m;
    while ((m = re.exec(texto)) && candidatos.length < 400) {
      const href = (m[1] || m[2] || '').trim();
      if (!href || href.startsWith('#') || /^javascript:/i.test(href)) continue;
      const etiqueta = m[0].slice(0, m[0].indexOf('>') + 1);
      const dentro = m[3].replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      let puntos = 0;
      if (/rel\s*=\s*(?:"[^"]*\bnext\b[^"]*"|'[^']*\bnext\b[^']*')/i.test(etiqueta)) puntos += 4;
      if (/\b(next|siguiente|pagination-next|page-next)\b/i.test(etiqueta)) puntos += 2;
      if (/^(siguiente|next|ver m[aá]s|cargar m[aá]s|»|›|→|>>)$/i.test(dentro)) puntos += 3;
      if (puntos >= 3) candidatos.push({ href, puntos });
    }
    // <link rel="next" href="..."> en la cabecera.
    const linkNext = texto.match(/<link\b[^>]*\brel\s*=\s*(?:"[^"]*\bnext\b[^"]*"|'[^']*\bnext\b[^']*')[^>]*>/i);
    if (linkNext) {
      const href = linkNext[0].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (href) candidatos.push({ href: (href[1] || href[2] || '').trim(), puntos: 5 });
    }
    candidatos.sort((a, b) => b.puntos - a.puntos);
    for (const c of candidatos) {
      try {
        const abs = new URL(c.href, base).href;
        if (urlFuenteValida(abs)) return abs;
      } catch (e) { /* enlace roto: siguiente candidato */ }
    }
    return '';
  }

  // --- v1.7.0: tour guiado tocando la página (puro) ---
  // Pasos del tour: solo seleccionar. «saltable» = se puede omitir.
  const PASOS_TOUR = [
    { id: 'tarjeta', titulo: '¿Cuáles son las series?', saltable: false,
      texto: 'Toca el conjunto de series que quieres seguir y pulsa «Seguir». Si no encaja ninguno, toca una tarjeta en la página de abajo.' },
    { id: 'titulo', titulo: '¿Dónde está el título?', saltable: false,
      texto: 'Toca el nombre de la serie en esta tarjeta, o el número que lo marca, y pulsa «Seguir».' },
    { id: 'portada', titulo: '¿Dónde está la portada?', saltable: true,
      texto: 'Toca la imagen de la serie y pulsa «Seguir». Si no hay portadas, salta este paso.' },
    { id: 'capitulo', titulo: '¿Dónde está el capítulo?', saltable: true,
      texto: 'Toca donde pone el capítulo o episodio y pulsa «Seguir». Si no se muestra, salta este paso.' },
    { id: 'enlace', titulo: 'Confirma el enlace', saltable: false,
      texto: 'Este es el enlace que se abrirá al tocar la tarjeta. Si lleva a otro sitio, toca el enlace correcto.' },
    { id: 'siguiente', titulo: '¿Hay botón para ver más antiguas?', saltable: true,
      texto: 'Si lo hay, tócalo, pulsa «Seguir» y Descubrir seguirá cargando más al bajar. Si no, salta.' },
  ];
  // Clase con pinta de hash o generada: no sobrevivirá a un cambio de
  // la web, así que no entra en los selectores del tour.
  function esClaseInestable(c) {
    const x = String(c || '');
    if (!/^[a-zA-Z][\w-]*$/.test(x)) return true; // tailwind con / [ ] : etc.
    if (/^(active|selected|hover|hidden|open|closed|current|visible)$/i.test(x)) return true;
    if (/^(css|sc|jsx|emotion|styled)-[a-z0-9]{4,}$/i.test(x)) return true;
    if (/^[a-z]{1,3}[0-9][a-z0-9]{4,}$/i.test(x)) return true; // a1b2c3d4
    if (/[-_][a-f0-9]{6,}$/i.test(x)) return true; // card-a1b2c3d4e5
    if (/[-_]\d{3,}$/.test(x)) return true; // item-12345
    if (/^[a-f0-9]{8,}$/i.test(x)) return true;
    if (x.length >= 24 && /\d/.test(x)) return true;
    return false;
  }
  const clasesEstablesTour = (clases) => [...new Set((Array.isArray(clases) ? clases : [])
    .map((c) => String(c || '').trim()).filter((c) => c && !esClaseInestable(c)))];
  // Selector estable de un elemento: etiqueta + hasta 2 clases
  // semánticas (las que suenan a tarjeta/título/capítulo primero).
  function selectorEstableTour(tag, clases) {
    const t = String(tag || '').toLowerCase().replace(/[^a-z0-9-]/g, '') || '*';
    const buenas = clasesEstablesTour(clases);
    const semantica = /(card|item|post|serie|title|titulo|name|nombre|chapter|capitulo|episode|episodio|cover|portada|thumb|image|imagen|next|siguiente|pagination|obra|novedad|entry|release|update)/i;
    buenas.sort((a, b) => (semantica.test(b) ? 1 : 0) - (semantica.test(a) ? 1 : 0)
      || a.length - b.length);
    const elegidas = buenas.slice(0, 2);
    return t + (elegidas.length ? '.' + elegidas.join('.') : '');
  }
  // ¿El descriptor (etiqueta+clases+id de los ancestros) huele a menú,
  // comentarios, avatar, pie o barra lateral? Ahí no hay novedades.
  function zonaProhibidaTour(descriptor) {
    const d = String(descriptor || '').toLowerCase();
    if (/(^|[\s.#_-])(nav|header|footer|aside|menu|sidebar|comentarios?|comments?|avatar|perfil|profile|social|login|registro|cookie|banner|publicidad|ads?)([\s.#_-]|$)/.test(d)) return true;
    return /nav-|-nav|menu-|-menu|footer|header|sidebar|comment|avatar/.test(d);
  }
  // Saneado de la vista del tour: fuera scripts, estilos, formularios,
  // marcos y manejadores; enlaces e imágenes quedan para verlos, pero
  // sin poder navegar ni ejecutar nada de la página elegida.
  function sanearHtmlTour(html) {
    return String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|iframe|object|embed|form|noscript|svg|canvas|video|audio|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(script|style|iframe|object|embed|form|noscript|svg|canvas|video|audio|template|link|meta|base|input|button|select|textarea)\b[^>]*\/?>/gi, ' ')
      .replace(/\s(?:on\w+|style|srcdoc|formaction|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/\b(href|src|action)\s*=\s*(?:"\s*(?:javascript|data|vbscript):[^"]*"|'\s*(?:javascript|data|vbscript):[^']*')/gi, '$1="#"');
  }
  // Avisos de la vista previa del tour antes de guardar.
  function avisosPreviaTour(items) {
    const r = resumenPruebaFuente(items);
    const avisos = [];
    if (!r.total) avisos.push('No se detecta ninguna serie con lo que has tocado.');
    else if (r.total <= 2) avisos.push('Solo se detectan ' + r.total
      + ' series: quizá tocaste algo que no es el listado.');
    if (r.total && r.titulosVacios > r.total / 2) {
      avisos.push('El título sale vacío en la mayoría: vuelve a tocar el título.');
    }
    // Si ninguna trae capítulo (biblioteca de Manhwaweb), la página no
    // lo muestra: no es un fallo de selección, se salta ese paso.
    if (r.total >= 4 && r.sinCapitulo > r.total / 2 && r.sinCapitulo < r.total) {
      avisos.push('El capítulo no se detecta en la mayoría: tócalo de nuevo o sáltalo si la página no lo muestra.');
    }
    if (r.duplicados) avisos.push('Hay ' + r.duplicados + ' series duplicadas.');
    return avisos;
  }
  // --- v1.7.1: el tour no se rinde con SPA ni con las fuentes de serie ---
  // Manhwaweb es una SPA: su portada HTML llega como cáscara vacía y las
  // novedades viven en su API JSON pública (la misma que usa Descubrir).
  // Si el usuario pega manhwaweb.com en «Añadir fuente», la lectura debe
  // ir a esa API, no a la cáscara; la URL guardada sigue siendo la suya
  // y la API se deriva de ella cada vez (sin cambiar el formato).
  const hostDe = (u) => {
    try { return new URL(String(u || '')).hostname.toLowerCase(); }
    catch (e) { return ''; }
  };
  const esHost = (u, dominio) => {
    const h = hostDe(u);
    return h === dominio || h.endsWith('.' + dominio);
  };
  // Parámetros que la biblioteca de Manhwaweb comparte entre su web
  // (/library?buscar=&estado=&tipo=&erotico=no&demografia=&
  // order_item=popularidad&order_dir=desc&page=0) y su API pública
  // (/manhwa/library con los mismos nombres; «generes» es el de géneros
  // que usa su frontend). Se conservan tal cual: una fuente de populares
  // no puede acabar enseñando las últimas novedades en silencio.
  const PARAMS_BIBLIOTECA_MANHWAWEB = ['buscar', 'estado', 'tipo',
    'erotico', 'demografia', 'generes', 'order_item', 'order_dir', 'page'];
  function esBibliotecaManhwaweb(url) {
    if (!esHost(url, 'manhwaweb.com')) return false;
    try {
      const ruta = new URL(String(url || '')).pathname.replace(/\/+$/, '');
      return ruta === '/library' || ruta === '/biblioteca'
        || ruta === '/manhwa/library';
    } catch (e) { return false; }
  }
  // Filtros de la URL que la API no conoce: se avisa en el asistente
  // antes de guardar en vez de fingir que se aplicaron.
  function paramsNoSoportadosManhwaweb(url) {
    if (!esBibliotecaManhwaweb(url)) return [];
    try {
      return [...new URL(String(url || '')).searchParams.keys()]
        .filter((k) => !PARAMS_BIBLIOTECA_MANHWAWEB.includes(k)
          && k !== 'generos');
    } catch (e) { return []; }
  }
  // Nombre sugerido para una vista de biblioteca: el orden manda.
  function nombreBibliotecaManhwaweb(url) {
    if (!esBibliotecaManhwaweb(url)) return '';
    try {
      const q = new URL(String(url || '')).searchParams;
      const orden = String(q.get('order_item') || '').toLowerCase();
      const buscar = String(q.get('buscar') || '').trim();
      if (buscar) return ('Manhwaweb · ' + buscar).slice(0, 60);
      if (orden === 'popularidad') return 'Manhwaweb populares';
      if (orden === 'alfabetico') return 'Manhwaweb A-Z';
      if (orden === 'creacion') return 'Manhwaweb recientes';
      if (orden === 'num_chapter') return 'Manhwaweb con más capítulos';
      return 'Manhwaweb biblioteca';
    } catch (e) { return 'Manhwaweb biblioteca'; }
  }
  function apiConocidaFuente(url) {
    if (!esHost(url, 'manhwaweb.com')) return '';
    if (esBibliotecaManhwaweb(url)) {
      const x = new URL(String(url || ''));
      const api = new URL('https://api.manhwaweb.com/manhwa/library');
      for (const k of PARAMS_BIBLIOTECA_MANHWAWEB) {
        if (x.searchParams.has(k)) {
          api.searchParams.set(k, String(x.searchParams.get(k)).slice(0, 200));
        }
      }
      // La web usa «generes»; si pegan «generos», se traduce.
      if (!api.searchParams.has('generes') && x.searchParams.has('generos')) {
        api.searchParams.set('generes',
          String(x.searchParams.get('generos')).slice(0, 200));
      }
      if (!api.searchParams.has('page')) api.searchParams.set('page', '0');
      return api.href;
    }
    return 'https://api.manhwaweb.com/latest/new-manhwa';
  }
  const esManhwawebFuente = (fuente) => fuente?.id === 'manhwaweb'
    || !!apiConocidaFuente(fuente?.url || fuente?.api || '');
  const esAnimeAV1Fuente = (fuente) => fuente?.id === 'animeav1'
    || esHost(fuente?.url || '', 'animeav1.com');
  // De dónde se leen de verdad las novedades de una fuente.
  function urlLecturaFuente(fuente) {
    return fuente?.api || apiConocidaFuente(fuente?.url) || fuente?.url || '';
  }
  // Qué ha llegado al leer la página elegida, para no decir «no se puede
  // mostrar» a secas: JSON de API, feed RSS/Atom, cáscara vacía de SPA
  // (exige JavaScript), página de bloqueo/desafío o HTML normal.
  function clasificarContenidoTour(html) {
    const crudo = String(html || '').trim();
    if (!crudo) return 'vacia';
    if (crudo.startsWith('{') || crudo.startsWith('[')) return 'json';
    if (/^<\?xml/i.test(crudo) || /<(rss|feed)\b/i.test(crudo.slice(0, 2000))) {
      return 'feed';
    }
    const texto = crudo
      .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ').trim();
    if (/just a moment|checking your browser|verify you are human|captcha|attention required|acceso denegado|access denied/i
      .test(texto.slice(0, 2000))) return 'bloqueada';
    // Cáscara de SPA: apenas texto visible y sin enlaces de novedades.
    const enlaces = (crudo.match(/<a\b[^>]*\bhref\s*=/gi) || []).length;
    if (texto.length < 60 && enlaces < 3) return 'vacia';
    return 'html';
  }
  const escTour = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Vista sustituta seleccionable cuando la página exige JavaScript o es
  // JSON/feed: tarjetas reales detectadas por la app, con la misma
  // estructura tocable (tarjeta/título/portada/capítulo/enlace/siguiente)
  // para que el tour funcione igual que sobre la página original.
  function htmlSustitutoTour(items, { titulo = '', siguienteUrl = '' } = {}) {
    const lista = (Array.isArray(items) ? items : []).slice(0, 60);
    const tarjetas = lista.map((it) => {
      const portada = urlFuenteValida(it.portada);
      const enlace = urlFuenteValida(it.url);
      return '<article class="novedad-sustituta">'
        + (portada
          ? `<figure class="portada-wrap"><img class="portada" src="${escTour(portada)}" alt="${escTour(it.titulo)}"></figure>`
          : '')
        + `<h3 class="titulo">${escTour(it.titulo)}</h3>`
        + (it.capitulo
          ? `<span class="capitulo">Capítulo ${escTour(it.capitulo)}</span>` : '')
        + (it.cuando ? `<span class="cuando">${escTour(it.cuando)}</span>` : '')
        + (enlace
          ? `<a class="enlace" href="${escTour(enlace)}">Ver ${escTour(it.titulo)}</a>` : '')
        + '</article>';
    }).join('');
    const siguiente = urlFuenteValida(siguienteUrl)
      ? `<nav class="paginacion"><a class="pagina-siguiente" rel="next" href="${escTour(siguienteUrl)}">Siguiente »</a></nav>`
      : '';
    return '<html><head><title>' + escTour(titulo || 'Novedades detectadas')
      + '</title></head><body><main class="novedades-sustitutas">'
      + tarjetas + siguiente + '</main></body></html>';
  }
  /*__PURE_END__*/

  const $ = (id) => document.getElementById(id);
  const enCarcasa = window.parent !== window;
  const MOCK = new URLSearchParams(location.search).has('mock')
    && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const WORKER = String(window.PWA_CONFIG?.workerUrl || '').replace(/\/+$/, '');
  // Dominios que se leen a través del proxy del Worker (sin CORS en el
  // origen). El Worker debe permitir los mismos en su lista PERMITIDOS:
  // si no se redespliega tras añadir uno, responde 403 y se avisa.
  const HOSTS_PROXY = ['animeav1.com', 'animeflv.net', 'www.animeflv.net', 'manhwaweb.com'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fechaCorta = (ts) => new Date(ts).toLocaleString('es-ES',
    { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  let toastTimer = 0;
  function toast(msg, accion = null) {
    const t = $('toast');
    t.textContent = '';
    const texto = document.createElement('span');
    texto.textContent = msg;
    t.append(texto);
    if (accion?.texto && typeof accion.fn === 'function') {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'toast-accion'; b.textContent = accion.texto;
      b.addEventListener('click', () => { t.hidden = true; clearTimeout(toastTimer); accion.fn(); });
      t.append(b);
    }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, accion ? 7000 : 4000);
  }
  function estado(msg) { $('estado').textContent = msg || ''; }
  function estadoConReintento(msg, alReintentar, urlFuente = '') {
    const caja = $('estado');
    caja.textContent = '';
    const texto = document.createElement('span');
    texto.textContent = msg + ' ';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'estado-reintentar'; b.textContent = 'Reintentar';
    b.addEventListener('click', alReintentar);
    caja.append(texto, b);
    if (urlFuente) {
      const a = document.createElement('a');
      a.href = urlFuente; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.className = 'estado-reintentar'; a.textContent = 'Abrir la fuente ↗';
      caja.append(document.createTextNode(' '), a);
    }
  }

  // --- Fuentes: dos por defecto + manuales guardadas en este dispositivo ---
  const FUENTES_DEFECTO = [
    { id: 'animeav1', nombre: 'AnimeAV1', url: 'https://animeav1.com/', tipo: 'ANIME', manual: false,
      receta: { item: 'a[href*="/media/"]' } },
    // url = página que se abre; api = de dónde se leen las novedades
    // (su portada es una SPA sin tarjetas en el HTML, ver arriba).
    { id: 'manhwaweb', nombre: 'Manhwaweb', url: 'https://manhwaweb.com/', tipo: 'MANHWA', manual: false,
      api: 'https://api.manhwaweb.com/latest/new-manhwa',
      receta: { item: 'a[href*="/leer/"], a[href*="/manhwa/"], a[href*="/manga/"]' } },
  ];
  const CLAVE_FUENTES = 'descubrirFuentesV1';
  let estadoFuentes = (() => {
    try { return normalizarEstadoFuentes(JSON.parse(localStorage.getItem(CLAVE_FUENTES) || 'null')); }
    catch (e) { return normalizarEstadoFuentes(null); }
  })();
  const guardarFuentes = () => {
    try { localStorage.setItem(CLAVE_FUENTES, JSON.stringify(estadoFuentes)); } catch (e) {}
  };
  function fuentes() {
    const todas = [...FUENTES_DEFECTO.filter((f) => !estadoFuentes.ocultas.includes(f.id)),
      ...estadoFuentes.manuales];
    const pos = (id) => {
      const i = estadoFuentes.orden.indexOf(id);
      return i < 0 ? 1000 + todas.findIndex((f) => f.id === id) : i;
    };
    return todas.sort((a, b) => pos(a.id) - pos(b.id));
  }
  const PrefsDesc = window.AnimeBibliotecaPrefs;
  let prefsDesc = PrefsDesc ? PrefsDesc.leer() : null;
  let fuenteActivaId = estadoFuentes.activa || prefsDesc?.descubrir?.fuente || 'animeav1';
  if (!fuentes().some((f) => f.id === fuenteActivaId)) {
    fuenteActivaId = fuentes()[0]?.id || '';
  }
  // Puede ser null si el usuario eliminó todas las fuentes.
  const fuenteActiva = () => fuentes().find((f) => f.id === fuenteActivaId) || null;
  const menuActivo = () => !!prefsDesc?.menus.contextual
    && (prefsDesc.menus.anadir || prefsDesc.menus.fuente || prefsDesc.menus.copiar);

  // --- Listas de AnimeAV1 (vía carcasa; respaldo: caché local validada) ---
  let miLista = [], misListas = [], listaCargada = null, matchingListo = false;
  const anadiendo = new Set(), ambiguos = new Set(), enListaKeys = new Set();
  const CLAVE_ALIAS = 'descubrirAliasV1';
  let aliasDesc = (() => {
    try {
      const o = JSON.parse(localStorage.getItem(CLAVE_ALIAS) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  })();
  let indiceCache = null, indiceListasRef = null;
  const guardarAlias = () => {
    try { localStorage.setItem(CLAVE_ALIAS, JSON.stringify(aliasDesc)); } catch (e) {}
    indiceCache = null;
  };
  function indice() {
    if (!indiceCache || indiceListasRef !== misListas) {
      indiceCache = construirIndice(misListas, aliasDesc);
      indiceListasRef = misListas;
    }
    return indiceCache;
  }
  // Item de novedades -> pseudo-media para el matching de v1.2.x.
  function mediaDeItem(item) {
    const tipo = item.tipo === 'ANIME' ? 'ANIME' : 'MANGA';
    return {
      id: hashTexto(item.fichaUrl || item.url), type: tipo,
      format: item.tipo === 'NOVELA' ? 'NOVEL' : tipo === 'MANGA' ? 'MANGA' : 'TV',
      title: { romaji: item.titulo, english: '', native: '' },
      synonyms: [slugDeUrl(item.fichaUrl), slugDeUrl(item.url)].filter(Boolean),
      relations: { edges: [] }, siteUrl: item.url, coverImage: { large: item.portada },
      _item: item,
    };
  }
  const claveMedia = (m) => m.type + ':' + m.id;
  const reconocer = (m) => reconocerEnIndice(m, indice());
  const CLAVE_RECONOCIDOS = 'descubrirReconocidosV1';
  let cacheReconocidos = (() => {
    try { return validarCacheReconocidos(JSON.parse(localStorage.getItem(CLAVE_RECONOCIDOS) || 'null')); }
    catch (e) { return {}; }
  })();
  const porId = new Map();
  function guardarCacheReconocidos() {
    if (!matchingListo || listaCargada === false) return;
    const ahora = Date.now();
    for (const m of porId.values()) {
      const rec = reconocer(m), clave = claveMedia(m);
      if (rec.exacta.length) cacheReconocidos[clave] = { titulo: rec.exacta[0].serie.title, estado: 'exacta', base: '', ts: ahora };
      else if (rec.franquicia.length) cacheReconocidos[clave] = { titulo: tituloDe(m), estado: 'franquicia', base: rec.franquicia[0].serie.title, ts: ahora };
      else if (rec.otroFormato.length) cacheReconocidos[clave] = { titulo: tituloDe(m), estado: 'otro', base: rec.otroFormato[0].serie.title, ts: ahora };
      else delete cacheReconocidos[clave];
    }
    cacheReconocidos = Object.fromEntries(
      Object.entries(cacheReconocidos).sort((a, b) => b[1].ts - a[1].ts).slice(0, 400));
    try { localStorage.setItem(CLAVE_RECONOCIDOS, JSON.stringify(cacheReconocidos)); } catch (e) {}
  }
  function pintarAvisoLista() { $('avisoLista').hidden = listaCargada !== false; }

  let peticionId = 0;
  const pendientes = new Map();
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    if (enCarcasa && e.source !== window.parent) return;
    const m = e.data;
    if (m?.source === 'anime-biblioteca' && m.type === 'panel-visible') {
      if (!m.panel || m.panel === 'descubrir') {
        fijarPanelDescubrirVisible(m.visible === true);
      }
      return;
    }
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
  try {
    const cacheCruda = JSON.parse(localStorage.getItem('listaCache') || 'null');
    // Anime guarda la clave como listaId|tipo|url|hoja; aquí solo se
    // conoce url|hoja de config: vale si la clave termina en eso.
    const esperada = claveListaEsperada();
    const claveOk = !esperada || cacheCruda?.clave === esperada
      || String(cacheCruda?.clave || '').endsWith('|' + esperada);
    const sembrada = claveOk
      ? validarListaCache(cacheCruda, cacheCruda?.clave ?? null) : null;
    if (sembrada) {
      miLista = sembrada;
      misListas = [{ id: '', name: 'Mi lista', activa: true,
        total: sembrada.filter((a) => !a.isGroup).length, series: sembrada }];
    }
  } catch (e) {}
  let promesaLista = null;
  function cargarMiLista() {
    if (promesaLista) return promesaLista;
    promesaLista = (async () => {
      const listo = (ok) => {
        matchingListo = true; indiceCache = null;
        pintarAvisoLista(); pintarItems(); guardarCacheReconocidos();
        return ok;
      };
      const r = await pedirAAnime('anime-listas');
      if (r?.ok && Array.isArray(r.listas) && r.listas.length) {
        // Una lista que falló al leerse no es una lista vacía: se avisa
        // para no ofrecer + en series que ya tiene.
        listaCargada = !r.listas.some((l) => l.error);
        misListas = r.listas;
        miLista = (r.listas.find((l) => l.activa) || r.listas[0]).series || [];
        return listo(true);
      }
      const r2 = await pedirAAnime('anime-lista');
      if (r2?.ok && Array.isArray(r2.lista)) {
        listaCargada = true; miLista = r2.lista;
        misListas = [{ id: '', name: 'Mi lista', activa: true,
          total: r2.lista.filter((a) => !a.isGroup).length, series: r2.lista }];
        return listo(true);
      }
      if (misListas.length) { listaCargada = true; return listo(true); }
      listaCargada = false;
      return listo(false);
    })().finally(() => { promesaLista = null; });
    return promesaLista;
  }
  const enTodasLasListas = (m) => misListas.length > 0
    && new Set(reconocer(m).exacta.map((r) => r.lista?.id || '')).size
      >= misListas.length;

  // --- Lectura de la fuente: directo, o proxy del Worker si el dominio
  // está en HOSTS_PROXY (AnimeAV1 y Manhwaweb no dan CORS) ---
  async function traerTexto(url, { signal = null, reintento = 0 } = {}) {
    if (MOCK) return mockFuente(url);
    const host = new URL(url).hostname;
    const viaProxy = WORKER && HOSTS_PROXY.some((h) => host === h || host.endsWith('.' + h));
    const destino = viaProxy ? `${WORKER}/leer?url=${encodeURIComponent(url)}` : url;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(new Error('timeout')), 15000);
    const alAbortar = () => ctrl.abort(signal.reason);
    if (signal) {
      if (signal.aborted) ctrl.abort(signal.reason);
      else signal.addEventListener('abort', alAbortar, { once: true });
    }
    try {
      const r = await fetch(destino, { signal: ctrl.signal, credentials: 'omit', redirect: 'follow' });
      if (r.status === 429) {
        const esperaSeg = planReintento429(r.headers.get('Retry-After'), reintento, 1, 10);
        if (esperaSeg === null) {
          const e = new Error('La fuente está limitando las peticiones (429)');
          e.code = 'FUENTE_429'; throw e;
        }
        await new Promise((res, rej) => {
          let quedan = esperaSeg;
          estado(`La fuente pide esperar un poco; reintentando en ${quedan} s…`);
          const tic = setInterval(() => {
            quedan--;
            if (quedan > 0) estado(`La fuente pide esperar un poco; reintentando en ${quedan} s…`);
          }, 1000);
          const tt = setTimeout(() => { clearInterval(tic); res(); }, esperaSeg * 1000);
          ctrl.signal.addEventListener('abort', () => {
            clearTimeout(tt); clearInterval(tic); rej(ctrl.signal.reason);
          }, { once: true });
        });
        return traerTexto(url, { signal, reintento: reintento + 1 });
      }
      const texto = await r.text();
      if (texto.length > 3 * 1024 * 1024) {
        const e = new Error('La página de la fuente es demasiado grande para leerla aquí. Prueba con su página de novedades, no con una ficha enorme.');
        e.code = 'FUENTE_GRANDE'; throw e;
      }
      const upstream = Number(r.headers.get('X-Proxy-Upstream-Status'));
      if (viaProxy && upstream && upstream >= 400) {
        const e = new Error(mensajeErrorFuente(
          { code: 'FUENTE_HTTP', status: upstream }).texto);
        e.code = 'FUENTE_HTTP'; e.status = upstream; throw e;
      }
      if (!r.ok) {
        // Worker sin redesplegar tras añadir un dominio a HOSTS_PROXY.
        if (viaProxy && r.status === 403) {
          const e = new Error('Tu Worker todavía no permite leer esta fuente: redespliega worker-completo.js en Cloudflare (v1.3.1) y reintenta.');
          e.code = 'WORKER_SIN_ACTUALIZAR'; e.status = 403; throw e;
        }
        const e = new Error(mensajeErrorFuente(
          { code: 'FUENTE_HTTP', status: r.status }).texto);
        e.code = 'FUENTE_HTTP'; e.status = r.status; throw e;
      }
      return texto;
    } catch (e) {
      if (e?.name === 'AbortError' && signal?.aborted) throw e;
      if (['FUENTE_429', 'WORKER_SIN_ACTUALIZAR', 'FUENTE_HTTP',
        'FUENTE_GRANDE'].includes(e?.code)) throw e;
      // CORS/red: si el proxy del Worker ya permite ese dominio, se prueba.
      if (!viaProxy && WORKER && HOSTS_PROXY.some((h) => host === h || host.endsWith('.' + h))) {
        const r = await fetch(`${WORKER}/leer?url=${encodeURIComponent(url)}`,
          { signal: ctrl.signal, credentials: 'omit' });
        if (r.ok) return r.text();
      }
      const esTimeout = e?.message === 'timeout'
        || e?.name === 'TimeoutError';
      const err = new Error(mensajeErrorFuente(
        { code: esTimeout ? 'FUENTE_TIMEOUT' : 'FUENTE_RED' }).texto);
      err.code = esTimeout ? 'FUENTE_TIMEOUT' : 'FUENTE_RED';
      throw err;
    } finally {
      clearTimeout(t);
      if (signal) signal.removeEventListener('abort', alAbortar);
    }
  }

  // --- Parser de novedades (HTML/RSS de terceros, todo escapado al pintar) ---
  const textoLimpio = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  function limpiarTitulo(t, item) {
    let x = textoLimpio(t)
      .replace(/\bhace\s+(un|una|\d+)\s+(minuto|hora|día|dia|semana)s?\b/gi, ' ')
      .replace(/\b(episodio|cap[ií]tulo|cap\.?)\s*\d+(?:[.,]\d+)?\b/gi, ' ')
      .replace(/\s*[-–:·]\s*$/g, '').replace(/^\s*[-–:·]\s*/g, '')
      // Número inicial solo fuera si parece enumeración de lista y
      // quedan 3+ palabras («86 -Eighty Six-» conserva su 86).
      .replace(/^\d+\s+/, (m, _off, todo) =>
        todo.trim().split(/\s+/).length >= 4 ? '' : m)
      // Número final suelto fuera solo si es pequeño (capítulo suelto);
      // «Mob Psycho 100» y temporadas conservan el suyo.
      .replace(/\s+(\d+)$/, (m, n, _off, todo) =>
        Number(n) >= 20 || /\b(season|temporada|part|parte|cour)\s+\d+$/i.test(todo) ? m : '')
      .replace(/\s+/g, ' ').trim();
    if (!x || /^(episodio|cap[ií]tulo)\s*\d+$/i.test(x)) x = tituloDesdeSlug(item?.fichaUrl || item?.url || '');
    return x;
  }
  // Portadas con anti-hotlink (imgNmw.xyz): por el proxy del Worker.
  const portadaProxy = (portada) => {
    try {
      if (portada && WORKER && /(^|\.)img\d+mw\.xyz$/i.test(new URL(portada).hostname)) {
        return `${WORKER}/?url=${encodeURIComponent(portada)}`;
      }
    } catch (e) {}
    return portada;
  };
  function extraerDeElemento(el, fuente, base) {
    const receta = fuente.receta || {};
    // Ámbito de la tarjeta: en AnimeAV1 el enlace es una capa vacía sobre
    // el <article> (portada, «hace X», episodio y título son hermanos del
    // <a>, no hijos; comprobado en su portada real el 22-12-2026), así
    // que si el elemento es un enlace sin imagen se sube a su tarjeta.
    let ambito = el;
    if (el.tagName === 'A' && !el.querySelector('img')) {
      ambito = el.closest?.('article, li') || el.parentElement || el;
      if (!ambito.querySelector?.('img')) ambito = el;
    }
    const buscar = (sel) => {
      if (!sel) return null;
      try { return ambito.matches?.(sel) ? ambito : ambito.querySelector(sel); } catch (e) { return null; }
    };
    const enlaceEl = (el.tagName === 'A' ? el : null) || buscar(receta.enlace)
      || ambito.querySelector('a[href]');
    const href = enlaceEl?.getAttribute?.('href') || '';
    if (!href) return null;
    let url;
    try { url = new URL(href, base).href; } catch (e) { return null; }
    const img = buscar(receta.portada) || ambito.querySelector('img');
    const portadaCruda = img?.getAttribute?.('src') || img?.getAttribute?.('data-src')
      || (img?.getAttribute?.('srcset') || '').split(',')[0]?.trim().split(' ')[0] || '';
    let portada = '';
    try { portada = portadaCruda ? new URL(portadaCruda, base).href : ''; } catch (e) {}
    portada = portadaProxy(portada);
    const textoEl = textoLimpio([...ambito.querySelectorAll('*')]
      .filter((n) => !n.children.length).map((n) => n.textContent).join(' ')
      || ambito.textContent || '');
    const tituloEl = buscar(receta.titulo);
    const alt = textoLimpio(img?.getAttribute?.('alt') || '');
    const altUtil = alt && !/^(backdrop|cover|portada|imagen|image|thumbnail|poster)$/i.test(alt) ? alt : '';
    // Título: receta, o el encabezado de la tarjeta (AnimeAV1 lo lleva en
    // <header>), o el alt útil; el texto entero de la tarjeta es el
    // último recurso (mezcla «hace X», episodio y contadores).
    const encabezado = ambito.querySelector?.('h1, h2, h3, h4, header');
    const tituloCrudo = textoLimpio(tituloEl?.textContent
      || encabezado?.textContent || altUtil || textoEl)
      .replace(/^ver\s+/i, '');
    const capituloEl = buscar(receta.capitulo);
    const cuandoEl = buscar(receta.cuando);
    const cuando = textoLimpio(cuandoEl?.textContent || '')
      || (textoEl.match(/hace\s+(?:un|una|\d+)\s+(?:minutos?|horas?|d[ií]as?|semanas?)/i)?.[0] || '');
    // Ficha: en AnimeAV1 /media/<slug>/<ep> -> /media/<slug>
    let fichaUrl = url;
    const mFicha = url.match(/^(https?:\/\/[^/]+\/media\/[^/?#]+)\/\d+\/?(?:[?#].*)?$/);
    if (mFicha) fichaUrl = mFicha[1];
    const item = normalizarItemFuente({
      titulo: limpiarTitulo(tituloCrudo, { url, fichaUrl }),
      // Solo se deduce el capítulo de la URL si es enlace de capítulo
      // (/leer/…-310_01, /media/<serie>/12): una ficha /manhwa/<slug>_<id>
      // no es el capítulo <id> (biblioteca de Manhwaweb, v1.7.2).
      capitulo: extraerCapitulo(textoLimpio(capituloEl?.textContent || textoEl),
        /\/(?:leer|read|ver|capitulo|chapter|episodio)\//i.test(url)
          || /\/media\/[^/]+\/\d+\/?(?:[?#].*)?$/.test(url) ? url : ''),
      cuando, url, fichaUrl, portada, texto: textoEl,
    }, fuente);
    return item;
  }
  function parsearFuente(html, fuente, opciones = {}) {
    // API JSON de Manhwaweb (su HTML es una SPA sin tarjetas).
    const crudo = String(html || '').trim();
    if (crudo.startsWith('{')) {
      try {
        const items = itemsManhwawebJson(JSON.parse(crudo), fuente);
        if (items.length) return items.map((it) => ({ ...it, portada: portadaProxy(it.portada) }));
      } catch (e) { /* no era JSON: se sigue como HTML/RSS */ }
    }
    const base = opciones.urlPagina || fuente.url;
    // Páginas siguientes de AnimeAV1: catálogo latest_released, con
    // fichas /media/<slug> sin episodio ni «hace X» (ver urlPaginaFuente).
    const esCatalogoAv1 = esAnimeAV1Fuente(fuente)
      && /\/catalogo(?:[?#]|$)/.test(String(opciones.urlPagina || ''));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let elementos = [];
    const sel = fuente.receta?.item;
    if (sel) {
      try { elementos = [...doc.querySelectorAll(sel)]; } catch (e) {
        throw new Error('El selector de elementos de la receta no es válido');
      }
    }
    if (!elementos.length && !fuente.manual) {
      elementos = [...doc.querySelectorAll('a[href]')];
    }
    const vistos = new Set(), items = [];
    // Tope de escaneo: la portada de AnimeAV1 trae cientos de enlaces
    // (comentarios, actividad) y recorrerlos todos bloqueaba el hilo.
    for (const el of elementos.slice(0, 300)) {
      const item = extraerDeElemento(el, fuente, base);
      if (!item) continue;
      // Por defecto solo novedades con capítulo/episodio en el enlace o texto.
      if (!fuente.manual && !item.capitulo && !esCatalogoAv1) continue;
      if (esAnimeAV1Fuente(fuente) && !fuente.manual && !esCatalogoAv1
        && !/\/media\/[^/]+\/\d+/.test(item.url)) continue;
      if (esCatalogoAv1 && !/\/media\/[^/?#]+\/?(?:[?#].*)?$/.test(item.url)) continue;
      // Enlaces a comentarios de la portada de AnimeAV1 (#comment-…):
      // no son novedades y duplican tarjetas sin portada.
      if (/#comment-/i.test(item.url)) continue;
      if (vistos.has(item.url)) continue;
      vistos.add(item.url);
      items.push(item);
      if (items.length >= 60) break;
    }
    if (items.length) return items;
    // RSS/Atom como respaldo (fuentes manuales con feed).
    const xml = new DOMParser().parseFromString(html, 'text/xml');
    const entradas = [...xml.querySelectorAll('item, entry')];
    for (const en of entradas) {
      const titulo = textoLimpio(en.querySelector('title')?.textContent || '');
      const link = en.querySelector('link')?.getAttribute?.('href')
        || textoLimpio(en.querySelector('link')?.textContent || '');
      const fecha = textoLimpio(en.querySelector('pubDate, updated, published')?.textContent || '');
      const item = normalizarItemFuente({
        titulo: limpiarTitulo(titulo, { url: link }), url: link, fichaUrl: link,
        cuando: fecha ? fechaCorta(Date.parse(fecha) || Date.now()) : '',
        texto: titulo,
      }, fuente);
      if (item && !vistos.has(item.url)) { vistos.add(item.url); items.push(item); }
      if (items.length >= 60) break;
    }
    return items;
  }

  // Una página de novedades con su enlace a la siguiente (si la hay).
  function parsearPaginaFuente(html, fuente, urlPagina) {
    const items = parsearFuente(html, fuente, { urlPagina });
    // La biblioteca de Manhwaweb dice si hay más con «next»: se respeta
    // para declarar el final sin pedir una página vacía de más.
    let hayMas = null;
    const crudoJson = String(html || '').trim();
    if (crudoJson.startsWith('{')) {
      try { hayMas = hayMasManhwawebJson(JSON.parse(crudoJson)); } catch (e) {}
    }
    let siguienteUrl = '';
    if (fuente.manual) {
      if (fuente.receta?.siguiente) {
        try {
          const docSig = new DOMParser().parseFromString(html, 'text/html');
          const n = docSig.querySelector(fuente.receta.siguiente);
          const href = n?.getAttribute?.('href') || n?.querySelector?.('a[href]')?.getAttribute('href') || '';
          if (href) siguienteUrl = new URL(href, urlPagina || fuente.url).href;
          if (!urlFuenteValida(siguienteUrl)) siguienteUrl = '';
        } catch (e) { siguienteUrl = ''; }
      }
      if (!siguienteUrl) {
        siguienteUrl = detectarSiguienteUrl(html, urlPagina || fuente.url);
      }
      if (siguienteUrl === (urlPagina || fuente.url)) siguienteUrl = '';
    }
    return { items, siguienteUrl, hayMas };
  }

  // --- Estado de novedades por fuente (caché offline) ---
  const CLAVE_CACHE = 'descubrirNovedadesV1';
  let cacheNovedades = (() => {
    try {
      const o = JSON.parse(localStorage.getItem(CLAVE_CACHE) || '{}');
      return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  })();
  let itemsActuales = [];
  let filtroTexto = '';
  let cargaSeq = 0, cargaCtrl = null;
  // v1.6.0: estado de paginación por fuente (solo en memoria). Al
  // cambiar de fuente se conserva lo cargado y la posición; recargar
  // (botón o tirar hacia abajo) vuelve a la primera página fresca.
  const estadosFuente = new Map();
  const estadoDe = (fuente) => {
    let e = estadosFuente.get(fuente.id);
    if (!e || e.huella !== huellaFuente(fuente)) {
      e = {
        huella: huellaFuente(fuente), items: [], pagina: 1,
        siguienteUrl: '', fin: false, finMotivo: '', errorMas: '',
        cargandoMas: false, estrategia: 0, visitadas: new Set(),
        scrollY: 0, ts: 0, primeraPagina: 0,
      };
      estadosFuente.set(fuente.id, e);
    }
    return e;
  };
  const huellaFuente = (fuente) => hashTexto(
    (urlLecturaFuente(fuente) || '') + '|' + (fuente.tipo || '')
    + '|' + JSON.stringify(fuente.receta || {}));
  function itemsDeCache(fuente) {
    const c = cacheNovedades[fuente.id];
    if (!c || !Array.isArray(c.items)) return null;
    // Si editaste URL/receta/tipo, la caché vieja ya no es de esta fuente.
    if (c.huella !== undefined && c.huella !== huellaFuente(fuente)) return null;
    const items = deduplicarItemsDescubrir(
      c.items.map((it) => normalizarItemFuente(it, fuente)).filter(Boolean));
    return items.length ? { ts: c.ts, items } : null;
  }

  // --- v1.9.0 bloque A: nuevo desde tu última visita ---
  // Registro local por fuente (descubrirVistos1) y ajuste futuro de ⚙
  // reflejado en descubrirAvisarNuevos ('0' = sin marcas ni badge;
  // ausente/'1' = activado). Solo cuenta la primera página de cada
  // fuente: las páginas siguientes son antiguas y no marcan nada.
  const CLAVE_VISTOS = 'descubrirVistos1';
  const CLAVE_AVISAR_NUEVOS = 'descubrirAvisarNuevos';
  let vistosDescubrir = (() => {
    try {
      return estadoVistosDescubrir(
        JSON.parse(localStorage.getItem(CLAVE_VISTOS) || 'null'));
    } catch (e) { return estadoVistosDescubrir(null); }
  })();
  const guardarVistos = () => {
    try {
      localStorage.setItem(CLAVE_VISTOS, JSON.stringify(vistosDescubrir));
    } catch (e) {}
  };
  const avisosNuevosActivados = () => {
    try { return localStorage.getItem(CLAVE_AVISAR_NUEVOS) !== '0'; }
    catch (e) { return true; }
  };
  // Visita en curso a la fuente activa: foto de lo nuevo al llegar
  // (las marcas se conservan durante la visita aunque ya se haya
  // marcado como visto por dentro) y tiempo visible acumulado.
  let panelDescubrirVisible = !enCarcasa;
  let visitaDescubrir = null;
  let ultimoBadgeEnviado = null;
  const documentoVisible = () => document.visibilityState !== 'hidden';
  const conteoCacheMemo = new Map();
  function conteoCacheFuente(fuente) {
    const registro = vistosDescubrir.fuentes[fuente.id];
    if (!registro) return 0; // primera visita: sin avalancha
    const cache = itemsDeCache(fuente);
    if (!cache) return 0;
    const firma = fuente.id + '|' + cache.ts + '|' + registro.ts
      + '|' + registro.claves.length;
    if (conteoCacheMemo.has(firma)) return conteoCacheMemo.get(firma);
    const total = nuevosDesdeUltimaVisita(cache.items, registro, true).total;
    if (conteoCacheMemo.size > 64) conteoCacheMemo.clear();
    conteoCacheMemo.set(firma, total);
    return total;
  }
  // Contador que se enseña en selector/cabecera: en la fuente activa
  // manda la foto de la visita; en el resto, su caché frente al registro.
  function conteoNuevosFuente(fuente) {
    if (!avisosNuevosActivados()) return 0;
    if (fuente.id === fuenteActivaId && visitaDescubrir
      && visitaDescubrir.fuenteId === fuente.id) {
      return visitaDescubrir.clavesNuevas.size;
    }
    return conteoCacheFuente(fuente);
  }
  // Total para el badge de la carcasa: lo aún no marcado como visto.
  // Protocolo para el coordinador (shell/indicador):
  //   {source:'anime-biblioteca', type:'descubrir-nuevos',
  //    total:Number, porFuente:{[fuenteId]:Number}}
  // Se reenvía solo cuando el total cambia (o al forzar).
  function avisarBadgeDescubrir(forzar = false) {
    if (!enCarcasa) return;
    const porFuente = {};
    let total = 0;
    for (const fuente of fuentes()) {
      let n = 0;
      if (avisosNuevosActivados()) {
        n = (fuente.id === fuenteActivaId && visitaDescubrir
          && visitaDescubrir.fuenteId === fuente.id)
          ? (visitaDescubrir.marcada ? 0 : visitaDescubrir.clavesNuevas.size)
          : conteoCacheFuente(fuente);
      }
      porFuente[fuente.id] = n;
      total += n;
    }
    if (!forzar && total === ultimoBadgeEnviado) return;
    ultimoBadgeEnviado = total;
    parent.postMessage({
      source: 'anime-biblioteca', type: 'descubrir-nuevos',
      total, porFuente,
    }, location.origin);
  }
  function pintarCabeceraFuente() {
    const fuente = fuenteActiva();
    const contador = $('contadorNuevos');
    const actualizado = $('actualizadoCache');
    if (!contador || !actualizado) return;
    const n = fuente ? conteoNuevosFuente(fuente) : 0;
    contador.hidden = !(n > 0);
    contador.textContent = n > 0
      ? `${n} nuevo${n === 1 ? '' : 's'} desde tu última visita` : '';
    const ts = fuente
      ? (estadosFuente.get(fuente.id)?.ts
        || cacheNovedades[fuente.id]?.ts || 0) : 0;
    const texto = ts ? textoActualizadoCache(ts) : '';
    actualizado.textContent = texto
      ? texto + (cacheEsVieja(ts)
        ? ' · caché vieja, puede estar desactualizada' : '') : '';
    actualizado.classList.toggle('vieja', !!ts && cacheEsVieja(ts));
  }
  function programarMarcadoVistos() {
    const v = visitaDescubrir;
    if (!v || v.marcada || !v.visibleDesde) return;
    clearTimeout(v.temporizador);
    const falta = Math.max(0, MS_MARCAR_VISTOS - v.visibleAcumulado);
    v.temporizador = setTimeout(() => {
      if (visitaDescubrir !== v || !v.visibleDesde) return;
      v.visibleAcumulado += Date.now() - v.visibleDesde;
      v.visibleDesde = Date.now();
      if (debeMarcarVistos(v.visibleAcumulado, 'temporizador')) {
        marcarVisitaDescubrir();
      }
    }, falta);
  }
  function asegurarVisitaDescubrir(fuente) {
    if (visitaDescubrir?.fuenteId === fuente.id) return visitaDescubrir;
    visitaDescubrir = {
      fuenteId: fuente.id,
      primeraVez: !vistosDescubrir.fuentes[fuente.id],
      clavesNuevas: new Set(),
      clavesPrimeraPagina: new Set(),
      itemsPrimeraPagina: new Map(),
      visibleAcumulado: 0,
      visibleDesde: panelDescubrirVisible && documentoVisible()
        ? Date.now() : null,
      marcada: false,
      pendienteReiniciar: false,
      temporizador: 0,
    };
    programarMarcadoVistos();
    return visitaDescubrir;
  }
  function marcarVisitaDescubrir() {
    const v = visitaDescubrir;
    if (!v || v.marcada) return;
    v.marcada = true;
    clearTimeout(v.temporizador);
    vistosDescubrir = marcarVistosDescubrir(vistosDescubrir, v.fuenteId,
      [...v.itemsPrimeraPagina.values()]);
    guardarVistos();
    // Las marcas de tarjeta/contador se conservan esta visita; el
    // badge de la carcasa sí se apaga porque ya lo has visto.
    pintarCabeceraFuente();
    avisarBadgeDescubrir();
  }
  function acumularVisibleDescubrir() {
    const v = visitaDescubrir;
    if (v?.visibleDesde) {
      v.visibleAcumulado += Date.now() - v.visibleDesde;
      v.visibleDesde = null;
    }
    if (v) clearTimeout(v.temporizador);
  }
  // Salir del panel o cambiar de fuente tras haberla visto la marca;
  // pasar de refilón no. Al volver tras marcar, visita nueva sin marcas.
  function finalizarVisitaDescubrir(motivo = 'salir') {
    const v = visitaDescubrir;
    if (!v) return;
    acumularVisibleDescubrir();
    if (!v.marcada && debeMarcarVistos(v.visibleAcumulado, motivo)) {
      marcarVisitaDescubrir();
    }
    if (motivo === 'cambiar') visitaDescubrir = null;
    else if (v.marcada) v.pendienteReiniciar = true;
  }
  function registrarPrimeraPagina(fuente, items) {
    if (!fuente) { pintarCabeceraFuente(); avisarBadgeDescubrir(); return; }
    const v = asegurarVisitaDescubrir(fuente);
    const lista = deduplicarItemsDescubrir(items || []);
    for (const item of lista) {
      const clave = identidadNovedad(item);
      if (!clave) continue;
      v.clavesPrimeraPagina.add(clave);
      v.itemsPrimeraPagina.set(clave, item);
    }
    if (lista.length && v.primeraVez) {
      // Siembra inmediata: la primera visita nunca marca avalancha,
      // ni siquiera lo que traiga la actualización de esta visita.
      vistosDescubrir = marcarVistosDescubrir(
        vistosDescubrir, fuente.id, lista);
      guardarVistos();
    } else if (lista.length) {
      const nuevos = nuevosDesdeUltimaVisita(
        lista, vistosDescubrir.fuentes[fuente.id], true);
      let hayNuevos = false;
      for (const clave of nuevos.claves) {
        if (!v.clavesNuevas.has(clave)) hayNuevos = true;
        v.clavesNuevas.add(clave);
      }
      // Recargar tras haber marcado y que entre algo nuevo: vuelve a
      // contar como no visto hasta que pase el tiempo de marcado.
      if (hayNuevos && v.marcada) {
        v.marcada = false;
        v.pendienteReiniciar = false;
        v.visibleAcumulado = 0;
        if (panelDescubrirVisible && documentoVisible()) {
          v.visibleDesde = Date.now();
        }
        programarMarcadoVistos();
      }
    }
    pintarMenuFuentes();
    pintarCabeceraFuente();
    avisarBadgeDescubrir();
  }
  function fijarPanelDescubrirVisible(visible) {
    const era = panelDescubrirVisible;
    panelDescubrirVisible = visible === true;
    if (era === panelDescubrirVisible) {
      if (panelDescubrirVisible && visitaDescubrir
        && !visitaDescubrir.visibleDesde && documentoVisible()) {
        visitaDescubrir.visibleDesde = Date.now();
        programarMarcadoVistos();
      }
      return;
    }
    if (!panelDescubrirVisible) {
      finalizarVisitaDescubrir('salir');
      return;
    }
    const fuente = fuenteActiva();
    if (fuente && visitaDescubrir?.pendienteReiniciar) {
      const items = [...visitaDescubrir.itemsPrimeraPagina.values()];
      visitaDescubrir = null;
      registrarPrimeraPagina(fuente, items);
      pintarItems();
    } else if (visitaDescubrir && documentoVisible()) {
      visitaDescubrir.visibleDesde = Date.now();
      programarMarcadoVistos();
    }
    avisarBadgeDescubrir();
  }
  addEventListener('anime-biblioteca:panel-visible', (e) => {
    if (e.detail?.panel && e.detail.panel !== 'descubrir') return;
    fijarPanelDescubrirVisible(e.detail?.visible === true);
  });
  document.addEventListener('visibilitychange', () => {
    if (!documentoVisible()) {
      acumularVisibleDescubrir();
      const v = visitaDescubrir;
      if (v && !v.marcada
        && debeMarcarVistos(v.visibleAcumulado, 'salir')) {
        marcarVisitaDescubrir();
        v.pendienteReiniciar = true;
      }
    } else if (panelDescubrirVisible && visitaDescubrir
      && !visitaDescubrir.visibleDesde) {
      visitaDescubrir.visibleDesde = Date.now();
      programarMarcadoVistos();
    }
  });
  addEventListener('pagehide', () => finalizarVisitaDescubrir('salir'));
  addEventListener('storage', (e) => {
    if (e.key === CLAVE_AVISAR_NUEVOS) {
      pintarMenuFuentes();
      pintarCabeceraFuente();
      pintarItems();
      avisarBadgeDescubrir(true);
    } else if (e.key === CLAVE_VISTOS) {
      try {
        vistosDescubrir = estadoVistosDescubrir(
          JSON.parse(e.newValue || 'null'));
      } catch (err) {}
      pintarMenuFuentes();
      pintarCabeceraFuente();
      avisarBadgeDescubrir();
    }
  });
  // La edad de la caché se refresca sola si dejas Descubrir abierto.
  setInterval(() => {
    if (panelDescubrirVisible && documentoVisible()) pintarCabeceraFuente();
  }, 60000);
  // ¿Esta fuente puede seguir paginando desde su estado actual?
  function puedeCargarMas(fuente, e) {
    if (!fuente || !e || e.fin || !e.items.length) return false;
    if (e.items.length >= MAX_ITEMS_DESCUBRIR) return false;
    if (esAnimeAV1Fuente(fuente) || esManhwawebFuente(fuente)) return true;
    return !!(e.siguienteUrl || urlPaginaFuente(fuente, e.pagina + 1));
  }
  function pintarCargarMas() {
    const zona = $('cargarMasZona'), btn = $('btnCargarMas'), txt = $('estadoMas');
    if (!zona || !btn || !txt) return;
    const fuente = fuenteActiva();
    const e = fuente ? estadosFuente.get(fuente.id) : null;
    if (!fuente || !e || !itemsActuales.length) { zona.hidden = true; return; }
    zona.hidden = false;
    btn.disabled = e.cargandoMas;
    btn.setAttribute('aria-busy', String(!!e.cargandoMas));
    if (e.cargandoMas) {
      btn.textContent = 'Cargando más…';
      txt.textContent = `Cargando más de ${fuente.nombre}…`;
    } else if (e.errorMas) {
      btn.textContent = 'Reintentar';
      txt.textContent = e.errorMas;
    } else if (e.fin) {
      btn.hidden = true;
      txt.textContent = e.finMotivo
        || `Has llegado al final de ${fuente.nombre}.`;
      return;
    } else if (!puedeCargarMas(fuente, e)) {
      btn.hidden = true;
      txt.textContent = fuente.manual
        ? 'Esta fuente no ofrece más páginas.'
        : `Has llegado al final de ${fuente.nombre}.`;
      return;
    } else {
      btn.textContent = 'Cargar más';
      txt.textContent = `${itemsActuales.length} series cargadas. Baja para seguir viendo más.`;
    }
    btn.hidden = false;
  }
  // Devuelve {ok:true} si la fuente respondió, {ok:false, conCache} si
  // falló (conCache = se muestra lo guardado). Los llamantes antiguos lo
  // ignoran; lo usa el pull-to-refresh (window.__recargarPanel).
  // Siempre vuelve a la primera página con datos frescos.
  // Si el centinela ya está dentro del margen (página corta o fuente
  // recién cambiada), el observador puede no disparar porque no hay
  // cambio de intersección: se comprueba a mano tras cada carga.
  function quizaCargarMas(seq) {
    if (filtroTexto) return;
    const fuente = fuenteActiva();
    const e = fuente ? estadosFuente.get(fuente.id) : null;
    if (!fuente || !e || e.cargandoMas || e.errorMas
      || !puedeCargarMas(fuente, e)) return;
    const centinela = $('centinelaMas');
    if (!centinela
      || centinela.getBoundingClientRect().top >= innerHeight + 700) return;
    setTimeout(() => { if (seq === cargaSeq) cargarMas(); }, 60);
  }
  async function cargarFuente(forzar = false) {
    const fuente = fuenteActiva();
    if (!fuente) {
      cargaSeq++; cargaCtrl?.abort();
      finalizarVisitaDescubrir('cambiar');
      itemsActuales = [];
      pintarMenuFuentes();
      pintarCabeceraFuente();
      pintarItems();
      pintarCargarMas();
      avisarBadgeDescubrir();
      estado('');
      return { ok: false, conCache: false };
    }
    const seq = ++cargaSeq;
    cargaCtrl?.abort();
    cargaCtrl = new AbortController();
    pintarMenuFuentes();
    const e = estadoDe(fuente);
    e.cargandoMas = false; e.errorMas = '';
    const cache = itemsDeCache(fuente);
    if (cache && !forzar) {
      itemsActuales = cache.items;
      e.items = cache.items; e.pagina = 1; e.fin = false; e.finMotivo = '';
      e.primeraPagina = cache.items.length; e.ts = cache.ts;
      registrarPrimeraPagina(fuente, cache.items);
      pintarItems();
      estado(`${fuente.nombre}: ${textoEdadCache(cache.ts)
        || 'lo guardado el ' + fechaCorta(cache.ts)}; actualizando…`);
    } else if (!cache && !itemsActuales.length) {
      itemsActuales = [];
      pintarEsqueletos();
      estado(`Cargando ${fuente.nombre}…`);
    }
    pintarCargarMas();
    try {
      const url1 = urlLecturaFuente(fuente);
      const html = await traerTexto(url1, { signal: cargaCtrl.signal });
      if (seq !== cargaSeq) return { ok: true }; // otra carga más nueva manda
      const { items, siguienteUrl, hayMas } = parsearPaginaFuente(html, fuente, url1);
      if (!items.length) {
        const err = new Error(fuente.manual
          ? 'La receta no detectó ninguna serie en esa página. Revisa los selectores con «Probar».'
          : `${fuente.nombre} no devolvió series reconocibles; puede haber cambiado su página.`);
        err.code = 'SIN_ITEMS';
        throw err;
      }
      const fusion = fusionarItemsDescubrir([], items);
      itemsActuales = fusion.items;
      Object.assign(e, {
        items: fusion.items, pagina: 1, siguienteUrl,
        fin: hayMas === false,
        finMotivo: hayMas === false
          ? `Has llegado al final de ${fuente.nombre}.` : '',
        errorMas: '', estrategia: 0,
        visitadas: new Set([url1]), scrollY: 0, ts: Date.now(),
        primeraPagina: fusion.items.length,
      });
      // Solo la primera página va a la caché offline: las extra no
      // deben resucitar datos viejos al reabrir.
      cacheNovedades[fuente.id] = {
        ts: Date.now(), huella: huellaFuente(fuente), items: fusion.items,
      };
      try { localStorage.setItem(CLAVE_CACHE, JSON.stringify(cacheNovedades)); } catch (err) {}
      registrarPrimeraPagina(fuente, fusion.items);
      // La edad ya se ve en la cabecera de la fuente; no duplicarla.
      estado('');
      pintarItems();
      pintarCargarMas();
      guardarCacheReconocidos();
      quizaCargarMas(seq);
      return { ok: true };
    } catch (err) {
      if (seq !== cargaSeq || err?.name === 'AbortError') return { ok: true };
      const msg = mensajeErrorFuente(err, fuente.nombre).texto;
      if (cache) {
        itemsActuales = cache.items;
        e.items = cache.items; e.pagina = 1; e.fin = false;
        e.primeraPagina = cache.items.length; e.ts = cache.ts;
        registrarPrimeraPagina(fuente, cache.items);
        pintarItems();
        estadoConReintento(`${msg} Se muestra ${textoEdadCache(cache.ts)
          || 'lo guardado el ' + fechaCorta(cache.ts)}.`,
          () => cargarFuente(true), fuente.url);
      } else if (itemsActuales.length && e.items.length) {
        // Recarga fallida con tarjetas ya en pantalla: no se borra nada.
        pintarItems();
        estadoConReintento(`${msg} Se mantiene lo ya cargado.`,
          () => cargarFuente(true), fuente.url);
      } else {
        itemsActuales = [];
        pintarItems();
        estadoConReintento(msg, () => cargarFuente(true), fuente.url);
      }
      pintarCargarMas();
      return { ok: false, conCache: !!cache || itemsActuales.length > 0 };
    }
  }
  // Scroll infinito: pide la siguiente página y la añade poco a poco.
  // Cambiar de fuente cancela la petición en curso (cargaSeq + abort).
  async function cargarMas() {
    const fuente = fuenteActiva();
    if (!fuente) return { ok: false };
    const e = estadoDe(fuente);
    if (e.cargandoMas || !puedeCargarMas(fuente, e)) return { ok: false };
    const seq = cargaSeq;
    e.cargandoMas = true; e.errorMas = '';
    pintarCargarMas();
    const ctrl = new AbortController();
    const alAbortar = () => ctrl.abort();
    cargaCtrl?.signal?.addEventListener?.('abort', alAbortar, { once: true });
    try {
      // Manhwaweb: si una estrategia devuelve la misma página (la API
      // ignora el parámetro), se prueba la siguiente antes de rendirse.
      for (;;) {
        const siguiente = e.pagina + 1;
        let url;
        if (esManhwawebFuente(fuente)) {
          // Biblioteca: paginación conocida (page=inicial+N, filtros y
          // orden conservados); las estrategias son solo para novedades.
          url = esBibliotecaManhwaweb(urlLecturaFuente(fuente))
            ? urlPaginaFuente(fuente, siguiente)
            : urlPaginaFuente(fuente, siguiente,
              ESTRATEGIAS_MANHWAWEB[e.estrategia] || 'page');
        } else if (fuente.manual && e.siguienteUrl) {
          url = e.siguienteUrl;
        } else {
          url = urlPaginaFuente(fuente, siguiente);
        }
        if (!url || e.visitadas.has(url)) {
          e.fin = true;
          e.finMotivo = fuente.manual
            ? 'Esta fuente no ofrece más páginas.'
            : `Has llegado al final de ${fuente.nombre}.`;
          break;
        }
        let html;
        try {
          html = await traerTexto(url, { signal: ctrl.signal });
        } catch (err) {
          // Si una estrategia de paginación da error HTTP (p. ej. la
          // API no acepta ese parámetro), se prueba la siguiente en
          // vez de enseñar «No se pudo cargar más» a la primera.
          if (esManhwawebFuente(fuente)
            && !esBibliotecaManhwaweb(urlLecturaFuente(fuente))
            && err?.name !== 'AbortError' && err?.code !== 'FUENTE_429') {
            if (e.estrategia < ESTRATEGIAS_MANHWAWEB.length - 1) {
              e.estrategia++;
              continue;
            }
            // Comprobado en directo (22-12-2026): /latest/new-manhwa
            // ignora page/p y /latest/new-manhwa/2 da 404. Es el final
            // real de las novedades, no un error de carga.
            e.fin = true;
            e.finMotivo = 'Manhwaweb solo publica las últimas novedades '
              + 'en una tanda; no hay página siguiente. Para seguir '
              + 'explorando, añade su biblioteca como fuente.';
            break;
          }
          throw err;
        }
        if (seq !== cargaSeq || fuenteActivaId !== fuente.id) return { ok: false };
        const pagina = parsearPaginaFuente(html, fuente, url);
        const fusion = fusionarItemsDescubrir(e.items, pagina.items);
        if (fusion.anadidos > 0 || fusion.actualizados.length) {
          const desde = e.items.length;
          e.items = fusion.items;
          itemsActuales = fusion.items;
          e.pagina = siguiente;
          e.siguienteUrl = pagina.siguienteUrl || '';
          e.visitadas.add(url);
          // e.ts es la edad de la primera página/caché: cargar más
          // no rejuvenece las novedades ya enseñadas.
          if (fusion.limitado) {
            e.fin = true;
            e.finMotivo = `Ya hay ${MAX_ITEMS_DESCUBRIR} series cargadas de ${fuente.nombre}; `
              + 'recarga para empezar de nuevo y cuidar la memoria.';
          } else if (!pagina.items.length || pagina.hayMas === false) {
            e.fin = true;
            e.finMotivo = `Has llegado al final de ${fuente.nombre}.`;
          }
          // Misma ficha con capítulo más reciente: la marca «Nuevo»
          // de la primera página se traslada a la identidad nueva;
          // lo antiguo de páginas siguientes nunca se marca.
          const v = visitaDescubrir;
          if (v?.fuenteId === fuente.id) {
            for (const { antes, despues } of fusion.actualizados) {
              const claveAntes = identidadNovedad(antes);
              const claveDespues = identidadNovedad(despues);
              if (v.clavesPrimeraPagina.has(claveAntes)) {
                v.clavesPrimeraPagina.delete(claveAntes);
                v.clavesPrimeraPagina.add(claveDespues);
                v.itemsPrimeraPagina.delete(claveAntes);
                v.itemsPrimeraPagina.set(claveDespues, despues);
                if (v.clavesNuevas.has(claveAntes)) {
                  v.clavesNuevas.delete(claveAntes);
                  v.clavesNuevas.add(claveDespues);
                }
              }
            }
          }
          if (fusion.actualizados.length) pintarItems();
          else pintarAnadidos(fusion.items.slice(desde));
          guardarCacheReconocidos();
          break;
        }
        // Página repetida o vacía.
        if (esManhwawebFuente(fuente)
          && !esBibliotecaManhwaweb(urlLecturaFuente(fuente))
          && e.estrategia < ESTRATEGIAS_MANHWAWEB.length - 1) {
          e.estrategia++;
          continue;
        }
        e.fin = true;
        e.finMotivo = esManhwawebFuente(fuente)
          && !esBibliotecaManhwaweb(urlLecturaFuente(fuente))
          ? 'Manhwaweb solo publica las últimas novedades en una tanda; '
            + 'no hay página siguiente. Para seguir explorando, añade '
            + 'su biblioteca como fuente.'
          : `Has llegado al final de ${fuente.nombre}.`;
        break;
      }
      return { ok: true };
    } catch (err) {
      if (seq !== cargaSeq || err?.name === 'AbortError') return { ok: false };
      e.errorMas = mensajeErrorFuente(err, fuente.nombre).texto
        + ' Lo ya cargado se mantiene.';
      return { ok: false };
    } finally {
      cargaCtrl?.signal?.removeEventListener?.('abort', alAbortar);
      e.cargandoMas = false;
      if (seq === cargaSeq) {
        pintarCargarMas();
        quizaCargarMas(seq);
      }
    }
  }

  // --- Pintar menú de fuentes y tarjetas ---
  let firmaMenuFuentes = '';
  function pintarMenuFuentes() {
    const menu = $('menuFuentes');
    const lista = fuentes();
    // Sin cambios (fuentes, activa, contadores) no se reconstruye:
    // registrar la primera página lo pide varias veces por carga y
    // recrear los botones robaría el foco del selector.
    const firma = lista.map((f) => f.id + ':' + f.nombre + ':'
      + conteoNuevosFuente(f)).join('|') + '#' + fuenteActivaId;
    if (firma === firmaMenuFuentes && menu.children.length) return;
    firmaMenuFuentes = firma;
    menu.textContent = '';
    for (const f of lista) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.dataset.fuente = f.id;
      const nombre = document.createElement('span');
      nombre.textContent = f.nombre;
      b.append(nombre);
      const nuevos = conteoNuevosFuente(f);
      if (nuevos > 0) {
        const badge = document.createElement('span');
        badge.className = 'badge-fuente';
        badge.textContent = nuevos > 99 ? '99+' : String(nuevos);
        badge.setAttribute('aria-hidden', 'true');
        b.append(badge);
      }
      b.setAttribute('aria-label', nuevos > 0
        ? `${f.nombre}, ${nuevos} nuevo${nuevos === 1 ? '' : 's'} desde tu última visita`
        : f.nombre);
      const activa = f.id === fuenteActivaId;
      b.classList.toggle('activo', activa);
      b.setAttribute('aria-selected', String(activa));
      b.tabIndex = activa ? 0 : -1;
      b.addEventListener('click', () => cambiarFuente(f.id));
      menu.append(b);
    }
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'fuente-anadir';
    add.textContent = '＋ Fuente';
    add.setAttribute('aria-label', 'Añadir una fuente manual');
    add.addEventListener('click', () => abrirFormularioFuente(null));
    menu.append(add);
  }
  function cambiarFuente(id) {
    if (id === fuenteActivaId) return;
    // Cambiar de fuente tras haberla visto la marca como vista.
    finalizarVisitaDescubrir('cambiar');
    // Guardar posición y cancelar cualquier «cargar más» en curso.
    const anterior = fuenteActiva();
    if (anterior) {
      const eAnt = estadosFuente.get(anterior.id);
      if (eAnt) {
        eAnt.scrollY = document.scrollingElement?.scrollTop || 0;
        eAnt.cargandoMas = false;
      }
    }
    cargaSeq++;
    cargaCtrl?.abort();
    fuenteActivaId = id;
    estadoFuentes.activa = id;
    guardarFuentes();
    if (PrefsDesc && prefsDesc) {
      const nuevas = PrefsDesc.leer();
      nuevas.descubrir.fuente = id;
      prefsDesc = PrefsDesc.guardar(nuevas);
    }
    // La búsqueda no se queda pegada al cambiar de fuente.
    filtroTexto = '';
    $('buscador').value = '';
    const fuente = fuenteActiva();
    const e = fuente ? estadosFuente.get(fuente.id) : null;
    // Volver a una fuente ya explorada: se conserva lo cargado y la
    // posición, sin volver a pedir la primera página.
    if (fuente && e && e.items.length && e.huella === huellaFuente(fuente)) {
      itemsActuales = e.items;
      registrarPrimeraPagina(fuente,
        e.items.slice(0, e.primeraPagina || e.items.length));
      pintarItems();
      pintarCargarMas();
      estado(`Novedades de ${fuente.nombre} · ${e.items.length} cargadas`
        + (e.ts ? ` · ${textoActualizadoCache(e.ts).toLowerCase()}` : '')
        + '. Recarga para ver las últimas.');
      const y = e.scrollY || 0;
      requestAnimationFrame(() => {
        if (document.scrollingElement) document.scrollingElement.scrollTop = y;
      });
      return;
    }
    cargarFuente();
  }
  function estadoBoton(m, rec = reconocer(m)) {
    const nombre = rec.exacta[0]?.serie?.title || tituloDe(m);
    if (anadiendo.has(claveMedia(m))) {
      return { icono: '…', clase: 'cargando', deshabilitado: true, etiqueta: `Añadiendo ${nombre}…` };
    }
    if (ambiguos.has(claveMedia(m))) {
      return { icono: '?', clase: 'ambiguo', deshabilitado: true, etiqueta: `Sin confirmar si ${nombre} se añadió: revisa Anime` };
    }
    if (enTodasLasListas(m) || (rec.exacta.length && misListas.length <= 1)) {
      const donde = rec.exacta.map(({ lista }) => lista.name).join(', ');
      return { icono: '✓', clase: 'en-lista', deshabilitado: true, etiqueta: `En tu lista${donde ? ' (' + donde + ')' : ''}: ${nombre}` };
    }
    if (rec.exacta.length) {
      const donde = rec.exacta.map(({ lista }) => lista.name).join(', ');
      return { icono: '✓', clase: 'en-lista', deshabilitado: false, etiqueta: `Ya está en ${donde}. Añadir ${nombre} a otra lista` };
    }
    if (listaCargada === false) {
      return { icono: '+', clase: '', deshabilitado: true,
        etiqueta: 'Tu lista de Anime no está cargada: inicia sesión en Anime para añadir y reconocer' };
    }
    if (!matchingListo) {
      const cache = cacheReconocidos[claveMedia(m)];
      if (cache?.estado === 'exacta') {
        return { icono: '✓', clase: 'en-lista cargando', deshabilitado: true,
          etiqueta: `En tu lista: ${cache.titulo} (comprobando…)` };
      }
      return { icono: '…', clase: 'cargando', deshabilitado: true,
        etiqueta: `Comprobando si ya tienes ${cache?.titulo || nombre}…` };
    }
    if (rec.franquicia.length) {
      return { icono: '+', clase: 'franquicia', deshabilitado: false,
        etiqueta: `Ya tienes «${rec.franquicia[0].serie.title}». Añadir ${nombre} como entrada separada` };
    }
    if (rec.otroFormato.length) {
      const otro = rec.otroFormato[0];
      return { icono: '+', clase: 'franquicia', deshabilitado: false,
        etiqueta: `Ya tienes ${nombreCategoria(categoriaEntrada(otro.serie, otro.lista))} («${otro.serie.title}»). Añadir ${nombre} a tu lista` };
    }
    return { icono: '+', clase: '', deshabilitado: false, etiqueta: `Añadir ${nombre} a mi lista` };
  }
  const etiquetaCapitulo = (item) => item.capitulo
    ? (item.tipo === 'ANIME' ? 'Episodio ' : 'Capítulo ') + item.capitulo : '';
  function tarjeta(item) {
    const m = mediaDeItem(item);
    porId.set(claveMedia(m), m);
    const rec = reconocer(m);
    const cache = !matchingListo ? cacheReconocidos[claveMedia(m)] : null;
    const t = rec.exacta[0]?.serie?.title
      || (cache?.estado === 'exacta' ? cache.titulo : item.titulo);
    const vinculada = !!aliasDesc[claveAlias(m)];
    const b = estadoBoton(m, rec);
    const meta = [etiquetaCapitulo(item), item.cuando].filter(Boolean).join(' · ');
    const esNuevo = avisosNuevosActivados()
      && visitaDescubrir?.fuenteId === fuenteActivaId
      && visitaDescubrir.clavesNuevas.has(identidadNovedad(item));
    return `<article class="tarjeta${esNuevo ? ' es-nuevo' : ''}">
      <a class="portada" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer"
        aria-label="Abrir ${esc(t)} en ${esc(fuenteActiva()?.nombre || 'la fuente')}${esNuevo ? ' (nuevo desde tu última visita)' : ''}">
      ${item.portada ? `<img src="${esc(item.portada)}" alt="" width="200" height="300" loading="lazy" decoding="async" fetchpriority="low" referrerpolicy="no-referrer">` : ''}
      <span class="tipo-badge">${esc(item.tipo === 'ANIME' ? 'Anime' : item.tipo === 'NOVELA' ? 'Novela' : item.tipo === 'MANHWA' ? 'Manhwa' : 'Manga')}</span>${esNuevo ? '<span class="nuevo-badge">Nuevo</span>' : ''}</a>
      <div class="info"><h3 class="titulo"><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a></h3>
      <div class="meta">${esc(meta)}</div>
      ${!rec.exacta.length && rec.franquicia.length
        ? `<div class="ya-tienes">Ya tienes «${esc(rec.franquicia[0].serie.title)}»</div>`
        : !rec.exacta.length && rec.otroFormato.length
          ? `<div class="ya-tienes">Ya tienes ${esc(nombreCategoria(categoriaEntrada(rec.otroFormato[0].serie, rec.otroFormato[0].lista)))} «${esc(rec.otroFormato[0].serie.title)}»</div>`
          : !matchingListo && cache?.estado === 'franquicia' && cache.base
            ? `<div class="ya-tienes">Ya tienes «${esc(cache.base)}»</div>` : ''}
      ${vinculada
        ? `<button type="button" class="vincular" data-desvincular="${claveMedia(m)}">Vinculada a «${esc(rec.exacta[0]?.serie?.title || aliasDesc[claveAlias(m)].titulo || '')}» · Desvincular</button>`
        : !rec.exacta.length && matchingListo
          ? `<button type="button" class="vincular" data-vincular="${claveMedia(m)}">¿Ya la tienes? Vincular</button>` : ''}
      <div class="acciones-tarjeta">
      <button type="button" class="anadir ${b.clase}" data-key="${claveMedia(m)}"
        ${b.deshabilitado ? 'disabled' : ''} ${!enCarcasa && !b.deshabilitado ? 'aria-disabled="true"' : ''}
        aria-label="${esc(b.etiqueta)}" title="${esc(b.etiqueta)}"><span aria-hidden="true">${esc(b.icono)}</span></button>
      ${menuActivo() ? `<button type="button" class="menu-btn" data-key="${claveMedia(m)}"
        aria-haspopup="menu" aria-label="Más acciones: ${esc(t)}">⋯</button>` : ''}
      </div>
      </div></article>`;
  }
  // Pintado progresivo: la primera tanda sale al instante y el resto
  // entra poco a poco, una tanda por frame, sin bloquear scroll ni
  // swipe. Si cambia de fuente/filtro a mitad, la generación anterior
  // se cancela y no pinta nada más.
  let pintarSeq = 0;
  const TANDA_TARJETAS = 6;
  function pintarEsqueletos(n = 9) {
    const caja = $('novedades');
    if (!caja) return;
    pintarSeq++;
    porId.clear();
    $('titFuente').textContent = fuenteActiva()
      ? fuenteActiva().nombre : 'Descubrir';
    caja.innerHTML = Array.from({ length: n }, () =>
      '<article class="tarjeta esqueleto" aria-hidden="true">'
      + '<div class="portada"></div><div class="info">'
      + '<div class="esqueleto-linea ancha"></div>'
      + '<div class="esqueleto-linea corta"></div>'
      + '</div></article>').join('');
  }
  // Buscador: texto base cacheado por item (título/slug/capítulo) y
  // nombre visible solo si hace falta, con el reconocimiento ya
  // cacheado en el índice; nada de recorrer las 490 por tarjeta.
  const busquedaCache = new WeakMap();
  function coincideFiltroDescubrir(item, q) {
    if (!q) return true;
    let base = busquedaCache.get(item);
    if (!base) {
      base = textoBusquedaDescubrir(item);
      busquedaCache.set(item, base);
    }
    if (base.includes(q)) return true;
    if (normFuerte(fuenteActiva()?.nombre || '').includes(q)) return true;
    const m = mediaDeItem(item);
    const visible = reconocer(m).exacta[0]?.serie?.title
      || cacheReconocidos[claveMedia(m)]?.titulo || '';
    return !!visible && normFuerte(visible).includes(q);
  }
  function pintarItems() {
    const caja = $('novedades');
    if (!caja) return;
    const seq = ++pintarSeq;
    porId.clear();
    const q = normFuerte(filtroTexto);
    const visibles = itemsActuales.filter(
      (it) => coincideFiltroDescubrir(it, q));
    $('titFuente').textContent = fuenteActiva()
      ? fuenteActiva().nombre : 'Descubrir';
    pintarCabeceraFuente();
    if (!visibles.length) {
      if (!fuenteActiva()) {
        caja.innerHTML = `<div class="vacio vacio-fuentes">
          <p><strong>No tienes ninguna fuente en Descubrir.</strong></p>
          <p>Añade una página de novedades o restaura las de serie.</p>
          <div class="fuente-botones">
            <button type="button" class="fuente-guardar" data-vacio-anadir>＋ Añadir fuente</button>
            <button type="button" class="selector-cancelar" data-vacio-restaurar>Restaurar AnimeAV1 y Manhwaweb</button>
          </div></div>`;
        caja.querySelector('[data-vacio-anadir]')?.addEventListener('click',
          () => abrirFormularioFuente(null));
        caja.querySelector('[data-vacio-restaurar]')?.addEventListener('click',
          () => restaurarFuentesDefecto());
        pintarCargarMas();
        return;
      }
      caja.innerHTML = `<p class="vacio">${itemsActuales.length
        ? 'Nada coincide con ese filtro en esta fuente.'
        : 'Todavía no hay series cargadas de esta fuente.'}</p>`;
      pintarCargarMas();
      return;
    }
    let i = 0;
    const tanda = () => {
      if (seq !== pintarSeq) return; // fuente/filtro cambiado: cancelar
      const trozo = visibles.slice(i, i + TANDA_TARJETAS);
      const html = trozo.map(tarjeta).join('');
      if (i === 0) caja.innerHTML = html;
      else caja.insertAdjacentHTML('beforeend', html);
      i += trozo.length;
      if (i < visibles.length) requestAnimationFrame(tanda);
      else pintarCargarMas();
    };
    tanda();
  }
  // Añade solo las tarjetas de la página nueva, en tandas por frame,
  // sin repintar ni perder el scroll de lo ya cargado.
  function pintarAnadidos(nuevos) {
    const caja = $('novedades');
    if (!caja || !nuevos?.length) { pintarCargarMas(); return; }
    const q = normFuerte(filtroTexto);
    const visibles = nuevos.filter((it) => coincideFiltroDescubrir(it, q));
    if (!visibles.length) { pintarCargarMas(); return; }
    // Si la rejilla mostraba el vacío del filtro, se empieza de cero.
    if (!caja.querySelector('.tarjeta')) { pintarItems(); return; }
    const seq = pintarSeq;
    let i = 0;
    const tanda = () => {
      if (seq !== pintarSeq) return;
      const trozo = visibles.slice(i, i + TANDA_TARJETAS);
      caja.insertAdjacentHTML('beforeend', trozo.map(tarjeta).join(''));
      i += trozo.length;
      if (i < visibles.length) requestAnimationFrame(tanda);
      else pintarCargarMas();
    };
    tanda();
  }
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

  // --- Añadir a mi lista con selector (animes vs lectura) ---
  const CLAVE_ULTIMA_LISTA = 'descubrirUltimaLista';
  const ultimaListaPara = (tipo) => {
    try { return JSON.parse(localStorage.getItem(CLAVE_ULTIMA_LISTA) || '{}')[tipo] || ''; }
    catch (e) { return ''; }
  };
  function guardarUltimaLista(tipo, listaId) {
    try {
      const o = JSON.parse(localStorage.getItem(CLAVE_ULTIMA_LISTA) || '{}');
      o[tipo] = listaId;
      localStorage.setItem(CLAVE_ULTIMA_LISTA, JSON.stringify(o));
    } catch (e) {}
  }
  // Diálogo de añadir: lista destino + estado + capítulo inicial.
  // Se muestra también con una sola lista, para poder elegir estado
  // y capítulo. Devuelve {lista, estado, capituloInicial} o null.
  function elegirLista(m) {
    return new Promise((resolve) => {
      if (!misListas.length) { resolve(null); return; }
      const dlg = $('selectorLista');
      const recSel = reconocer(m);
      const item = m._item || {};
      const ultimaId = ultimaListaPara(m.type);
      const preseleccionada = listaPreseleccionada(misListas, ultimaId, m.type);
      const conocido = numeroCapitulo(item.capitulo);
      const etiquetaCap = item.tipo === 'ANIME' ? 'Episodio' : 'Capítulo';
      $('selectorObra').textContent =
        `«${recSel.exacta[0]?.serie?.title || tituloDe(m)}»`
        + (conocido !== null
          ? ` · ${etiquetaCap.toLowerCase()} ${textoCapitulo(conocido)} en ${fuenteActiva()?.nombre || 'la fuente'}`
          : '');
      const selEstado = $('selectorEstado');
      const inputCapitulo = $('selectorCapitulo');
      const ayuda = $('selectorCapituloAyuda');
      $('selectorCapituloEtiqueta').textContent = etiquetaCap + ' inicial';
      selEstado.value = '@';
      inputCapitulo.value = '';
      let capituloEditado = false;
      const pintarAyuda = () => {
        ayuda.textContent = conocido !== null
          ? `Último conocido: ${etiquetaCap.toLowerCase()} ${textoCapitulo(conocido)}. `
            + 'Se prerrellena si eliges Viendo o Visto; en Por ver, Sin ver o Dropeado empieza vacío. Puedes cambiarlo o dejarlo vacío.'
          : 'Esta fuente no dice el último capítulo; escribe por dónde vas o déjalo vacío.';
        ayuda.classList.remove('error');
      };
      pintarAyuda();
      selEstado.onchange = () => {
        if (capituloEditado) return;
        const sugerido = capituloInicialSugerido(item, selEstado.value);
        inputCapitulo.value = sugerido === null ? '' : textoCapitulo(sugerido);
      };
      inputCapitulo.oninput = () => {
        capituloEditado = true;
        ayuda.classList.remove('error');
      };
      const caja = $('selectorListas');
      caja.textContent = '';
      let resuelto = false;
      const terminar = (lista) => {
        if (resuelto) return;
        if (!lista) {
          resuelto = true;
          if (dlg.open) dlg.close();
          resolve(null);
          return;
        }
        const inicial = normalizarCapituloInicial(inputCapitulo.value);
        if (!inicial.ok) {
          ayuda.textContent = `Escribe un ${etiquetaCap.toLowerCase()} válido (0 o más, admite decimales) o déjalo vacío.`;
          ayuda.classList.add('error');
          inputCapitulo.focus();
          return;
        }
        resuelto = true;
        if (dlg.open) dlg.close();
        resolve({
          lista,
          estado: estadoAnadirValido(selEstado.value),
          capituloInicial: inicial.valor,
        });
      };
      for (const lista of misListas) {
        const yaEsta = recSel.exacta.some(({ lista: l }) => l.id === lista.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'selector-opcion' + (lista.id === preseleccionada?.id ? ' preseleccionada' : '');
        b.disabled = yaEsta;
        const nombre = document.createElement('span');
        nombre.className = 'selector-nombre';
        nombre.textContent = lista.name;
        const detalle = document.createElement('span');
        detalle.className = 'selector-detalle';
        const baseAqui = recSel.franquicia.find(({ lista: l }) => l.id === lista.id);
        const otroAqui = recSel.otroFormato.find(({ lista: l }) => l.id === lista.id);
        detalle.textContent = yaEsta ? '✓ Ya está en esta lista'
          : baseAqui ? `Ya tienes «${baseAqui.serie.title}» · añadir esta temporada`
          : otroAqui ? `Ya tienes ${nombreCategoria(categoriaEntrada(otroAqui.serie, otroAqui.lista))} · añadir este formato`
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
    if (!enCarcasa) { toast('Abre Descubrir desde la app principal para añadir a tu lista.'); return; }
    if (!misListas.length) await cargarMiLista();
    if (enTodasLasListas(m) || (reconocer(m).exacta.length && misListas.length <= 1)) {
      actualizarBotones(m);
      toast(`«${reconocer(m).exacta[0]?.serie?.title || tituloDe(m)}» ya está en tu lista`);
      return;
    }
    const eleccion = await elegirLista(m);
    if (!eleccion) {
      if (!misListas.length) {
        toast('Tu lista de Anime no está cargada: inicia sesión en Anime y vuelve aquí.');
      }
      return;
    }
    const destino = eleccion.lista;
    if (reconocer(m).exacta.some(({ lista }) => lista.id === destino.id)) {
      toast(`Ya está en «${destino.name}»`);
      actualizarBotones(m);
      return;
    }
    anadiendo.add(claveMedia(m));
    actualizarBotones(m);
    const item = m._item;
    const serie = payloadAnadirDescubrir(item, {
      estado: eleccion.estado,
      capituloInicial: eleccion.capituloInicial,
      tipoMedia: m.type, formato: m.format || '',
    });
    const r = await pedirAAnime('anime-anadida',
      { serie, listaId: destino.id || undefined }, 15000);
    anadiendo.delete(claveMedia(m));
    if (r?.ok) {
      enListaKeys.add(claveMedia(m));
      destino.series = destino.series || [];
      destino.series.push({ title: serie.title, url: serie.url, status: serie.status, genre: serie.genre });
      destino.total = (destino.total || 0) + 1;
      indiceCache = null;
      if (destino.activa) miLista = destino.series;
      if (destino.id) guardarUltimaLista(m.type, destino.id);
      pintarItems();
      guardarCacheReconocidos();
      toast(`«${serie.title}» añadido a «${destino.name}» (${serie.estadoNombre}`
        + (serie.capituloInicial !== undefined
          ? ` · ${item.tipo === 'ANIME' ? 'episodio' : 'capítulo'} ${textoCapitulo(serie.capituloInicial)}`
          : '') + ')');
    } else if (r?.error === 'YA_EXISTE') {
      destino.series = destino.series || [];
      if (!reconocer(m).exacta.some(({ lista }) => lista.id === destino.id)) {
        destino.series.push({ title: serie.title, url: serie.url, status: serie.status, genre: serie.genre });
      }
      indiceCache = null;
      pintarItems();
      toast(`Ya estaba en «${destino.name}»`);
    } else if (r?.ambiguo) {
      toast('Sin confirmación de Anime; comprobando tus listas…');
      await cargarMiLista();
      if (reconocer(m).exacta.length) {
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
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.anadir');
    if (!b || b.disabled) return;
    const m = porId.get(b.dataset.key);
    if (m) anadirMedia(m);
  });

  // --- Vínculo manual ---
  let vincularMedia = null;
  function pintarVincular(filtro = '') {
    const caja = $('vincularListas');
    caja.textContent = '';
    const q = normFuerte(filtro);
    let mostradas = 0;
    for (const lista of misListas) {
      for (const serie of lista.series || []) {
        if (!serie || serie.isGroup || typeof serie.title !== 'string') continue;
        if (q && !normFuerte(serie.title).includes(q)
          && !senalesEntrada(serie).some((x) => normFuerte(x).includes(q))) continue;
        if (++mostradas > 40) break;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'selector-opcion';
        const nombre = document.createElement('span');
        nombre.className = 'selector-nombre'; nombre.textContent = serie.title;
        const detalle = document.createElement('span');
        detalle.className = 'selector-detalle';
        detalle.textContent = 'En «' + lista.name + '»';
        b.append(nombre, detalle);
        b.addEventListener('click', () => {
          aliasDesc[claveAlias(vincularMedia)] = {
            listaId: lista.id, titulo: serie.title, url: serie.url || '',
          };
          guardarAlias();
          $('vincularDialogo').close();
          pintarItems();
          guardarCacheReconocidos();
          toast(`«${tituloDe(vincularMedia)}» vinculada a «${serie.title}»`);
        });
        caja.append(b);
      }
      if (mostradas > 40) break;
    }
    if (!mostradas) {
      const v = document.createElement('p');
      v.className = 'vacio';
      v.textContent = 'Nada en tus listas con ese texto.';
      caja.append(v);
    }
  }
  document.addEventListener('click', (e) => {
    const bv = e.target.closest('[data-vincular]');
    if (bv) {
      vincularMedia = porId.get(bv.dataset.vincular);
      if (!vincularMedia) return;
      $('vincularObra').textContent =
        `Elige qué entrada de tus listas es «${tituloDe(vincularMedia)}». Se recordará en este dispositivo y viajará con el JSON de ajustes.`;
      $('vincularBuscador').value = '';
      pintarVincular();
      const dlg = $('vincularDialogo');
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
      $('vincularBuscador').focus();
      return;
    }
    const bd = e.target.closest('[data-desvincular]');
    if (bd) {
      const m = porId.get(bd.dataset.desvincular);
      if (!m) return;
      delete aliasDesc[claveAlias(m)];
      guardarAlias();
      pintarItems();
      toast('Vínculo quitado');
    }
  });
  $('vincularBuscador').addEventListener('input', (e) => pintarVincular(e.target.value));
  $('vincularCancelar').addEventListener('click', () => $('vincularDialogo').close());

  // --- Eliminar y restaurar fuentes (también las de serie) ---
  const guardarCacheNovedades = () => {
    try { localStorage.setItem(CLAVE_CACHE, JSON.stringify(cacheNovedades)); } catch (e) {}
  };
  function restaurarFuentesDefecto() {
    if (!estadoFuentes.ocultas.length) { toast('AnimeAV1 y Manhwaweb ya están en Descubrir'); return; }
    estadoFuentes.ocultas = [];
    if (!fuentes().some((f) => f.id === fuenteActivaId)) {
      fuenteActivaId = 'animeav1';
      estadoFuentes.activa = fuenteActivaId;
    }
    guardarFuentes();
    pintarMenuFuentes();
    pintarGestionFuentes();
    avisarBadgeDescubrir();
    cargarFuente();
    toast('Fuentes de serie restauradas');
  }
  function eliminarFuente(fuente) {
    if (!fuente) return;
    if (!confirm(`¿Eliminar la fuente «${fuente.nombre}» de Descubrir?\n\n`
      + 'No se toca tu lista ni tu biblioteca; solo se quita su pestaña y su caché.')) return;
    const antes = JSON.parse(JSON.stringify(estadoFuentes));
    const cacheAntes = cacheNovedades[fuente.id]
      ? JSON.parse(JSON.stringify(cacheNovedades[fuente.id])) : null;
    const vistosAntes = vistosDescubrir.fuentes[fuente.id]
      ? JSON.parse(JSON.stringify(vistosDescubrir.fuentes[fuente.id])) : null;
    const activaAntes = fuenteActivaId;
    const listaAntes = fuentes();
    const indiceAntes = listaAntes.findIndex((f) => f.id === fuente.id);
    if (fuente.manual) {
      estadoFuentes.manuales = estadoFuentes.manuales.filter((f) => f.id !== fuente.id);
    } else if (!estadoFuentes.ocultas.includes(fuente.id)) {
      estadoFuentes.ocultas.push(fuente.id);
    }
    estadoFuentes.orden = estadoFuentes.orden.filter((id) => id !== fuente.id);
    delete cacheNovedades[fuente.id];
    // Su registro de vistos también se va (deshacer lo restaura): si
    // vuelve como fuente nueva, se siembra sin avalancha.
    delete vistosDescubrir.fuentes[fuente.id];
    guardarVistos();
    if (visitaDescubrir?.fuenteId === fuente.id) {
      clearTimeout(visitaDescubrir.temporizador);
      visitaDescubrir = null;
    }
    estadosFuente.delete(fuente.id);
    guardarCacheNovedades();
    if (fuenteActivaId === fuente.id) {
      const restantes = fuentes();
      fuenteActivaId = restantes[Math.min(indiceAntes, restantes.length - 1)]?.id || '';
      estadoFuentes.activa = fuenteActivaId;
    }
    guardarFuentes();
    pintarMenuFuentes();
    pintarGestionFuentes();
    cargarFuente();
    toast(`Fuente «${fuente.nombre}» eliminada`, {
      texto: 'Deshacer',
      fn: () => {
        estadoFuentes = normalizarEstadoFuentes(antes);
        if (cacheAntes) cacheNovedades[fuente.id] = cacheAntes;
        if (vistosAntes) vistosDescubrir.fuentes[fuente.id] = vistosAntes;
        guardarVistos();
        guardarCacheNovedades();
        fuenteActivaId = activaAntes;
        guardarFuentes();
        pintarMenuFuentes();
        pintarGestionFuentes();
        cargarFuente();
        toast(`Fuente «${fuente.nombre}» restaurada`);
      },
    });
  }

  // --- Asistente guiado para añadir/editar fuentes (+ IA opcional) ---
  let fuenteEditandoId = null;
  let pasoAsistente = 1;
  let htmlAnalizado = '';
  let docAnalizado = null;
  let candidatosFuente = [];
  let candidatoElegido = -1;
  let itemsPruebaAsistente = [];
  let avisoUrlAceptado = '';
  let lecturaFallidaUrl = '';
  const CLAVE_IA = 'descubrirIAV1';
  const CLAVE_IA_CLAVE = 'descubrirIAClaveV1';
  const leerFormularioFuente = () => validarFuente({
    id: fuenteEditandoId
      || 'manual-' + hashTexto($('fuenteNombre').value + $('fuenteUrl').value),
    nombre: $('fuenteNombre').value, url: $('fuenteUrl').value,
    tipo: $('fuenteTipo').value, manual: true,
    receta: {
      item: $('recetaItem').value, titulo: $('recetaTitulo').value,
      enlace: $('recetaEnlace').value, portada: $('recetaPortada').value,
      capitulo: $('recetaCapitulo').value, cuando: $('recetaCuando').value,
      siguiente: $('recetaSiguiente').value,
    },
  });
  const fuenteTemporal = () => validarFuente({
    id: fuenteEditandoId || 'manual-temporal',
    nombre: $('fuenteNombre').value.trim() || 'Fuente nueva',
    url: $('fuenteUrl').value, tipo: $('fuenteTipo').value, manual: true,
    receta: {
      item: $('recetaItem').value, titulo: $('recetaTitulo').value,
      enlace: $('recetaEnlace').value, portada: $('recetaPortada').value,
      capitulo: $('recetaCapitulo').value, cuando: $('recetaCuando').value,
      siguiente: $('recetaSiguiente').value,
    },
  });
  const TOTAL_PASOS_ASISTENTE = 7;
  // Pasos 2..6 del asistente = pasos del tour (el enlace se confirma solo).
  const TOUR_POR_PASO_ASISTENTE = { 2: 0, 3: 1, 4: 2, 5: 3, 6: 5 };
  function irPasoAsistente(n) {
    pasoAsistente = Math.max(1, Math.min(TOTAL_PASOS_ASISTENTE, n));
    document.querySelectorAll('.asistente-paso').forEach((sec) => {
      const suyo = Number(sec.dataset.paso);
      sec.hidden = suyo === 2
        ? !(pasoAsistente >= 2 && pasoAsistente <= 6)
        : suyo !== pasoAsistente;
    });
    $('asistenteProgreso').textContent =
      `Paso ${pasoAsistente} de ${TOTAL_PASOS_ASISTENTE}`;
    $('asistenteBarraRelleno').style.width =
      (pasoAsistente / TOTAL_PASOS_ASISTENTE * 100) + '%';
    document.querySelectorAll('#asistentePuntos li').forEach((li, i) => {
      li.classList.toggle('activo', i < pasoAsistente);
    });
    $('asistenteAtras').hidden = pasoAsistente === 1;
    $('asistenteSiguiente').hidden = pasoAsistente === TOTAL_PASOS_ASISTENTE;
    $('asistenteSiguiente').textContent = pasoAsistente === 1
      ? (lecturaFallidaUrl === $('fuenteUrl').value.trim()
        ? 'Seguir a mano' : 'Seguir') : 'Seguir';
    $('tourSaltar').hidden = !(pasoAsistente === 4 || pasoAsistente === 5
      || pasoAsistente === 6);
    $('fuenteGuardar').hidden = pasoAsistente !== TOTAL_PASOS_ASISTENTE;
    $('fuenteBorrar').hidden = !(pasoAsistente === TOTAL_PASOS_ASISTENTE
      && fuenteEditandoId);
    const cuerpo = document.querySelector('.asistente-cuerpo');
    if (cuerpo) cuerpo.scrollTop = 0;
  }
  // Nombre sugerido que no choque con una fuente ya existente
  // (incluidas AnimeAV1 y Manhwaweb de serie): si «Manhwaweb» ya
  // existe, se propone «Manhwaweb 2» y así sucesivamente. La vista
  // de populares ya sugiere «Manhwaweb populares» por su orden.
  function nombreFuenteLibre(nombre) {
    const base = String(nombre || '').trim() || 'Fuente nueva';
    const usados = new Set(fuentes()
      .filter((f) => f.id !== fuenteEditandoId)
      .map((f) => f.nombre.trim().toLowerCase()));
    if (!usados.has(base.toLowerCase())) return base;
    for (let i = 2; i < 50; i++) {
      const candidato = `${base} ${i}`;
      if (!usados.has(candidato.toLowerCase())) return candidato;
    }
    return base;
  }
  function avisarNombreDuplicado() {
    const caja = $('fuenteNombreAviso');
    if (!caja) return;
    const nombre = $('fuenteNombre').value.trim();
    const choque = nombre && fuentes().some((f) => f.id !== fuenteEditandoId
      && f.nombre.trim().toLowerCase() === nombre.toLowerCase());
    caja.hidden = !choque;
    caja.textContent = choque
      ? `Ya tienes una fuente llamada «${nombre}». Puedes guardarla igualmente, pero se confundirán en las pestañas.`
      : '';
  }
  function abrirFormularioFuente(fuente) {
    fuenteEditandoId = fuente?.id || null;
    htmlAnalizado = ''; docAnalizado = null;
    candidatosFuente = []; candidatoElegido = -1; itemsPruebaAsistente = [];
    avisoUrlAceptado = ''; lecturaFallidaUrl = '';
    $('fuenteTituloDialogo').textContent = fuente ? 'Editar fuente' : 'Añadir fuente';
    $('fuenteNombre').value = fuente?.nombre || '';
    $('fuenteUrl').value = fuente?.url || '';
    $('fuenteTipo').value = fuente?.tipo || 'MANHWA';
    for (const [id, k] of [['recetaItem', 'item'], ['recetaTitulo', 'titulo'],
      ['recetaEnlace', 'enlace'], ['recetaPortada', 'portada'],
      ['recetaCapitulo', 'capitulo'], ['recetaCuando', 'cuando'],
      ['recetaSiguiente', 'siguiente']]) {
      $(id).value = fuente?.receta?.[k] || '';
    }
    $('candidatos').textContent = '';
    $('candidatosEstado').textContent = '';
    $('asistentePrevia').textContent = '';
    $('asistentePreviaFinal').textContent = '';
    $('fuentePrueba').textContent = '';
    $('fuenteError').textContent = '';
    $('fuenteGuardarIgual').checked = false;
    $('fuenteBorrar').hidden = !fuente;
    cargarConfigIA();
    revisarAvisoUrl();
    poblarCamposAsistente(null);
    irPasoAsistente(1);
    const dlg = $('fuenteDialogo');
    if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
    else dlg.setAttribute('open', '');
    $('fuenteUrl').focus();
  }
  function revisarAvisoUrl() {
    const url = $('fuenteUrl').value.trim();
    const tipo = detectarTipoFuente(url);
    if (tipo && !fuenteEditandoId) $('fuenteTipo').value = tipo;
    const aviso = avisoUrlFuente(url);
    const caja = $('fuenteAvisoUrl');
    caja.textContent = '';
    caja.hidden = !aviso.aviso;
    if (!aviso.aviso) return;
    caja.append(document.createTextNode(
      aviso.aviso + ' Suele funcionar mejor la página del listado.'));
    if (aviso.sugerencia) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Usar ' + aviso.sugerencia;
      b.addEventListener('click', () => {
        $('fuenteUrl').value = aviso.sugerencia;
        avisoUrlAceptado = '';
        revisarAvisoUrl();
      });
      caja.append(b);
    }
  }
  $('fuenteNombre').addEventListener('input', avisarNombreDuplicado);
  $('fuenteUrl').addEventListener('input', () => {
    lecturaFallidaUrl = '';
    revisarAvisoUrl();
    if (pasoAsistente === 1) irPasoAsistente(1);
  });
  const cederHilo = () => new Promise((res) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(res, { timeout: 50 });
    else setTimeout(res, 0);
  });
  const selectorDeElemento = (el) => {
    const clases = [...(el.classList || [])]
      .filter((c) => /^[a-zA-Z][\w-]*$/.test(c)
        && !/^(active|selected|hover|hidden|open|closed)$/i.test(c))
      .slice(0, 3);
    return el.tagName.toLowerCase() + (clases.length ? '.' + clases.join('.') : '');
  };
  function itemsDeElementos(elementos, fuente) {
    const vistos = new Set(), items = [];
    for (const el of elementos.slice(0, 300)) {
      const item = extraerDeElemento(el, fuente, fuente.url);
      if (!item || vistos.has(item.url)) continue;
      vistos.add(item.url);
      items.push(item);
      if (items.length >= 60) break;
    }
    return items;
  }
  // Grupos repetidos de tarjetas/enlaces que parecen novedades.
  async function detectarCandidatos(html, fuente) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    docAnalizado = doc;
    const grupos = new Map();
    const anadirGrupo = (selector, el) => {
      if (!selector) return;
      if (!grupos.has(selector)) grupos.set(selector, []);
      const g = grupos.get(selector);
      if (g.length < 80 && !g.includes(el)) g.push(el);
    };
    const elementos = [...doc.querySelectorAll('article, li, [class]')].slice(0, 900);
    let procesados = 0;
    for (const el of elementos) {
      if (++procesados % 120 === 0) await cederHilo();
      if (el.closest('nav, footer, header, aside, form')) continue;
      if (!el.querySelector?.('a[href]')) continue;
      if (!el.querySelector?.('img, h1, h2, h3, h4')) continue;
      if (el.querySelectorAll('a[href]').length > 4) continue;
      if (textoLimpio(el.textContent).length > 600) continue;
      anadirGrupo(selectorDeElemento(el), el);
    }
    // Grupo por patrón de enlace (p. ej. a[href*="/media/"]).
    for (const a of [...doc.querySelectorAll('a[href]')].slice(0, 600)) {
      const href = a.getAttribute('href') || '';
      const m = href.match(/\/([a-z0-9-]{2,40})\//i);
      if (m && !a.closest('nav, footer, header, aside')) {
        anadirGrupo(`a[href*="/${m[1]}/"]`, a);
      }
    }
    const candidatos = [];
    let revisados = 0;
    for (const [selector, els] of grupos) {
      if (els.length < 2) continue;
      if (++revisados % 6 === 0) await cederHilo();
      let items = [];
      try { items = itemsDeElementos(els, { ...fuente, receta: {} }); } catch (e) { continue; }
      if (items.length < 2) continue;
      const stats = {
        total: items.length,
        conPortada: items.filter((i) => i.portada).length,
        conCapitulo: items.filter((i) => i.capitulo).length,
        titulosDistintos: new Set(items.map((i) => i.titulo)).size,
        urlsDistintas: new Set(items.map((i) => i.url)).size,
        textoMedio: els.reduce((n, el) => n + textoLimpio(el.textContent).length, 0) / els.length,
        selector,
      };
      candidatos.push({
        id: 'heuristico-' + candidatos.length,
        nombre: 'Conjunto ' + (candidatos.length + 1),
        receta: { item: selector }, items, elementos: els,
        puntos: puntuarCandidato(stats), stats,
      });
    }
    candidatos.sort((a, b) => b.puntos - a.puntos);
    // Fuera casi duplicados: mismo conjunto de URLs que uno mejor.
    const unicos = [];
    for (const c of candidatos) {
      const urls = new Set(c.items.map((i) => i.url));
      const repetido = unicos.some((u) => {
        const comunes = u.items.filter((i) => urls.has(i.url)).length;
        return comunes >= Math.min(u.items.length, c.items.length) * 0.8;
      });
      if (!repetido) unicos.push(c);
      if (unicos.length >= 5) break;
    }
    unicos.forEach((c, i) => { c.nombre = 'Conjunto ' + (i + 1); });
    return unicos;
  }
  function pintarPrevia(caja, items) {
    caja.textContent = '';
    for (const item of items.slice(0, 6)) {
      const tarjeta = document.createElement('div');
      tarjeta.className = 'previa-tarjeta';
      const portada = document.createElement('div');
      portada.className = 'previa-portada';
      if (item.portada) {
        const img = document.createElement('img');
        img.src = item.portada; img.alt = ''; img.loading = 'lazy';
        img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        portada.append(img);
      }
      const info = document.createElement('div');
      info.className = 'previa-info';
      const titulo = document.createElement('div');
      titulo.className = 'previa-titulo'; titulo.textContent = item.titulo;
      const meta = document.createElement('div');
      meta.className = 'previa-meta';
      meta.textContent = [item.capitulo ? 'Cap. ' + item.capitulo : 'Sin capítulo',
        item.cuando].filter(Boolean).join(' · ');
      info.append(titulo, meta);
      tarjeta.append(portada, info);
      caja.append(tarjeta);
    }
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'selector-obra';
      p.textContent = 'Sin tarjetas en la vista previa.';
      caja.append(p);
    }
  }
  function pintarCandidatos() {
    const caja = $('candidatos');
    caja.textContent = '';
    candidatosFuente.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'candidato' + (i === candidatoElegido ? ' elegido' : '');
      b.setAttribute('aria-pressed', String(i === candidatoElegido));
      const cab = document.createElement('span');
      cab.className = 'candidato-cabecera';
      const nombre = document.createElement('span');
      nombre.textContent = c.nombre + (i === candidatoElegido ? ' ✓' : '');
      const cuenta = document.createElement('span');
      cuenta.textContent = c.items.length + ' series';
      cab.append(nombre, cuenta);
      const detalle = document.createElement('span');
      detalle.className = 'candidato-detalle';
      detalle.textContent = (c.explicacion ? c.explicacion + ' · ' : '')
        + c.items.slice(0, 3).map((it) => it.titulo).join(' · ');
      const previa = document.createElement('span');
      previa.className = 'asistente-previa';
      b.append(cab, detalle, previa);
      pintarPrevia(previa, c.items);
      b.addEventListener('click', () => elegirConjuntoYSeguir(i));
      caja.append(b);
    });
  }
  const CAMPOS_ASISTENTE = [
    ['titulo', 'campoTitulo', 'recetaTitulo'],
    ['enlace', 'campoEnlace', 'recetaEnlace'],
    ['portada', 'campoPortada', 'recetaPortada'],
    ['capitulo', 'campoCapitulo', 'recetaCapitulo'],
    ['cuando', 'campoCuando', 'recetaCuando'],
  ];
  function alternativasCampo(candidato, campo) {
    const selectores = {
      titulo: 'h1, h2, h3, h4, [class*="title" i], [class*="titulo" i], [class*="name" i], header, header div, a',
      enlace: 'a[href]',
      portada: 'img',
      capitulo: '[class*="chapter" i], [class*="capitulo" i], [class*="episode" i], [class*="episodio" i]',
      cuando: 'time, [class*="date" i], [class*="fecha" i], [class*="time" i]',
    }[campo];
    const vistos = new Map();
    for (const el of (candidato?.elementos || []).slice(0, 12)) {
      let encontrados = [];
      try { encontrados = [...el.querySelectorAll(selectores)]; } catch (e) {}
      if (el.matches?.(selectores)) encontrados.unshift(el);
      for (const n of encontrados.slice(0, 4)) {
        const sel = selectorDeElemento(n);
        if (!vistos.has(sel)) {
          const muestra = campo === 'portada'
            ? (n.getAttribute?.('alt') || 'imagen')
            : textoLimpio(n.textContent || n.getAttribute?.('href') || '').slice(0, 42);
          vistos.set(sel, muestra);
        }
      }
    }
    return [...vistos].slice(0, 6).map(([valor, muestra]) => ({ valor, muestra }));
  }
  function poblarCamposAsistente(candidato) {
    for (const [campo, idSelect, idReceta] of CAMPOS_ASISTENTE) {
      const sel = $(idSelect);
      const actual = $(idReceta).value.trim();
      sel.textContent = '';
      const auto = document.createElement('option');
      auto.value = ''; auto.textContent = 'Automático';
      sel.append(auto);
      for (const alt of alternativasCampo(candidato, campo)) {
        const op = document.createElement('option');
        op.value = alt.valor;
        op.textContent = alt.valor + (alt.muestra ? ' · «' + alt.muestra + '»' : '');
        sel.append(op);
      }
      if (actual && ![...sel.options].some((o) => o.value === actual)) {
        const op = document.createElement('option');
        op.value = actual; op.textContent = actual + ' · personalizado';
        sel.append(op);
      }
      sel.value = actual;
    }
  }
  function itemsConRecetaActual() {
    const fuente = fuenteTemporal();
    if (!fuente || !htmlAnalizado) return [];
    // En la vista sustituta la receta se prueba contra las tarjetas
    // detectadas; al cargar en Descubrir, la fuente se lee de su API/
    // feed real (urlLecturaFuente) y el parser devuelve lo mismo.
    const html = tourSustituto && htmlTourSustituto ? htmlTourSustituto : htmlAnalizado;
    try { return parsearFuente(html, fuente); } catch (e) { return []; }
  }
  function refrescarPreviaAsistente() {
    itemsPruebaAsistente = itemsConRecetaActual();
    pintarPrevia($('asistentePrevia'), itemsPruebaAsistente);
  }
  function elegirCandidato(i) {
    candidatoElegido = i;
    const c = candidatosFuente[i];
    if (!c) return;
    $('recetaItem').value = c.receta.item || '';
    for (const [campo, , idReceta] of CAMPOS_ASISTENTE) {
      if (c.receta[campo] !== undefined) $(idReceta).value = c.receta[campo] || '';
    }
    poblarCamposAsistente(c);
    pintarCandidatos();
    refrescarPreviaAsistente();
    if (tourDisponible) sincronizarTourDesdeReceta();
  }
  // Tocar selecciona y «Seguir» confirma, igual en todos los pasos:
  // nada avanza solo al tocar, para poder corregir la selección.
  function elegirConjuntoYSeguir(i) {
    elegirCandidato(i);
    pintarTour();
  }
  // --- v1.7.0: tour guiado tocando la página elegida ---
  // La página se muestra saneada y en solo lectura dentro del diálogo;
  // cada toque infiere el selector del grupo/campo y lo resalta en
  // todas las tarjetas. Solo seleccionar: los CSS quedan en Avanzado.
  let tourPaso = 0;
  let tourGrupo = []; // elementos originales del grupo elegido
  let tourPorTid = new Map();
  let tourClonPorTid = new Map();
  let tourEntendido = {}; // campo -> texto de ejemplo entendido
  let tourDisponible = false;
  let tourSustituto = false; // vista construida desde datos detectados (SPA/JSON/feed)
  let htmlTourSustituto = '';
  const RECETA_POR_PASO = { tarjeta: 'recetaItem', titulo: 'recetaTitulo',
    portada: 'recetaPortada', capitulo: 'recetaCapitulo',
    enlace: 'recetaEnlace', siguiente: 'recetaSiguiente' };
  const descriptorDe = (el) => {
    const partes = [];
    let n = el;
    for (let i = 0; n && i < 6; i++, n = n.parentElement) {
      partes.push(n.tagName.toLowerCase()
        + (n.id ? '#' + n.id : '')
        + [...(n.classList || [])].map((c) => '.' + c).join(''));
    }
    return partes.join(' ');
  };
  // Un <header> dentro de una tarjeta (AnimeAV1 lleva ahí el título)
  // no es el menú de la página: dentro de article/li no hay zona
  // prohibida salvo nav/footer/form que envuelvan la tarjeta.
  const enZonaProhibida = (el) => {
    const tarjeta = el?.closest?.('article, li');
    if (tarjeta) {
      const fuera = tarjeta.parentElement?.closest?.('nav, footer, form');
      return !!fuera;
    }
    return !!el?.closest?.('nav, header, footer, aside, form')
      || zonaProhibidaTour(descriptorDe(el));
  };
  // itemsRespaldo: novedades ya detectadas por la app (API JSON, feed o
  // parser automático). Si la página no se puede mostrar tal cual
  // (SPA vacía, JSON, feed, bloqueo), el tour se hace sobre una vista
  // sustituta con esas tarjetas reales en vez de rendirse.
  function construirVistaTour(itemsRespaldo = []) {
    const caja = $('tourPagina');
    caja.textContent = '';
    tourPorTid = new Map(); tourClonPorTid = new Map();
    tourGrupo = []; tourEntendido = {}; tourDisponible = false;
    tourSustituto = false; htmlTourSustituto = '';
    const clase = clasificarContenidoTour(htmlAnalizado);
    const cuerpo = docAnalizado?.body;
    const hayTarjetas = candidatosFuente.some((c) => c.elementos?.length >= 2);
    const items = (Array.isArray(itemsRespaldo) && itemsRespaldo.length)
      ? itemsRespaldo
      : (candidatosFuente[0]?.items || []);
    const usarSustituto = items.length >= 2
      && (clase !== 'html' || !cuerpo || !textoLimpio(cuerpo.textContent)
        || !hayTarjetas);
    if (usarSustituto) {
      const fuente = fuenteTemporal();
      const siguienteUrl = esManhwawebFuente(fuente)
        ? urlPaginaFuente(fuente, 2) : detectarSiguienteUrl(htmlAnalizado, $('fuenteUrl').value.trim());
      htmlTourSustituto = htmlSustitutoTour(items, {
        titulo: $('fuenteNombre').value.trim() || 'Novedades detectadas',
        siguienteUrl,
      });
      docAnalizado = new DOMParser().parseFromString(htmlTourSustituto, 'text/html');
      tourSustituto = true;
    }
    const cuerpoVista = docAnalizado?.body;
    if (!cuerpoVista || !textoLimpio(cuerpoVista.textContent)) {
      const motivos = {
        vacia: 'Esa página llega vacía sin JavaScript (es una app web) y no he encontrado series detectables en lo que devuelve.',
        json: 'Esa dirección devuelve datos JSON, pero sin series reconocibles.',
        feed: 'Eso es un feed RSS/Atom, pero sin entradas reconocibles.',
        bloqueada: 'Esa página parece bloqueada o pide una comprobación anti-robots, así que no llega su contenido.',
        html: 'En esa página no se ven tarjetas de series seleccionables.',
      };
      $('tourSinPagina').hidden = false;
      $('tourSinPaginaTexto').textContent = (motivos[clase] || motivos.html)
        + ' Puedes reintentar, que lo detecte la IA o seguir a mano en Avanzado al final.';
      caja.hidden = true;
      return false;
    }
    // Identidad compartida entre el documento analizado y su copia
    // saneada: cada elemento lleva su número y el toque se traduce.
    const originales = [...docAnalizado.querySelectorAll('*')].slice(0, 8000);
    originales.forEach((el, i) => el.setAttribute('data-tid', String(i)));
    const originalPorTid = new Map(originales.map((el) => [el.getAttribute('data-tid'), el]));
    const clon = cuerpoVista.cloneNode(true);
    clon.querySelectorAll('script, style, iframe, object, embed, form, noscript, svg, canvas, video, audio, template, link, meta, base')
      .forEach((n) => n.remove());
    const base = $('fuenteUrl').value.trim();
    let nodos = 0;
    for (const el of [...clon.querySelectorAll('*')]) {
      if (++nodos > 6000) { el.remove(); continue; }
      const tid = el.getAttribute('data-tid');
      for (const attr of [...el.attributes]) {
        if (!['class', 'data-tid', 'alt', 'title', 'rel'].includes(attr.name)) {
          el.removeAttribute(attr.name);
        }
      }
      if (el.tagName === 'A') {
        const original = tid !== null ? originalPorTid.get(tid) : null;
        const href = original?.getAttribute('href') || '';
        try { el.dataset.tourHref = href ? new URL(href, base).href : ''; }
        catch (e) { el.dataset.tourHref = ''; }
      }
      if (el.tagName === 'IMG') {
        const original = tid !== null ? originalPorTid.get(tid) : null;
        const cruda = original?.getAttribute('src')
          || original?.getAttribute('data-src')
          || (original?.getAttribute('srcset') || '').split(',')[0]?.trim().split(' ')[0] || '';
        try {
          const abs = cruda ? new URL(cruda, base).href : '';
          if (/^https?:\/\//i.test(abs)) {
            el.src = portadaVerticalAnimeAV1(portadaProxy(abs));
            el.loading = 'lazy'; el.decoding = 'async';
            el.referrerPolicy = 'no-referrer';
          } else el.removeAttribute('src');
        } catch (e) { el.removeAttribute('src'); }
      }
      if (['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
        const span = document.createElement('span');
        span.textContent = textoLimpio(el.textContent || el.getAttribute('value') || '');
        if (tid !== null) span.setAttribute('data-tid', tid);
        el.replaceWith(span);
      }
    }
    caja.append(...clon.childNodes);
    caja.hidden = false;
    $('tourSinPagina').hidden = true;
    for (const el of originales) {
      tourPorTid.set(el.getAttribute('data-tid'), el);
    }
    for (const el of caja.querySelectorAll('[data-tid]')) {
      if (!tourClonPorTid.has(el.getAttribute('data-tid'))) {
        tourClonPorTid.set(el.getAttribute('data-tid'), el);
      }
    }
    tourDisponible = true;
    return true;
  }
  const clonDe = (el) => tourClonPorTid.get(el?.getAttribute?.('data-tid'));
  function resaltarTour(sugeridos = []) {
    const caja = $('tourPagina');
    caja.querySelectorAll('.tour-grupo, .tour-campo, .tour-sugerida')
      .forEach((n) => n.classList.remove('tour-grupo', 'tour-campo', 'tour-sugerida'));
    for (const el of tourGrupo) clonDe(el)?.classList.add('tour-grupo');
    for (const el of sugeridos) clonDe(el)?.classList.add('tour-sugerida');
    // Campos elegidos: se resaltan en todas las tarjetas del grupo.
    for (const paso of PASOS_TOUR.slice(1, 5)) {
      const sel = $(RECETA_POR_PASO[paso.id]).value.trim();
      if (!sel) continue;
      for (const tarjeta of tourGrupo) {
        let n = null;
        try { n = tarjeta.matches?.(sel) ? tarjeta : tarjeta.querySelector(sel); }
        catch (e) {}
        if (n) clonDe(n)?.classList.add('tour-campo');
      }
    }
    const selSig = $('recetaSiguiente').value.trim();
    if (selSig && docAnalizado) {
      try {
        const n = docAnalizado.querySelector(selSig);
        if (n) clonDe(n)?.classList.add('tour-campo');
      } catch (e) {}
    }
  }
  const firmaElemento = (el) => el.tagName.toLowerCase() + '|'
    + clasesEstablesTour([...(el.classList || [])]).sort().join('.');
  function candidatosSelector(el, dentroDe = null) {
    const tag = el.tagName.toLowerCase();
    const clases = clasesEstablesTour([...(el.classList || [])]);
    const lista = [selectorEstableTour(tag, clases)];
    if (clases.length) lista.push('.' + clases[0]);
    if (clases.length > 1) lista.push(tag + '.' + clases.join('.'));
    lista.push(tag);
    if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      const m = href.match(/\/([a-z0-9-]{2,40})\//i);
      if (m) lista.unshift(`a[href*="/${m[1]}/"]`);
    }
    const padre = el.parentElement;
    if (padre && padre !== dentroDe && padre.tagName !== 'BODY') {
      const selPadre = selectorEstableTour(padre.tagName.toLowerCase(),
        [...(padre.classList || [])]);
      lista.push(selPadre + ' > ' + selectorEstableTour(tag, clases));
      const abuelo = padre.parentElement;
      if (abuelo && abuelo !== dentroDe && abuelo.tagName !== 'BODY') {
        lista.push(selectorEstableTour(abuelo.tagName.toLowerCase(),
          [...(abuelo.classList || [])]) + ' ' + selectorEstableTour(tag, clases));
      }
    }
    return [...new Set(lista.filter(Boolean))];
  }
  // Grupo repetido al que pertenece lo tocado: se sube desde el toque
  // buscando hermanos iguales con enlace (las tarjetas de novedades).
  function inferirGrupoTour(tocado) {
    let mejor = null;
    let n = tocado;
    for (let nivel = 0; n && n.tagName !== 'BODY' && nivel < 7; nivel++, n = n.parentElement) {
      const padre = n.parentElement;
      if (!padre) break;
      const firma = firmaElemento(n);
      const hermanos = [...padre.children].filter((h) => firmaElemento(h) === firma);
      if (hermanos.length < 2) continue;
      const conEnlace = hermanos.filter((h) => h.tagName === 'A' && h.getAttribute('href')
        || h.querySelector?.('a[href]')).length;
      if (conEnlace < Math.ceil(hermanos.length / 2)) continue;
      const conImg = hermanos.filter((h) => h.querySelector?.('img')).length;
      const textoMedio = hermanos.reduce((t, h) => t + textoLimpio(h.textContent).length, 0)
        / hermanos.length;
      if (textoMedio > 700) continue;
      const puntos = Math.min(hermanos.length, 30) * 3 + conEnlace * 2 + conImg * 2
        - nivel * 4 - (textoMedio > 300 ? 10 : 0);
      if (!mejor || puntos > mejor.puntos) mejor = { grupo: hermanos, puntos, elemento: n };
    }
    return mejor;
  }
  function elegirSelectorGrupo(grupo, elemento) {
    const fuente = fuenteTemporal();
    let mejor = null;
    for (const sel of candidatosSelector(elemento)) {
      let coincidencias = [];
      try { coincidencias = [...docAnalizado.querySelectorAll(sel)]; } catch (e) { continue; }
      if (coincidencias.length < 2 || coincidencias.length > 300) continue;
      const dentro = coincidencias.filter((c) => grupo.includes(c)).length;
      const items = fuente ? itemsDeElementos(coincidencias, { ...fuente, receta: {} }) : [];
      const puntos = dentro * 4 + items.length * 3
        - Math.abs(coincidencias.length - grupo.length) * 2
        - (sel === elemento.tagName.toLowerCase() ? 15 : 0);
      if (!mejor || puntos > mejor.puntos) {
        mejor = { sel, coincidencias, items, puntos };
      }
    }
    return mejor;
  }
  function aplicarGrupoTour(grupo, selector) {
    tourGrupo = grupo;
    $('recetaItem').value = selector || '';
    const items = itemsConRecetaActual();
    tourEntendido.tarjeta = `${grupo.length} tarjetas como esta`
      + (items.length ? ` · ${items.length} series detectadas` : '');
    resaltarTour();
    refrescarPreviaAsistente();
    return items;
  }
  // Campo dentro de la tarjeta: selector relativo que acierte en la
  // mayoría de tarjetas del grupo, con ejemplos reales.
  function inferirCampoTour(campo, tocado) {
    const tarjeta = tourGrupo.find((t) => t === tocado || t.contains(tocado));
    if (!tarjeta) return null;
    let objetivo = tocado;
    if (campo === 'portada') {
      objetivo = tocado.tagName === 'IMG' ? tocado
        : tocado.querySelector?.('img') || tocado.closest?.('img') || tarjeta.querySelector('img');
      if (!objetivo) return null;
    }
    if (campo === 'enlace') {
      objetivo = tocado.closest?.('a[href]') || tocado.querySelector?.('a[href]')
        || tarjeta.querySelector('a[href]');
      if (!objetivo) return null;
    }
    if (objetivo === tarjeta && campo !== 'enlace') {
      objetivo = tarjeta.querySelector(campo === 'titulo' ? 'h1, h2, h3, h4, a' : 'img') || objetivo;
    }
    let mejor = null;
    for (const sel of candidatosSelector(objetivo, tarjeta)) {
      let aciertos = 0;
      const ejemplos = [];
      for (const t of tourGrupo) {
        let n = null;
        try { n = t.matches?.(sel) ? t : t.querySelector(sel); } catch (e) {}
        if (!n) continue;
        const valor = campo === 'portada'
          ? (n.getAttribute?.('src') || n.getAttribute?.('data-src') || '')
          : campo === 'enlace' ? (n.getAttribute?.('href') || '')
            : textoLimpio(n.textContent);
        if (valor) {
          aciertos++;
          if (ejemplos.length < 3) ejemplos.push(campo === 'portada'
            ? textoLimpio(n.getAttribute?.('alt') || '') || 'imagen'
            : textoLimpio(valor).slice(0, 60));
        }
      }
      let puntos = aciertos * 10 - sel.length / 10;
      // Un selector genérico (div, span) acierta en el primer elemento
      // de la tarjeta, que en AnimeAV1 es «Episodio N», no el título.
      if (/^[a-z]+$/.test(sel)) puntos -= 25;
      if (campo === 'titulo' && ejemplos.length
        && ejemplos.every((e) => /^(episodio|cap[ií]tulo|cap\.?|hace)\b/i.test(e))) {
        puntos -= 40;
      }
      if (aciertos && (!mejor || puntos > mejor.puntos)) {
        mejor = { sel, aciertos, ejemplos, puntos };
      }
    }
    return mejor;
  }
  // «Entendido» con el ejemplo de esta tarjeta y, aparte, los de
  // otras tarjetas: antes iban mezclados con «·» y no se entendía.
  function textoEntendidoCampo(campo, r) {
    const ejemplos = (r?.ejemplos || []).filter(Boolean);
    if (!ejemplos.length) return 'detectado';
    let texto = ejemplos[0];
    if (ejemplos.length > 1) {
      texto += ' · en otras tarjetas: ' + ejemplos.slice(1).join(', ');
    }
    if (r.aciertos && tourGrupo.length && r.aciertos < tourGrupo.length) {
      texto += ` (en ${r.aciertos} de ${tourGrupo.length} tarjetas)`;
    }
    return texto;
  }
  const ETIQUETA_CAMPO = { tarjeta: 'Tarjetas', titulo: 'Título',
    portada: 'Portada', capitulo: 'Capítulo', enlace: 'Enlace',
    siguiente: 'Siguiente página' };
  // Ejemplo ampliado de una tarjeta con las opciones del paso
  // numeradas, para tocar sin adivinar en una página encogida.
  function pintarEjemploAmpliado(campo) {
    const caja = $('ejemploAmpliado');
    caja.textContent = '';
    const tarjeta = tourGrupo[0];
    const clon = tarjeta && clonDe(tarjeta);
    if (!clon) { caja.hidden = true; return; }
    const copia = clon.cloneNode(true);
    copia.classList.remove('tour-grupo', 'tour-campo', 'tour-sugerida');
    copia.querySelectorAll('.tour-grupo, .tour-campo, .tour-sugerida')
      .forEach((n) => n.classList.remove('tour-grupo', 'tour-campo', 'tour-sugerida'));
    const selectores = {
      titulo: 'h1, h2, h3, h4, [class*="title" i], [class*="titulo" i], [class*="name" i], header, header div, a',
      portada: 'img',
      capitulo: '[class*="chapter" i], [class*="capitulo" i], [class*="episode" i], [class*="episodio" i], span, div',
    }[campo] || '';
    const vistos = new Set();
    let numero = 0;
    for (const el of copia.querySelectorAll(selectores)) {
      if (numero >= 6) break;
      const texto = campo === 'portada'
        ? (el.getAttribute('alt') || 'imagen')
        : textoLimpio(el.textContent);
      if (!texto || texto.length > 90) continue;
      if (campo === 'capitulo'
        && !/(cap[ií]tulo|episodio|chapter|episode|cap\.?\s*\d)/i.test(texto)) continue;
      if (campo === 'titulo'
        && /^(episodio|cap[ií]tulo|hace|ver)\b/i.test(texto)) continue;
      if (campo === 'titulo' && el.querySelector('img')) continue;
      const clave = el.tagName + '|' + texto;
      if (vistos.has(clave)) continue;
      // Fuera contenedores que repiten el texto de un hijo ya numerado.
      if ([...vistos].some((v) => v.endsWith('|' + texto))) continue;
      vistos.add(clave);
      numero++;
      el.classList.add('opcion-tocable');
      const selActual = $(RECETA_POR_PASO[campo])?.value.trim();
      if (selActual) {
        try { if (el.matches(selActual)) el.classList.add('elegida'); } catch (e) {}
      }
      const badge = document.createElement('span');
      badge.className = 'opcion-numero';
      badge.textContent = String(numero);
      badge.setAttribute('aria-hidden', 'true');
      el.prepend(badge);
    }
    caja.append(copia);
    caja.hidden = false;
  }
  function pintarOpcionesSiguiente() {
    const caja = $('opcionesSiguiente');
    caja.textContent = '';
    if (!docAnalizado) { caja.hidden = true; return; }
    const vistos = new Set();
    const enlaces = [...docAnalizado.querySelectorAll('a[href]')]
      .filter((a) => {
        const href = a.getAttribute('href') || '';
        if (!href || href.startsWith('#')) return false;
        if (tourGrupo.some((t) => t.contains(a))) return false;
        const texto = textoLimpio(a.textContent);
        const marca = (a.getAttribute('rel') || '') + ' ' + (a.className || '')
          + ' ' + texto;
        return /\b(next|siguiente)\b/i.test(marca)
          || /^(siguiente|next|ver m[aá]s|cargar m[aá]s|»|›|→)$/i.test(texto);
      })
      .filter((a) => {
        const href = a.getAttribute('href');
        if (vistos.has(href)) return false;
        vistos.add(href);
        return true;
      }).slice(0, 4);
    for (const a of enlaces) {
      const b = document.createElement('button');
      b.type = 'button';
      const etiqueta = textoLimpio(a.textContent)
        .replace(/[«»›»→]+\s*$/g, '').trim() || 'Siguiente';
      b.textContent = etiqueta;
      try {
        const abs = new URL(a.getAttribute('href'), $('fuenteUrl').value.trim()).href;
        if (tourEntendido.siguiente === abs) b.classList.add('elegida');
        b.setAttribute('aria-pressed', String(tourEntendido.siguiente === abs));
      } catch (e) {}
      b.addEventListener('click', () => tocarEnTour(a));
      caja.append(b);
    }
    caja.hidden = !enlaces.length;
  }
  function pintarTour() {
    const paso = PASOS_TOUR[tourPaso];
    $('tourTitulo').textContent = paso.titulo;
    $('tourTexto').textContent = paso.texto;
    const resumen = PASOS_TOUR.filter((p) => tourEntendido[p.id]);
    const ultimo = resumen[resumen.length - 1];
    const caja = $('tourEntendido');
    caja.hidden = !ultimo;
    caja.textContent = ultimo
      ? `Entendido · ${ETIQUETA_CAMPO[ultimo.id]}: ${tourEntendido[ultimo.id]}`
        + (ultimo.id === paso.id ? ' — pulsa «Seguir» para continuar.' : '')
      : '';
    const esTarjeta = paso.id === 'tarjeta';
    const esCampo = ['titulo', 'portada', 'capitulo'].includes(paso.id);
    const esSiguiente = paso.id === 'siguiente';
    $('candidatos').hidden = !esTarjeta;
    $('candidatosEstado').hidden = !esTarjeta;
    $('iaPanel').hidden = !esTarjeta;
    $('ejemploAmpliado').hidden = !esCampo;
    $('opcionesSiguiente').hidden = !esSiguiente;
    $('tourPagina').hidden = esCampo || !tourDisponible;
    $('tourPaginaTitulo').hidden = !(esTarjeta || esSiguiente) || !tourDisponible;
    $('tourPaginaTitulo').textContent = esSiguiente
      ? 'O tócalo en la página' : 'O toca una tarjeta en la página';
    $('tourZoom').hidden = esCampo || !tourDisponible;
    if (esCampo) pintarEjemploAmpliado(paso.id);
    if (esSiguiente) pintarOpcionesSiguiente();
    resaltarTour();
  }
  function avisoTour(msg, sugeridos = []) {
    const caja = $('tourAviso');
    caja.hidden = !msg;
    caja.textContent = msg || '';
    if (sugeridos.length) {
      resaltarTour(sugeridos);
      clonDe(sugeridos[0])?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  function irPasoTour(n) {
    tourPaso = Math.max(0, Math.min(PASOS_TOUR.length - 1, n));
    avisoTour('');
    const paso = PASOS_TOUR[tourPaso];
    // El enlace se confirma solo: se propone el de la tarjeta.
    if (paso.id === 'enlace' && tourGrupo.length && !tourEntendido.enlace) {
      const r = inferirCampoTour('enlace', tourGrupo[0]);
      if (r) {
        $('recetaEnlace').value = r.sel;
        tourEntendido.enlace = r.ejemplos[0] || 'enlace de la tarjeta';
        refrescarPreviaAsistente();
      }
    }
    pintarTour();
    const pasoAsistenteDe = Object.entries(TOUR_POR_PASO_ASISTENTE)
      .find(([, t]) => t === tourPaso)?.[0];
    if (pasoAsistenteDe) irPasoAsistente(Number(pasoAsistenteDe));
  }
  function terminarTour() {
    // El enlace se confirma solo antes de la previa final.
    if (tourGrupo.length && !tourEntendido.enlace) {
      const r = inferirCampoTour('enlace', tourGrupo[0]);
      if (r) {
        $('recetaEnlace').value = r.sel;
        tourEntendido.enlace = r.ejemplos[0] || 'enlace de la tarjeta';
      }
    }
    if (!$('fuenteNombre').value.trim()) {
      $('fuenteNombre').value = nombreFuenteLibre(
        nombreBibliotecaManhwaweb($('fuenteUrl').value)
        || sugerirNombreFuente($('fuenteUrl').value, docAnalizado?.title || ''));
    }
    avisarNombreDuplicado();
    refrescarPreviaAsistente();
    irPasoAsistente(TOTAL_PASOS_ASISTENTE);
    probarAsistente();
    pintarCorregirTour();
  }
  function avanzarTour() {
    // Si la página no muestra capítulo (biblioteca de Manhwaweb), el
    // paso 5 no tiene nada que tocar: se salta solo y queda anotado.
    if (tourPaso === 2 && tourGrupo.length
      && !tourGrupo.some((t) => t.querySelector?.('.capitulo, [class*="chapter" i], [class*="capitulo" i], [class*="episode" i], [class*="episodio" i]'))
      && !itemsConRecetaActual().some((it) => it.capitulo)) {
      $('recetaCapitulo').value = '';
      tourEntendido.capitulo = 'no se muestra en esta página';
      irPasoTour(5);
      return;
    }
    // El paso de enlace no es pantalla: se confirma solo al terminar.
    if (tourPaso === 3) irPasoTour(5);
    else if (tourPaso >= PASOS_TOUR.length - 1) terminarTour();
    else irPasoTour(tourPaso + 1);
  }
  function tocarEnTour(original) {
    const paso = PASOS_TOUR[tourPaso];
    if (!original) return;
    if (paso.id === 'siguiente') {
      const enlace = original.closest?.('a[href]');
      if (!enlace) {
        avisoTour('Eso no es un enlace. Toca el botón «Siguiente» de la página o salta este paso.');
        return;
      }
      if (tourGrupo.some((t) => t.contains(enlace))) {
        avisoTour('Ese enlace es de una tarjeta, no el de siguiente página. Suele estar abajo del todo.');
        return;
      }
      let mejor = null;
      for (const sel of candidatosSelector(enlace)) {
        let n = [];
        try { n = [...docAnalizado.querySelectorAll(sel)]; } catch (e) { continue; }
        if (!n.includes(enlace) || n.length > 6) continue;
        const puntos = 20 - n.length * 2 - sel.length / 10;
        if (!mejor || puntos > mejor.puntos) mejor = { sel, puntos };
      }
      $('recetaSiguiente').value = mejor?.sel || 'a[rel="next"]';
      try {
        tourEntendido.siguiente = new URL(enlace.getAttribute('href'),
          $('fuenteUrl').value.trim()).href;
      } catch (e) { tourEntendido.siguiente = enlace.getAttribute('href') || ''; }
      avisoTour('');
      pintarTour();
      return;
    }
    if (paso.id === 'tarjeta') {
      if (enZonaProhibida(original)) {
        const sugerido = candidatosFuente[0]?.elementos || [];
        avisoTour('Eso parece un menú, un comentario o una zona que no es el listado. '
          + (sugerido.length
            ? 'Te he marcado con borde discontinuo la zona de novedades que he detectado: toca una de esas tarjetas.'
            : 'Busca la zona con las tarjetas de series y toca una.'), sugerido);
        return;
      }
      const inferido = inferirGrupoTour(original);
      if (!inferido) {
        const sugerido = candidatosFuente[0]?.elementos || [];
        avisoTour('Ahí no veo tarjetas repetidas de novedades. '
          + (sugerido.length
            ? 'Te marco la zona que he detectado: toca una de esas tarjetas.'
            : 'Toca una tarjeta que se repita con otras series.'), sugerido);
        return;
      }
      const elegido = elegirSelectorGrupo(inferido.grupo, inferido.elemento);
      const grupo = elegido?.coincidencias?.length >= 2
        ? elegido.coincidencias : inferido.grupo;
      // Campos de un grupo anterior ya no valen para este.
      for (const campo of ['titulo', 'portada', 'capitulo', 'enlace']) {
        delete tourEntendido[campo];
      }
      const items = aplicarGrupoTour(grupo, elegido?.sel || '');
      avisoTour(items.length <= 2
        ? 'Ojo: con ese grupo solo salen ' + items.length
          + ' novedades. Si no es la zona de novedades, toca otra tarjeta.'
        : '');
      pintarCandidatos();
      pintarTour();
      return;
    }
    // Campos dentro de la tarjeta.
    if (!tourGrupo.some((t) => t === original || t.contains(original))) {
      avisoTour('Toca dentro de una de las tarjetas iluminadas.');
      return;
    }
    const r = inferirCampoTour(paso.id, original);
    if (!r) {
      avisoTour(paso.id === 'portada'
        ? 'Ahí no veo una imagen. Toca la portada o salta el paso.'
        : 'No he entendido esa selección; toca justo el ' + ETIQUETA_CAMPO[paso.id].toLowerCase() + '.');
      return;
    }
    $(RECETA_POR_PASO[paso.id]).value = r.sel;
    tourEntendido[paso.id] = textoEntendidoCampo(paso.id, r);
    avisoTour('');
    refrescarPreviaAsistente();
    pintarTour();
  }
  $('tourPagina').addEventListener('click', (e) => {
    e.preventDefault();
    const clon = e.target.closest?.('[data-tid]');
    if (!clon) return;
    tocarEnTour(tourPorTid.get(clon.getAttribute('data-tid')));
  });
  $('tourReintentar')?.addEventListener('click', () => analizarPaginaAsistente());
  $('ejemploAmpliado').addEventListener('click', (e) => {
    const clon = e.target.closest?.('[data-tid]');
    if (!clon) return;
    tocarEnTour(tourPorTid.get(clon.getAttribute('data-tid')));
  });
  $('tourSaltar').addEventListener('click', () => {
    const paso = PASOS_TOUR[tourPaso];
    if (paso.id === 'siguiente') { terminarTour(); return; }
    $(RECETA_POR_PASO[paso.id]).value = '';
    tourEntendido[paso.id] = 'automático';
    refrescarPreviaAsistente();
    avanzarTour();
  });
  $('tourZoom').addEventListener('click', () => {
    const caja = $('tourPagina');
    const ampliada = caja.classList.toggle('ampliada');
    $('tourZoom').textContent = ampliada ? 'Reducir' : 'Ampliar';
    $('tourZoom').setAttribute('aria-pressed', String(ampliada));
  });
  // Receta ya escrita (editar, grupo de la lista o propuesta de la IA):
  // se refleja en el tour resaltada para confirmarla tocando.
  function sincronizarTourDesdeReceta(motivo = '') {
    if (!tourDisponible || !docAnalizado) return;
    const sel = $('recetaItem').value.trim();
    let grupo = [];
    if (sel) {
      try { grupo = [...docAnalizado.querySelectorAll(sel)].slice(0, 80); }
      catch (e) {}
    }
    if (grupo.length) {
      tourGrupo = grupo;
      const items = itemsConRecetaActual();
      tourEntendido.tarjeta = `${grupo.length} tarjetas como esta`
        + (items.length ? ` · ${items.length} series detectadas` : '');
      for (const campo of ['titulo', 'portada', 'capitulo', 'enlace']) {
        const selCampo = $(RECETA_POR_PASO[campo]).value.trim();
        if (!selCampo) { delete tourEntendido[campo]; continue; }
        const r = inferirCampoTour(campo,
          grupo[0].querySelector?.(selCampo) || grupo[0]);
        tourEntendido[campo] = r ? textoEntendidoCampo(campo, r) : 'detectado';
      }
      const selSig = $('recetaSiguiente').value.trim();
      if (selSig) {
        try {
          const n = docAnalizado.querySelector(selSig);
          if (n?.getAttribute('href')) {
            tourEntendido.siguiente = new URL(n.getAttribute('href'),
              $('fuenteUrl').value.trim()).href;
          }
        } catch (e) {}
      }
    }
    tourPaso = 0;
    pintarTour();
    if (motivo) avisoTour(motivo, grupo);
    else if (grupo.length) {
      clonDe(grupo[0])?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }
  function pintarCorregirTour() {
    const caja = $('tourCorregir');
    caja.textContent = '';
    if (!tourDisponible) return;
    for (const [i, paso] of PASOS_TOUR.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'selector-cancelar';
      b.textContent = paso.id === 'tarjeta' ? 'Corregir series' : 'Corregir ' + ETIQUETA_CAMPO[paso.id].toLowerCase();
      b.addEventListener('click', () => irPasoTour(i === 4 ? 3 : i));
      caja.append(b);
    }
    const avisos = avisosPreviaTour(itemsPruebaAsistente);
    const cajaAvisos = $('tourAvisosPrevia');
    cajaAvisos.hidden = !avisos.length;
    cajaAvisos.textContent = avisos.join(' ');
  }

  async function analizarPaginaAsistente() {
    const url = $('fuenteUrl').value.trim();
    if (!urlFuenteValida(url)) {
      $('fuenteError').textContent = 'Pon una URL http/https válida de la página de novedades.';
      return false;
    }
    const aviso = avisoUrlFuente(url);
    if (aviso.aviso && avisoUrlAceptado !== url) {
      avisoUrlAceptado = url;
      $('fuenteError').textContent = aviso.aviso
        + ' Pulsa «Analizar página» otra vez si quieres usarla igualmente.';
      return false;
    }
    $('fuenteError').textContent = '';
    $('asistenteSiguiente').disabled = true;
    $('asistenteSiguiente').textContent = 'Leyendo la página…';
    try {
      htmlAnalizado = await traerTexto(apiConocidaFuente(url) || url);
      lecturaFallidaUrl = '';
      const fuente = fuenteTemporal() || validarFuente({
        nombre: 'Fuente nueva', url, tipo: $('fuenteTipo').value, manual: true, receta: {},
      });
      candidatosFuente = await detectarCandidatos(htmlAnalizado, fuente);
      if (!candidatosFuente.length) {
        // RSS/Atom o receta automática como único candidato.
        const items = parsearFuente(htmlAnalizado, fuente);
        if (items.length) {
          candidatosFuente = [{
            id: 'automatico', nombre: 'Conjunto 1', receta: {}, items,
            elementos: [], puntos: 0, stats: {},
          }];
        }
      }
      if (!$('fuenteNombre').value.trim()) {
        $('fuenteNombre').value = nombreFuenteLibre(
          nombreBibliotecaManhwaweb(url)
          || sugerirNombreFuente(url, docAnalizado?.title || ''));
      }
      avisarNombreDuplicado();
      const noSoportados = paramsNoSoportadosManhwaweb(url);
      if (noSoportados.length) {
        $('fuenteError').textContent = 'Ojo: Manhwaweb no deja aplicar '
          + noSoportados.map((k) => '«' + k + '»').join(', ')
          + ' desde su API, así que ese filtro no se tendrá en cuenta. '
          + 'El resto de filtros y el orden sí se conservan.';
      }
      candidatoElegido = candidatosFuente.length ? 0 : -1;
      let itemsRespaldo = [];
      try { itemsRespaldo = parsearFuente(htmlAnalizado, fuente); } catch (e) {}
      construirVistaTour(itemsRespaldo);
      if (tourSustituto) {
        // El grupo tocable es el de las tarjetas sustitutas detectadas.
        const elementos = [...docAnalizado.querySelectorAll('article.novedad-sustituta')];
        candidatosFuente = [{
          id: 'sustituto', nombre: 'Conjunto 1',
          receta: { item: 'article.novedad-sustituta' },
          items: itemsRespaldo, elementos, puntos: 0, stats: {},
        }];
        candidatoElegido = 0;
      }
      tourPaso = 0;
      irPasoAsistente(2);
      pintarTour();
      $('candidatosEstado').textContent = candidatosFuente.length
        ? `He encontrado ${candidatosFuente.length} conjunto${candidatosFuente.length === 1 ? '' : 's'} posible${candidatosFuente.length === 1 ? '' : 's'}. El primero es el que mejor encaja.`
        : 'No he encontrado las series en esa página. Puedes que lo detecte la IA, seguir a mano o revisar la dirección.';
      pintarCandidatos();
      if ($('recetaItem').value.trim()) {
        // Editando una fuente: su receta se enseña en el tour.
        poblarCamposAsistente(candidatosFuente[candidatoElegido] || null);
        sincronizarTourDesdeReceta();
      } else if (candidatosFuente[0]?.elementos?.length) {
        // Sugerencia suave: zona detectada marcada, pero elige tocando.
        poblarCamposAsistente(candidatosFuente[0]);
        avisoTour(tourSustituto
          ? 'Esa página exige JavaScript o devuelve datos, así que te muestro las novedades reales que he detectado en ella. Toca una tarjeta para empezar el tour.'
          : 'Te marco con borde discontinuo la zona de novedades que he detectado. Toca una tarjeta para empezar el tour.',
          candidatosFuente[0].elementos);
        refrescarPreviaAsistente();
      } else { poblarCamposAsistente(null); refrescarPreviaAsistente(); }
      return true;
    } catch (e) {
      lecturaFallidaUrl = url;
      $('fuenteError').textContent = (e?.message || 'No se pudo leer la fuente.')
        + ' Si la web bloquea la lectura o no da CORS, puedes abrirla en otra pestaña para comprobar la URL y continuar con una receta manual.';
      irPasoAsistente(1);
      return false;
    } finally {
      $('asistenteSiguiente').disabled = false;
      irPasoAsistente(pasoAsistente);
    }
  }
  function probarAsistente() {
    const fuente = fuenteTemporal();
    if (!fuente) {
      $('fuenteError').textContent = 'Pon un nombre y una URL http/https válida.';
      return [];
    }
    $('fuenteError').textContent = '';
    itemsPruebaAsistente = htmlAnalizado ? itemsConRecetaActual() : [];
    const r = resumenPruebaFuente(itemsPruebaAsistente);
    const avisos = [];
    if (r.duplicados) avisos.push(r.duplicados + ' duplicadas');
    if (r.sinCapitulo) avisos.push(r.sinCapitulo + ' sin capítulo detectado');
    if (r.sinPortada) avisos.push(r.sinPortada + ' sin portada');
    if (r.titulosVacios) avisos.push(r.titulosVacios + ' con título vacío');
    $('fuentePrueba').textContent = r.total
      ? `Detectadas ${r.total} novedades${avisos.length ? ' (' + avisos.join(', ') + ')' : ''}. Primeras: `
        + itemsPruebaAsistente.slice(0, 5)
          .map((it) => `«${it.titulo}»${it.capitulo ? ' cap. ' + it.capitulo : ''}`).join(' · ')
      : 'No se detectó ninguna novedad útil. Vuelve atrás, elige otro grupo o ajusta los selectores.';
    pintarPrevia($('asistentePreviaFinal'), itemsPruebaAsistente);
    actualizarBotonGuardar();
    return itemsPruebaAsistente;
  }
  function actualizarBotonGuardar() {
    $('fuenteGuardar').disabled = !(itemsPruebaAsistente.length
      || $('fuenteGuardarIgual').checked);
  }
  $('fuenteGuardarIgual').addEventListener('change', actualizarBotonGuardar);
  for (const [, idSelect, idReceta] of CAMPOS_ASISTENTE) {
    $(idSelect).addEventListener('change', (e) => {
      $(idReceta).value = e.target.value;
      refrescarPreviaAsistente();
    });
    $(idReceta).addEventListener('input', () => {
      poblarCamposAsistente(candidatosFuente[candidatoElegido] || null);
      refrescarPreviaAsistente();
    });
  }
  $('recetaItem').addEventListener('input', refrescarPreviaAsistente);
  $('recetaSiguiente').addEventListener('input', refrescarPreviaAsistente);
  $('asistenteAtras').addEventListener('click', () => {
    if (pasoAsistente >= 3 && pasoAsistente <= 6) {
      irPasoTour(TOUR_POR_PASO_ASISTENTE[pasoAsistente - 1] ?? 0);
      if (pasoAsistente === 3) irPasoAsistente(2);
    } else irPasoAsistente(pasoAsistente - 1);
  });
  $('asistenteSiguiente').addEventListener('click', async () => {
    $('fuenteError').textContent = '';
    if (pasoAsistente === 1) {
      if (lecturaFallidaUrl === $('fuenteUrl').value.trim()) {
        poblarCamposAsistente(null);
        terminarTour();
        return;
      }
      await analizarPaginaAsistente();
    } else if (pasoAsistente === 2) {
      if (!tourGrupo.length && candidatoElegido >= 0) {
        elegirCandidato(candidatoElegido);
      }
      if (!tourGrupo.length && !$('recetaItem').value.trim()) {
        avisoTour('Toca primero el conjunto que sean las series.');
        return;
      }
      irPasoTour(1);
    } else if (pasoAsistente >= 3 && pasoAsistente <= 5) {
      const paso = PASOS_TOUR[tourPaso];
      if (paso && !tourEntendido[paso.id]) {
        tourEntendido[paso.id] = 'automático';
        $(RECETA_POR_PASO[paso.id]).value = '';
        refrescarPreviaAsistente();
      }
      avanzarTour();
    } else if (pasoAsistente === 6) {
      terminarTour();
    }
  });
  $('fuenteProbar').addEventListener('click', async () => {
    $('fuentePrueba').textContent = 'Probando la fuente…';
    try {
      const urlPrueba = $('fuenteUrl').value.trim();
      htmlAnalizado = await traerTexto(apiConocidaFuente(urlPrueba) || urlPrueba);
      await detectarCandidatos(htmlAnalizado, fuenteTemporal());
      let itemsPrueba = [];
      try { itemsPrueba = parsearFuente(htmlAnalizado, fuenteTemporal()); } catch (e) {}
      construirVistaTour(itemsPrueba);
      sincronizarTourDesdeReceta();
      probarAsistente();
    } catch (e) {
      $('fuentePrueba').textContent = '';
      $('fuenteError').textContent = e?.message || 'No se pudo leer la fuente.';
      actualizarBotonGuardar();
    }
  });
  $('fuenteGuardar').addEventListener('click', () => {
    const fuente = leerFormularioFuente();
    if (!fuente) { $('fuenteError').textContent = 'Pon un nombre y una URL http/https válida.'; return; }
    if (!itemsPruebaAsistente.length && !$('fuenteGuardarIgual').checked) {
      $('fuenteError').textContent = 'La prueba no detectó novedades útiles. Ajusta la receta o marca guardar igualmente.';
      return;
    }
    const duplicada = estadoFuentes.manuales.find((f) => f.id !== fuente.id
      && f.url === fuente.url);
    if (duplicada) {
      $('fuenteError').textContent = `Ya tienes una fuente con esa URL: «${duplicada.nombre}». Edítala desde gestión en vez de duplicarla.`;
      return;
    }
    const i = estadoFuentes.manuales.findIndex((f) => f.id === fuente.id);
    if (i >= 0) {
      const huellaAntes = huellaFuente(estadoFuentes.manuales[i]);
      estadoFuentes.manuales[i] = fuente;
      delete cacheNovedades[fuente.id]; // URL/receta pueden haber cambiado
      try { localStorage.setItem(CLAVE_CACHE, JSON.stringify(cacheNovedades)); } catch (e) {}
      if (huellaAntes !== huellaFuente(fuente)) {
        // Otra página/receta: el registro de vistos ya no es de esta
        // fuente; se siembra de nuevo sin avalancha.
        delete vistosDescubrir.fuentes[fuente.id];
        guardarVistos();
        if (visitaDescubrir?.fuenteId === fuente.id) {
          clearTimeout(visitaDescubrir.temporizador);
          visitaDescubrir = null;
        }
        estadosFuente.delete(fuente.id);
      }
    }
    else estadoFuentes.manuales.push(fuente);
    guardarFuentes();
    $('fuenteDialogo').close();
    pintarMenuFuentes();
    if (fuenteActivaId === fuente.id) cargarFuente(true);
    else cambiarFuente(fuente.id);
    toast(`Fuente «${fuente.nombre}» guardada`);
  });
  $('fuenteBorrar').addEventListener('click', () => {
    const fuente = estadoFuentes.manuales.find((f) => f.id === fuenteEditandoId);
    if (!fuente) return;
    $('fuenteDialogo').close();
    eliminarFuente(fuente);
  });
  $('fuenteCancelar').addEventListener('click', () => $('fuenteDialogo').close());

  // --- IA opcional: clave propia, solo en este dispositivo ---
  function cargarConfigIA() {
    let cfg = {};
    try { cfg = JSON.parse(localStorage.getItem(CLAVE_IA) || '{}') || {}; } catch (e) {}
    $('iaEndpoint').value = typeof cfg.endpoint === 'string' ? cfg.endpoint : '';
    $('iaModelo').value = typeof cfg.modelo === 'string' ? cfg.modelo : '';
    let clave = '';
    try { clave = localStorage.getItem(CLAVE_IA_CLAVE) || ''; } catch (e) {}
    $('iaClave').value = clave;
    $('iaEstado').textContent = clave
      ? 'Hay una clave guardada solo en este dispositivo.'
      : 'Sin clave: el asistente normal sigue funcionando.';
  }
  function guardarConfigIA() {
    try {
      localStorage.setItem(CLAVE_IA, JSON.stringify({
        endpoint: $('iaEndpoint').value.trim().slice(0, 300),
        modelo: $('iaModelo').value.trim().slice(0, 100),
      }));
      const clave = $('iaClave').value.trim();
      if (clave) localStorage.setItem(CLAVE_IA_CLAVE, clave);
      else localStorage.removeItem(CLAVE_IA_CLAVE);
    } catch (e) {}
  }
  $('iaBorrarClave').addEventListener('click', () => {
    $('iaClave').value = '';
    try { localStorage.removeItem(CLAVE_IA_CLAVE); } catch (e) {}
    guardarConfigIA();
    $('iaEstado').textContent = 'Clave borrada de este dispositivo.';
  });
  async function llamarIA() {
    const endpoint = endpointChatIA($('iaEndpoint').value);
    const modelo = $('iaModelo').value.trim();
    const clave = $('iaClave').value.trim();
    if (!endpoint) throw new Error('Pon una dirección https válida del servicio de IA (compatible con OpenAI).');
    if (!modelo) throw new Error('Pon el nombre del modelo, por ejemplo gpt-4o-mini.');
    if (!clave) throw new Error('Falta tu clave de IA. Sin clave, usa el asistente normal.');
    if (!htmlAnalizado) throw new Error('Primero analiza la página en el paso 1.');
    guardarConfigIA();
    if (MOCK && endpoint.includes('ejemplo-ia.test')) {
      if (modelo === 'invalido') return { item: '!!!', explicacion: 'respuesta de prueba inválida' };
      return {
        item: '.novedad', titulo: 'h3', enlace: 'a', portada: 'img',
        capitulo: 'span', cuando: 'time',
        explicacion: 'Tarjetas .novedad con título y capítulo (IA simulada)',
      };
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(endpoint, {
        method: 'POST', signal: ctrl.signal, credentials: 'omit',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + clave },
        body: JSON.stringify({
          model: modelo, temperature: 0,
          messages: [
            { role: 'system', content: 'Eres un experto en scraping. Responde SOLO con un objeto JSON, sin markdown ni código.' },
            { role: 'user', content:
              'De este HTML público de una página de novedades de anime/manga, '
              + 'devuelve selectores CSS para extraer cada novedad: '
              + '{"item":"selector de cada tarjeta","titulo":"selector dentro de la tarjeta",'
              + '"enlace":"selector del enlace","portada":"selector de la imagen",'
              + '"capitulo":"selector del capítulo/episodio","cuando":"selector de la fecha",'
              + '"explicacion":"una frase"}. '
              + 'URL: ' + $('fuenteUrl').value.trim() + '\nHTML:\n'
              + limpiarHtmlParaIA(htmlAnalizado) },
          ],
        }),
      });
      if (!r.ok) throw new Error('El servicio de IA respondió ' + r.status + '. Revisa dirección, modelo y clave.');
      const datos = await r.json();
      const contenido = datos?.choices?.[0]?.message?.content;
      const json = extraerJsonIA(contenido);
      if (!json) throw new Error('La IA no devolvió un JSON válido; se sigue con el asistente normal.');
      return json;
    } catch (e) {
      if (e?.name === 'AbortError') throw new Error('La IA tardó demasiado; se sigue con el asistente normal.');
      throw e;
    } finally { clearTimeout(t); }
  }
  $('iaMejorar').addEventListener('click', async () => {
    const btn = $('iaMejorar');
    btn.disabled = true;
    $('iaEstado').textContent = 'Preguntando a la IA…';
    try {
      const propuesta = validarRecetaIA(await llamarIA());
      if (!propuesta) throw new Error('La IA devolvió selectores no válidos; se sigue con el asistente normal.');
      const fuente = fuenteTemporal();
      if (!fuente) throw new Error('Revisa la URL de la fuente antes de usar la IA.');
      const items = parsearFuente(htmlAnalizado,
        { ...fuente, receta: propuesta.receta });
      if (items.length < 2) {
        throw new Error('La propuesta de la IA solo detecta ' + items.length
          + ' novedades al probarla aquí, así que no se aplica.');
      }
      candidatosFuente = [{
        id: 'ia', nombre: 'Propuesta de la IA', receta: propuesta.receta,
        explicacion: propuesta.explicacion, items, elementos: [], puntos: Infinity, stats: {},
      }, ...candidatosFuente.filter((c) => c.id !== 'ia')];
      $('iaEstado').textContent = 'La IA propone un grupo que detecta '
        + items.length + ' novedades. Te lo enseño resaltado en el tour: confírmalo tocando o con «Está bien, seguir».';
      pintarCandidatos();
      elegirCandidato(0);
      $('iaPanel').open = false;
      sincronizarTourDesdeReceta('Esto es lo que ha detectado la IA. Si encaja, pulsa Seguir; si no, toca otra tarjeta.');
    } catch (e) {
      $('iaEstado').textContent = e?.message || 'La IA falló; se sigue con el asistente normal.';
    } finally { btn.disabled = false; }
  });

  function pintarGestionFuentes() {
    const caja = $('gestionListas');
    caja.textContent = '';
    $('gestionRestaurar').hidden = !estadoFuentes.ocultas.length;
    const todas = fuentes();
    if (!todas.length) {
      const p = document.createElement('p');
      p.className = 'selector-obra';
      p.textContent = 'No tienes ninguna fuente. Añade una o restaura AnimeAV1 y Manhwaweb.';
      caja.append(p);
      return;
    }
    todas.forEach((f, idx) => {
      const fila = document.createElement('div');
      fila.className = 'gestion-fila';
      const nombre = document.createElement('span');
      nombre.className = 'selector-nombre';
      nombre.textContent = f.nombre + (f.manual ? '' : ' · por defecto');
      const acciones = document.createElement('span');
      acciones.className = 'gestion-acciones';
      const mover = (dir) => {
        const orden = todas.map((x) => x.id);
        const j = idx + dir;
        if (j < 0 || j >= orden.length) return;
        [orden[idx], orden[j]] = [orden[j], orden[idx]];
        estadoFuentes.orden = orden;
        guardarFuentes();
        pintarMenuFuentes();
        pintarGestionFuentes();
      };
      const subir = document.createElement('button');
      subir.type = 'button'; subir.className = 'btn-mini'; subir.textContent = '↑';
      subir.setAttribute('aria-label', 'Subir ' + f.nombre);
      subir.disabled = idx === 0;
      subir.addEventListener('click', () => mover(-1));
      const bajar = document.createElement('button');
      bajar.type = 'button'; bajar.className = 'btn-mini'; bajar.textContent = '↓';
      bajar.setAttribute('aria-label', 'Bajar ' + f.nombre);
      bajar.disabled = idx === todas.length - 1;
      bajar.addEventListener('click', () => mover(1));
      acciones.append(subir, bajar);
      if (f.manual) {
        const editar = document.createElement('button');
        editar.type = 'button'; editar.className = 'btn-mini'; editar.textContent = 'Editar';
        editar.addEventListener('click', () => { $('gestionDialogo').close(); abrirFormularioFuente(f); });
        acciones.append(editar);
      }
      const eliminar = document.createElement('button');
      eliminar.type = 'button'; eliminar.className = 'btn-mini peligro';
      eliminar.textContent = 'Eliminar';
      eliminar.setAttribute('aria-label', 'Eliminar la fuente ' + f.nombre);
      eliminar.addEventListener('click', () => eliminarFuente(f));
      acciones.append(eliminar);
      fila.append(nombre, acciones);
      caja.append(fila);
    });
  }
  $('btnGestionFuentes').addEventListener('click', () => {
    pintarGestionFuentes();
    const dlg = $('gestionDialogo');
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  });
  $('gestionCerrar').addEventListener('click', () => $('gestionDialogo').close());
  $('gestionAnadir').addEventListener('click', () => {
    $('gestionDialogo').close();
    abrirFormularioFuente(null);
  });
  $('gestionRestaurar').addEventListener('click', restaurarFuentesDefecto);


  // --- Buscador local, actualizar, personalización y menú de tarjeta ---
  $('buscador').addEventListener('input', (e) => {
    filtroTexto = e.target.value.trim();
    pintarItems();
  });
  $('buscador').addEventListener('search', (e) => {
    if (!e.target.value.trim()) { filtroTexto = ''; pintarItems(); }
  });
  $('btnActualizar').addEventListener('click', async () => {
    const btn = $('btnActualizar');
    if (btn.disabled) return;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    try { await cargarFuente(true); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  });
  // Descubrir infinito: botón accesible + centinela de scroll. Con un
  // filtro activo no se autocarga (las coincidencias pueden ser pocas
  // y el centinela dispararía en bucle); el botón sigue disponible.
  $('btnCargarMas')?.addEventListener('click', () => cargarMas());
  if ('IntersectionObserver' in window && $('centinelaMas')) {
    const observadorMas = new IntersectionObserver((entradas) => {
      if (!entradas.some((en) => en.isIntersecting)) return;
      if (filtroTexto) return;
      const fuente = fuenteActiva();
      const e = fuente ? estadosFuente.get(fuente.id) : null;
      if (fuente && e && !e.cargandoMas && !e.errorMas
        && puedeCargarMas(fuente, e)) cargarMas();
    }, { rootMargin: '700px 0px' });
    observadorMas.observe($('centinelaMas'));
  }
  // Pull-to-refresh (panel-bridge): recarga la fuente activa como el botón.
  window.__recargarPanel = async () => {
    const r = await cargarFuente(true);
    if (r?.ok) return { ok: true };
    return {
      ok: false,
      error: r?.conCache
        ? 'No se pudo actualizar; se muestra lo guardado'
        : 'No se pudo actualizar',
    };
  };
  const avisarCarcasa = (type, extra = {}) => {
    if (enCarcasa) parent.postMessage({ source: 'anime-biblioteca', type, ...extra }, location.origin);
  };
  $('btnPersonalizarDesc').addEventListener('click', () => {
    if (enCarcasa) avisarCarcasa('abrir-personalizacion');
    else toast('La personalización vive en la app principal (carcasa).');
  });
  $('btnIrAnime').addEventListener('click', () => avisarCarcasa('ir', { panel: 'anime' }));
  $('btnIrBiblioteca').addEventListener('click', () => avisarCarcasa('ir', { panel: 'biblioteca' }));
  function aplicarPrefsDescubrir() {
    if (!prefsDesc) return;
    const barra = $('accionesRapidas');
    prefsDesc.accionesRapidas.forEach(({ id, activa }) => {
      const b = barra.querySelector(`[data-accion="${id}"]`);
      if (b) { b.hidden = !activa; barra.append(b); }
    });
    barra.append($('btnGestionFuentes'));
    cerrarMenuTarjeta();
    // El interruptor de avisos vive en ⚙ y se refleja en
    // descubrirAvisarNuevos; al cambiar, marcas y badge al momento.
    pintarMenuFuentes();
    pintarCabeceraFuente();
    pintarItems();
    avisarBadgeDescubrir(true);
  }
  let prefsDescJson = JSON.stringify(prefsDesc);
  PrefsDesc?.suscribir((nuevas) => {
    const json = JSON.stringify(nuevas);
    if (json === prefsDescJson) return;
    prefsDescJson = json;
    prefsDesc = nuevas;
    aplicarPrefsDescubrir();
  });
  const menuTarjeta = $('menuTarjeta');
  let menuOrigen = null;
  function cerrarMenuTarjeta(devolverFoco = false) {
    if (menuTarjeta.hidden) return;
    menuTarjeta.hidden = true;
    menuTarjeta.textContent = '';
    if (devolverFoco) menuOrigen?.focus();
    menuOrigen = null;
  }
  function abrirMenuTarjeta(m, x, y, origen) {
    if (!m || !menuActivo()) return;
    menuOrigen = origen || null;
    menuTarjeta.textContent = '';
    const b = estadoBoton(m);
    const acciones = [];
    if (prefsDesc.menus.anadir) {
      acciones.push({ texto: b.etiqueta, deshabilitada: b.deshabilitado, fn: () => anadirMedia(m) });
    }
    if (prefsDesc.menus.fuente && /^https?:\/\//.test(m._item.url)) {
      acciones.push({
        texto: 'Abrir en ' + (fuenteActiva()?.nombre || 'la fuente') + ' ↗',
        fn: () => window.open(m._item.url, '_blank', 'noopener,noreferrer'),
      });
    }
    if (prefsDesc.menus.copiar) {
      acciones.push({
        texto: 'Copiar título',
        fn: async () => {
          try { await navigator.clipboard.writeText(tituloDe(m)); toast('Título copiado'); }
          catch (e) { toast('No se pudo copiar el título'); }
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
    const ancho = menuTarjeta.offsetWidth, alto = menuTarjeta.offsetHeight;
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
  function mockFuente(url) {
    // Estructuras como las reales (22-12-2026): Manhwaweb responde el
    // JSON de su API y AnimeAV1 tarjetas <article> con el enlace como
    // capa vacía sobre la portada. v1.6.0: varias páginas por fuente
    // para probar el scroll infinito (con duplicados entre páginas).
    if (url.includes('manhwaweb') && !url.includes('api.manhwaweb')) {
      // Portada real: SPA, cáscara vacía sin tarjetas (v1.7.1).
      return Promise.resolve('<!DOCTYPE html><html lang="es"><head><title>Manhwaweb</title>'
        + '<script type="module" src="/assets/index.js"></script></head>'
        + '<body><div id="root"></div><noscript></noscript></body></html>');
    }
    if (url.includes('manhwaweb') && url.includes('/manhwa/library')) {
      // Biblioteca fiel a su API: { data: [{ real_id, the_real_name,
      // _imagen, _status, _erotico, _tipo }], next } sin capítulo, y
      // páginas desde 0 conservando orden/filtros de la URL pegada.
      const q = new URL(url).searchParams;
      const paginaLib = Math.max(0, Number(q.get('page') || 0));
      const popular = q.get('order_item') === 'popularidad';
      const obra = (nombre, id, tipo) => ({
        real_id: id, the_real_name: nombre,
        _imagen: `https://img2mw.xyz/manhwas/${id}/cover_1.webp`,
        _status: 'publicandose', _erotico: q.get('erotico') || '',
        _tipo: tipo,
      });
      const paginasLib = popular ? {
        0: [obra('Solo Leveling', 'solo-leveling_1', 'manhwa'),
          obra('Overgeared', 'overgeared_1741374576975', 'manhwa'),
          obra('Kusuriya no Hitorigoto', 'kusuriya-no-hitorigoto_123', 'manga')],
        1: [obra('Overgeared', 'overgeared_1741374576975', 'manhwa'),
          obra('Tempal: Item no Chikara', 'tempal-item-no-chikara_456', 'manhwa'),
          obra('Novela Popular', 'novela-popular_9', 'novela')],
        2: [obra('Última Popular', 'ultima-popular_7', 'manhwa')],
      } : {
        0: [obra('Biblioteca Uno', 'biblioteca-uno_1', 'manhwa'),
          obra('Biblioteca Dos', 'biblioteca-dos_2', 'manga')],
      };
      const datosLib = paginasLib[paginaLib] || [];
      return Promise.resolve(JSON.stringify({
        data: datosLib,
        next: !!paginasLib[paginaLib + 1],
      }));
    }
    if (url.includes('manhwaweb')) {
      const ahora = Date.now();
      // Fiel a la API real comprobada el 22-12-2026: /latest/new-manhwa
      // NO pagina —page/p se ignoran y devuelve siempre la misma tanda—
      // y /latest/new-manhwa/2 da 404. El mock anterior inventaba
      // páginas y enmascaró el fallo real dos veces.
      if (/\/latest\/new-manhwa\//.test(url)) {
        const e = new Error('La fuente respondió 404');
        e.code = 'FUENTE_HTTP'; e.status = 404;
        return Promise.reject(e);
      }
      const serie = (nombre, cap, horas, id, tipo) => ({
        name_manhwa: nombre, chapter: cap, create: ahora - horas * 3600e3,
        img: `https://img2mw.xyz/manhwas/${id}/cover_1.webp`,
        id_rel: id, _tipo: tipo,
      });
      return Promise.resolve(JSON.stringify({ manhwas: {
        manhwas_esp: [
          serie('Overgeared', 310, 2, 'overgeared_1741374576975', 'manhwa'),
          serie('Kusuriya no Hitorigoto', 80, 5, 'kusuriya-no-hitorigoto_123', 'manga'),
          serie('Tempal: Item no Chikara', 12.5, 26, 'tempal-item-no-chikara_456', 'manhwa'),
        ], _manhwas: [], manhwas_raw: [],
      } }));
    }
    if (url.includes('falla')) {
      const pagina = Number(new URL(url).searchParams.get('page') || 1);
      if (pagina >= 2) {
        const e = new Error('sin red (mock)');
        e.code = 'FUENTE_RED';
        return Promise.reject(e);
      }
      const tarjetaF = (slug, titulo, cap) => `<article class="post-card"><a href="https://falla.test/manga/${slug}/capitulo-${cap}"><h2 class="post-title">${titulo}</h2><span class="chapter">Capítulo ${cap}</span></a></article>`;
      return Promise.resolve(`<html><body>${tarjetaF('uno', 'Falla Uno', 5)}${tarjetaF('dos', 'Falla Dos', 2)}<a rel="next" href="https://falla.test/novedades?page=2">Siguiente »</a></body></html>`);
    }
    if (url.includes('feed.test')) {
      const entrada = (slug, titulo, cap) => `<item><title>${titulo} Capítulo ${cap}</title><link>https://feed.test/manga/${slug}/capitulo-${cap}</link><pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate></item>`;
      return Promise.resolve('<?xml version="1.0"?><rss version="2.0"><channel><title>Feed Test</title>'
        + entrada('uno', 'Feed Uno', 5) + entrada('dos', 'Feed Dos', 2) + entrada('tres', 'Feed Tres', 9)
        + '</channel></rss>');
    }
    if (url.includes('bloqueada')) {
      const e = new Error(mensajeErrorFuente({ code: 'FUENTE_HTTP', status: 403 }).texto);
      e.code = 'FUENTE_HTTP'; e.status = 403;
      return Promise.reject(e);
    }
    if (url.includes('otra')) {
      const pagina = Number(new URL(url).searchParams.get('page') || 1);
      const tarjetaOtra = (slug, titulo, cap) => `<article class="post-card"><a href="https://otra.test/manga/${slug}/capitulo-${cap}"><img src="https://otra.test/${slug}.jpg" alt="${titulo}"><h2 class="post-title">${titulo}</h2><span class="chapter">Capítulo ${cap}</span><time>hace 2 horas</time></a></article>`;
      if (pagina >= 3) {
        return Promise.resolve(`<html><head><title>Otra Web | Novedades</title></head><body>
          ${tarjetaOtra('delta', 'Delta', 2)}
        </body></html>`);
      }
      if (pagina === 2) {
        return Promise.resolve(`<html><head><title>Otra Web | Novedades</title></head><body>
          ${tarjetaOtra('gamma', 'Gamma', 21)}
          ${tarjetaOtra('delta', 'Delta', 3)}
          <a rel="next" href="https://otra.test/novedades?page=3">Siguiente »</a>
        </body></html>`);
      }
      return Promise.resolve(`<html><head><title>Otra Web | Novedades</title></head><body>
        <nav class="menu-principal"><a href="/">Inicio</a><a href="/manga">Manga</a><a href="/login">Entrar</a></nav>
        <main>
        ${tarjetaOtra('alpha', 'Alpha', 9)}
        ${tarjetaOtra('beta', 'Beta', 4)}
        ${tarjetaOtra('gamma', 'Gamma', 21)}
        </main>
        <section class="comentarios"><div class="comentario"><img class="avatar" src="https://otra.test/avatar1.jpg" alt="avatar"><a href="/usuario/uno">Uno</a><p>Gran capítulo</p></div>
        <div class="comentario"><img class="avatar" src="https://otra.test/avatar2.jpg" alt="avatar"><a href="/usuario/dos">Dos</a><p>Esperando el siguiente</p></div></section>
        <a rel="next" href="https://otra.test/novedades?page=2">Siguiente »</a>
      </body></html>`);
    }

    if (url.includes('tour2')) {
      const pagina = Number(new URL(url).searchParams.get('pagina') || 1);
      const obra = (slug, titulo, cap, hash) => `<li class="obra css-${hash}"><div class="cover-wrap"><img data-src="https://tour2.test/${slug}.jpg" alt="${titulo}"></div><a class="name" href="https://tour2.test/obra/${slug}">${titulo}</a><span class="ep">Episodio ${cap}</span></li>`;
      if (pagina >= 2) {
        return Promise.resolve(`<html><head><title>Tour2 Novedades</title></head><body>
          <ul class="lista-obras">${obra('cuatro', 'Cuatro', 2, 'x9f3k2')}${obra('cinco', 'Cinco', 8, 'a1b2c3')}</ul>
        </body></html>`);
      }
      return Promise.resolve(`<html><head><title>Tour2 Novedades</title></head><body>
        <header class="site-header"><a href="/">Tour2</a></header>
        <ul class="lista-obras">
          ${obra('uno', 'Uno', 12, 'x9f3k2')}
          ${obra('dos', 'Dos', 5, 'a1b2c3')}
          ${obra('tres', 'Tres', 30, 'z7y6x5')}
        </ul>
        <div class="pagination"><a class="pagina-siguiente" href="https://tour2.test/novedades?pagina=2">Siguiente</a></div>
        <script>alert('no debe ejecutarse')</script>
      </body></html>`);
    }
    if (url.includes('ejemplo')) {
      return Promise.resolve(`<html><body><div class="novedad">
        <a href="https://ejemplo.test/serie/uno/capitulo-7"><img src="https://ejemplo.test/uno.jpg" alt="Serie de ejemplo"><h3>Serie de ejemplo</h3><span>Capítulo 7</span><time>hace 1 hora</time></a></div>
        <div class="novedad"><a href="https://ejemplo.test/serie/dos/capitulo-3"><h3>Otra de ejemplo</h3><span>Capítulo 3</span></a></div>
      </body></html>`);
    }
    const tarjetaAv1 = (slug, ep, titulo, hace, idImg = 1) => `<article class="group/item relative">
      <figure><img src="https://cdn.animeav1.com/thumbnails/${idImg}.jpg" alt="backdrop" loading="lazy">
      <span>hace ${hace}</span><span>65</span></figure>
      <div>Episodio <span>${ep}</span></div>
      <header><div>${titulo}</div></header>
      <a class="absolute inset-0" href="/media/${slug}/${ep}"><span class="sr-only">Ver ${titulo} ${ep}</span></a>
      </article>`;
    if (url.includes('/catalogo')) {
      const pagina = Number(new URL(url).searchParams.get('page') || 1);
      const ficha = (slug, titulo, idImg) => `<article class="group/item relative">
        <figure><img src="https://cdn.animeav1.com/covers/${idImg}.jpg" alt="Portada de ${titulo}" loading="lazy"></figure>
        <div>TV Anime</div>
        <header><h3>${titulo}</h3></header>
        <a class="absolute inset-0" href="/media/${slug}"><span class="sr-only">Ver ${titulo}</span></a>
        </article>`;
      const paginas = {
        1: [
          // Ya estaba en la portada (episodio 12): debe deduplicarse.
          ficha('sekai-saikyou-no-majo-hajimemashita', 'Sekai Saikyou no Majo, Hajimemashita', 4482),
          ficha('serie-catalogo-uno', 'Serie Catálogo Uno', 4401),
          ficha('serie-catalogo-dos', 'Serie Catálogo Dos', 4402),
        ],
        2: [
          ficha('serie-catalogo-tres', 'Serie Catálogo Tres', 4403),
          ficha('kusuriya-no-hitorigoto', 'Kusuriya no Hitorigoto', 4404),
        ],
      };
      return Promise.resolve('<html><body><h2>Catalogo de Animes</h2>'
        + (paginas[pagina] || []).join('') + '</body></html>');
    }
    return Promise.resolve('<html><body>'
      + tarjetaAv1('sekai-saikyou-no-majo-hajimemashita', 12,
          'Sekai Saikyou no Majo, Hajimemashita', '2 horas', 4482)
      + tarjetaAv1('tsuihou-sareta-cheat-fuyo-majutsushi-wa-kimama-na-second-life-wo-ouka-suru', 12,
          'Tsuihou Sareta Cheat Fuyo Majutsushi wa, Saikyou no Boukensha ni Naru', '3 horas')
      + tarjetaAv1('kusuriya-no-hitorigoto-3rd-season', 8, 'Kusuriya no Hitorigoto 3rd Season', '5 horas')
      + tarjetaAv1('black-clover-2nd-season', 4, 'Black Clover 2nd Season', 'un día')
      + tarjetaAv1('serie-nueva', 1, 'Serie Nueva', '2 días')
      + '</body></html>');
  }

  aplicarPrefsDescubrir();
  pintarMenuFuentes();
  pintarCabeceraFuente();
  avisarBadgeDescubrir(true);
  cargarFuente();
  cargarMiLista();
})();
