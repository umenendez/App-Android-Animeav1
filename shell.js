// Carcasa AnimeAV1 Biblioteca: 3 paneles (Descubrir | Anime | Biblioteca).
// Anime es el panel de inicio y el único que carga al arrancar (arranque
// ligero): Descubrir/Biblioteca cargan con la primera intención real del
// usuario (pestaña, swipe, hash, atajo, PDF) y quedan vivos después.
//
// Protocolo postMessage (source: 'anime-biblioteca'), validado por e.source:
//  panel -> carcasa: drag-start/drag-move {dx} (delta, nunca x absoluta),
//    drag-end, drag-cancel, ir {panel}, ir-relativo {delta}, toast {msg},
//    panel-listo, anime-listo (Anime, cuando enviarMensajePWA ya existe),
//    biblioteca-lista (Biblioteca, ack real de que puede recibir PDFs),
//    anime-lista/anime-anadida {id, serie?} (solo Descubrir; se encolan
//    hasta anime-listo), anime-respuesta {id, res} (solo Anime),
//    install-pedir (solo Biblioteca), tema {tema},
//    descubrir-nuevos {total} (solo Descubrir; badge en pestaña/indicador),
//    abrir-personalizacion (cualquier panel), personalizacion {prefs}
//    (propuesta validada por theme.js antes de guardar/difundir).
//  carcasa -> panel: anime-lista/anime-anadida/anime-respuesta reenviados,
//    abrir-pdfs {files, permitirDrop} (solo tras biblioteca-lista),
//    install-disponible/install-resultado {outcome}/app-instalada,
//    tema {tema}, continuar,
//    personalizacion {prefs} (al cargar el panel y en cada cambio),
//    panel-visible {visible, panel} (a todos al cambiar de panel o de
//    visibilidad del documento; Biblioteca guarda progreso y suelta el
//    wake lock al ocultarse).
// Personalización: esquema animeBibliotecaPrefsV1 en theme.js. El orden de
// paneles es visual (flex order en el track + pestañas reordenadas en el
// DOM): las <section> NO se mueven porque mover un iframe en el DOM lo
// recarga y se perdería el estado del panel. Internamente todo sigue por
// identidad (0 Descubrir, 1 Anime, 2 Biblioteca); la posición visual sale
// de prefs.orden.
(() => {
  /*__PURE_START__*/
  const NOMBRES = ['descubrir', 'anime', 'biblioteca'];
  const esNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const texto = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const urlSegura = (v) => {
    const s = texto(v, 2000).trim();
    return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
  };
  // Panel inicial: compartir/comparar/atajo mandan sobre todo (son una acción
  // explícita sobre Anime); después continuar (Biblioteca); después el hash.
  function panelInicial(params, hash, inicio = 'anime') {
    if (params.get('title') || params.get('text') || params.get('url')
      || params.get('atajo') || params.get('comparar')) return 1;
    if (params.has('continue')) return 2;
    const i = NOMBRES.indexOf(String(hash || '').replace(/^#/, ''));
    if (i >= 0) return i;
    const j = NOMBRES.indexOf(inicio);
    return j >= 0 ? j : 1;
  }
  // Posición visual de un panel (identidad) según el orden elegido.
  const posicionDe = (orden, identidad) => {
    const p = (orden || []).indexOf(NOMBRES[identidad]);
    return p >= 0 ? p : identidad;
  };
  // Identidad del panel vecino en el orden visual (sin dar la vuelta).
  function vecinoIdentidad(orden, identidad, delta) {
    const pos = Math.max(0, Math.min(2, posicionDe(orden, identidad) + delta));
    const i = NOMBRES.indexOf((orden || [])[pos]);
    return i >= 0 ? i : identidad;
  }
  function paramsAnime(params) {
    const p = new URLSearchParams();
    for (const k of ['title', 'text', 'url', 'atajo', 'comparar']) {
      const v = params.get(k);
      if (v) p.set(k, v.slice(0, 4000));
    }
    return p;
  }
  const ESTADOS = new Set(['-', '✔', '✖', '📉', '@']);
  // v1.9.0: Descubrir puede enviar el estado con nombre; se traduce al
  // símbolo que usa Anime. El capítulo conocido viaja como campo tolerante.
  const ESTADO_POR_NOMBRE = {
    '-': '-', '✔': '✔', '✖': '✖', '📉': '📉', '@': '@',
    viendo: '-', leyendo: '-', visto: '✔', vista: '✔', terminada: '✔', terminado: '✔',
    completada: '✔', completado: '✔',
    'sin ver': '✖', 'no visto': '✖', 'no vista': '✖',
    dropeado: '📉', dropeada: '📉', abandonada: '📉', abandonado: '📉',
    pausada: '📉', pausado: '📉',
    'por ver': '@', pendiente: '@', 'sin empezar': '@', planificado: '@',
    watching: '-', current: '-', repeating: '-', completed: '✔',
    dropped: '📉', planning: '@', unwatched: '✖',
  };
  function sanitizarSerie(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    const title = texto(s.title, 300).trim();
    if (!title) return null;
    const estadoNombre = [s.estado, s.state, s.estadoSerie]
      .map((v) => (typeof v === 'string'
        ? ESTADO_POR_NOMBRE[v.trim().toLowerCase()] : undefined))
      .find((v) => v !== undefined);
    const serie = {
      title,
      url: urlSegura(s.url),
      status: estadoNombre || (ESTADOS.has(s.status) ? s.status : '@'),
      genre: texto(s.genre, 500),
      score: texto(s.score, 10),
      cover: urlSegura(s.cover),
    };
    if (estadoNombre) serie.estado = estadoNombre;
    const ultimoUrl = urlSegura(s.ultimoCapituloUrl || s.lastEpisodeUrl);
    if (ultimoUrl) {
      serie.ultimoCapituloUrl = ultimoUrl;
      serie.lastEpisodeUrl = ultimoUrl;
    }
    const capitulo = [s.ultimoCapitulo, s.capitulo, s.chapter, s.episode,
      s.episodio, s.progreso, s.progress]
      .find((v) => (esNum(v) && v >= 0 && v <= 100000)
        || (typeof v === 'string' && v.trim() && v.length <= 40));
    if (capitulo !== undefined) {
      serie.ultimoCapitulo = capitulo;
      serie.capitulo = capitulo;
      serie.capituloInicial = capitulo;
    }
    if (esNum(s.ultimoCapituloConocido) && s.ultimoCapituloConocido >= 0) {
      serie.ultimoCapituloConocido = s.ultimoCapituloConocido;
    }
    if (typeof s.estadoNombre === 'string' && s.estadoNombre.trim()) {
      serie.estadoNombre = texto(s.estadoNombre, 30);
    }
    if (Number.isInteger(s.anilistId) && s.anilistId > 0) serie.anilistId = s.anilistId;
    if (s.tipo === 'ANIME' || s.tipo === 'MANGA') serie.tipo = s.tipo;
    if (typeof s.format === 'string' && /^[A-Z_]{2,12}$/.test(s.format)) serie.format = s.format;
    return serie;
  }
  function sanitizarRespuesta(res) {
    if (!res || typeof res !== 'object' || Array.isArray(res)) return { ok: false, error: 'respuesta no válida' };
    const out = { ok: res.ok === true };
    if (typeof res.error === 'string') out.error = res.error.slice(0, 300);
    if (esNum(res.row)) out.row = res.row;
    if (typeof res.clave === 'string') out.clave = res.clave.slice(0, 500);
    if (Array.isArray(res.listas)) {
      out.listas = res.listas.slice(0, 50).filter((l) => l && typeof l === 'object')
        .map((l) => ({
          id: texto(l.id, 200), name: texto(l.name, 200) || 'Mi lista',
          tipo: texto(l.tipo, 30), activa: l.activa === true,
          total: esNum(l.total) ? l.total : 0,
          series: sanitizarRespuesta({ ok: true, lista: Array.isArray(l.series) ? l.series : [] }).lista || [],
        })).filter((l) => l.id);
    }
    if (typeof res.listaId === 'string') out.listaId = res.listaId.slice(0, 200);
    if (typeof res.listaNombre === 'string') out.listaNombre = res.listaNombre.slice(0, 200);
    if (Array.isArray(res.lista)) {
      out.lista = res.lista.slice(0, 5000)
        .filter((a) => a && typeof a === 'object' && typeof a.title === 'string')
        .map((a) => ({
          title: a.title.slice(0, 300),
          url: texto(a.url, 2000),
          status: texto(a.status, 10),
          genre: texto(a.genre, 500),
          score: texto(a.score, 10),
          cover: texto(a.cover, 2000),
          isGroup: a.isGroup === true,
          group: texto(a.group, 300),
          anilistId: Number.isInteger(a.anilistId) ? a.anilistId : undefined,
          // Tipo/formato y progreso: Descubrir los usa para reconocer sin
          // adivinar; no deben perderse al pasar por la carcasa.
          tipo: (a.tipo === 'ANIME' || a.tipo === 'MANGA') ? a.tipo : undefined,
          format: (typeof a.format === 'string' && /^[A-Z_]{2,12}$/.test(a.format))
            ? a.format : undefined,
          lastEpisodeUrl: urlSegura(a.lastEpisodeUrl),
          capitulo: esNum(a.capitulo) ? a.capitulo : undefined,
        }));
    }
    return out;
  }
  const idValido = (id) => (Number.isInteger(id) && id >= 0 && id < 1e9)
    || (typeof id === 'string' && id.length > 0 && id.length <= 64);
  /*__PURE_END__*/

  const track = document.getElementById('track');
  const viewport = document.getElementById('viewport');
  const header = document.getElementById('tabs');
  const tabs = NOMBRES.map((n) => document.getElementById('tab-' + n)); // por identidad
  const ink = document.getElementById('tabInk');
  const secciones = NOMBRES.map((n) => document.getElementById('panel-' + n));
  const frames = NOMBRES.map((n) => document.getElementById('frame-' + n));
  const reducido = matchMedia('(prefers-reduced-motion: reduce)');
  let actual = 1; // identidad, no posición visual
  const Prefs = window.AnimeBibliotecaPrefs;
  let prefs = Prefs ? Prefs.leer() : null;
  let toastTimer = 0;
  let inertTimer = 0;
  const indicador = document.getElementById('indicador');
  const indItems = NOMBRES.map((n) => indicador?.querySelector(`[data-panel="${n}"]`));
  const anuncioPanel = document.getElementById('anuncioPanel');
  let indicadorTimer = 0;
  const estadoUI = NOMBRES.map(() => ({ dialogo: false, escribiendo: false }));
  // v1.9.0: lector modal de Biblioteca abierto: sin indicador ni botones
  // flotantes encima y sin swipe de paneles hasta cerrarlo.
  let lectorAbierto = false;
  function pintarIndicador() {
    indItems.forEach((el, j) => el?.classList.toggle('activo', j === actual));
  }
  // v1.9.0: contador de novedades de Descubrir en pestaña e indicador.
  // Lo informa Descubrir por postMessage; si el aviso está desactivado en
  // ⚙, no se pinta aunque llegue.
  const NOMBRES_VISIBLES = ['Descubrir', 'Anime', 'Biblioteca'];
  let nuevosDescubrir = 0;
  function pintarBadgeDescubrir() {
    const total = prefs?.descubrir?.avisosNuevos === false ? 0 : nuevosDescubrir;
    for (const id of ['badgeDescubrir', 'badgeIndicador']) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.hidden = !(total > 0);
      el.textContent = total > 99 ? '99+' : String(total);
    }
    tabs[0]?.setAttribute('aria-label',
      total > 0 ? `Descubrir, ${total} novedades desde tu última visita` : 'Descubrir');
  }
  function ocultarIndicador() {
    clearTimeout(indicadorTimer);
    indicador?.classList.remove('visible');
  }
  // Indicador inferior transitorio: se ve al abrir y al cambiar de menú,
  // y se desvanece solo tras ~1,2 s sin interacción. Nunca bloquea
  // toques (pointer-events:none) ni se fuerza sobre diálogos/teclado.
  function mostrarIndicador({ mantener = false } = {}) {
    if (!indicador || prefs?.pestanas !== 'indicador') return;
    const dialogo = document.getElementById('personalizacion');
    if (dialogo?.open || document.visibilityState === 'hidden') return;
    if (lectorAbierto && actual === 2) return;
    if (estadoUI[actual]?.dialogo || estadoUI[actual]?.escribiendo) return;
    pintarIndicador();
    indicador.classList.add('visible');
    clearTimeout(indicadorTimer);
    if (!mantener) indicadorTimer = setTimeout(ocultarIndicador, 1200);
  }

  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
  }

  // --- Carga perezosa de paneles (solo con intención) ---
  const params = new URLSearchParams(location.search);
  const cargados = new Set();
  const srcDe = (i) => {
    if (i === 1) {
      const q = paramsAnime(params).toString();
      return 'anime.html?v=190' + (q ? '&' + q : '');
    }
    if (i === 2 && params.has('continue') && !params.get('url')) return 'biblioteca.html?v=190&continue=1';
    return frames[i].dataset.src;
  };
  function cargarPanel(i, forzar = false) {
    const f = frames[i];
    if (!f || (cargados.has(i) && !forzar)) return;
    cargados.add(i);
    const aviso = secciones[i].querySelector('.cargando');
    const boton = aviso?.querySelector('.reintentar');
    const textoAviso = aviso?.querySelector('span');
    if (aviso) {
      aviso.hidden = false;
      if (boton) boton.hidden = true;
      if (textoAviso) textoAviso.textContent = 'Cargando ' + NOMBRES_VISIBLES[i] + '…';
      clearTimeout(aviso._timer);
      aviso._timer = setTimeout(() => {
        if (textoAviso) textoAviso.textContent = NOMBRES_VISIBLES[i] + ' tarda mucho en cargar.';
        if (boton) boton.hidden = false;
      }, 25000);
      f.addEventListener('load', () => {
        clearTimeout(aviso._timer);
        aviso.hidden = true;
        enviarPrefsA(i);
        enviarVisibilidad();
      }, { once: true });
    }
    f.src = srcDe(i);
  }
  secciones.forEach((sec, i) => {
    sec.querySelector('.reintentar')?.addEventListener('click', () => cargarPanel(i, true));
  });
  // Intención sin compromiso: pasar el ratón / enfocar una pestaña precarga
  // ese panel (nunca con saveData ni de forma automática al arrancar).
  const ahorrarDatos = () => navigator.connection?.saveData === true;
  tabs.forEach((b, i) => {
    let t = 0;
    const intencion = () => {
      if (ahorrarDatos() || cargados.has(i)) return;
      clearTimeout(t);
      t = setTimeout(() => cargarPanel(i), 150);
    };
    b.addEventListener('pointerenter', intencion);
    b.addEventListener('focus', intencion);
    b.addEventListener('pointerleave', () => clearTimeout(t));
  });

  // Precarga en ocioso de los paneles vecinos: cargar un iframe en mitad
  // del swipe era la causa principal de los trompicones (parseo + primer
  // pintado Aurora compitiendo con la animación). Nunca con saveData.
  let precargaProgramada = false;
  function programarPrecargaVecinos() {
    if (precargaProgramada || ahorrarDatos()) return;
    precargaProgramada = true;
    const hacer = () => {
      if (drag || animandoPanel) { setTimeout(hacer, 800); return; }
      [vecinoIdentidad(prefs?.orden, actual, -1), vecinoIdentidad(prefs?.orden, actual, 1)]
        .forEach((i) => { if (i !== actual) cargarPanel(i); });
    };
    // v1.8: precargar vecinos disparaba red/sync/parseo compitiendo con
    // el panel inicial (app lenta al abrir). Se espera a ocioso largo;
    // deslizar o tocar pestaña carga al momento igualmente.
    setTimeout(() => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(hacer, { timeout: 10000 });
      else hacer();
    }, 8000);
  }

  // --- Navegación entre paneles ---
  function pintarInk() {
    const b = tabs[actual];
    ink.style.left = b.offsetLeft + 14 + 'px';
    ink.style.width = Math.max(24, b.offsetWidth - 28) + 'px';
  }
  function aplicarInert(inmediato) {
    clearTimeout(inertTimer);
    const aplicar = () => secciones.forEach((sec, j) => {
      const inactivo = j !== actual;
      sec.inert = inactivo;
      if (inactivo) sec.setAttribute('aria-hidden', 'true');
      else sec.removeAttribute('aria-hidden');
    });
    // El panel que entra se activa ya; los que salen quedan inert tras la
    // transición (visibles mientras deslizan, pero fuera de foco/lector).
    secciones[actual].inert = false;
    secciones[actual].removeAttribute('aria-hidden');
    if (inmediato || reducido.matches) aplicar();
    else inertTimer = setTimeout(aplicar, 340);
  }
  let animandoPanel = false;
  let rafPanel = 0;
  let posTrackPx = null; // posición actual del track en px (negativa)
  function pintarTrack(px) {
    posTrackPx = px;
    track.style.transform = `translate3d(${px}px,0,0)`;
  }
  function avisarTransicion(activa) {
    document.body.classList.toggle('deslizando', activa);
    frames.forEach((f, j) => {
      if (cargados.has(j)) enviarA(j, { source: 'anime-biblioteca', type: 'transicion', activa });
    });
  }
  // Snap con física: parte de la posición y velocidad del dedo, easing
  // suave y duración según distancia. Un solo transform por frame.
  function animarTrackA(destinoPx, velocidad = 0) {
    cancelAnimationFrame(rafPanel);
    const desde = posTrackPx ?? destinoPx;
    const distancia = destinoPx - desde;
    if (!distancia || reducido.matches || prefs?.animacion === 'ninguna'
      || prefs?.animacion === 'fundido') {
      animandoPanel = false;
      pintarTrack(destinoPx);
      avisarTransicion(false);
      return;
    }
    animandoPanel = true;
    avisarTransicion(true);
    const dur = clamp(240 + Math.abs(distancia) * 0.35 - Math.abs(velocidad) * 60, 200, 420);
    const t0 = performance.now();
    const paso = (t) => {
      const k = clamp((t - t0) / dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3); // easeOutCubic
      pintarTrack(desde + distancia * e);
      if (k < 1) rafPanel = requestAnimationFrame(paso);
      else { animandoPanel = false; avisarTransicion(false); programarPrecargaVecinos(); }
    };
    rafPanel = requestAnimationFrame(paso);
  }
  function ir(i, { foco = false, inmediato = false, mostrar = false, velocidad = 0 } = {}) {
    const anterior = actual;
    actual = clamp(Math.trunc(esNum(i) ? i : actual), 0, 2);
    cargarPanel(actual);
    const pos = posicionDe(prefs?.orden, actual);
    const destinoPx = -pos * (viewport.clientWidth || innerWidth);
    if (inmediato) {
      cancelAnimationFrame(rafPanel);
      animandoPanel = false;
      pintarTrack(destinoPx);
      avisarTransicion(false);
    } else animarTrackA(destinoPx, velocidad);
    if (!inmediato && anterior !== actual && prefs?.animacion === 'fundido'
      && !reducido.matches && viewport.animate) {
      viewport.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 260, easing: 'ease' });
    }
    tabs.forEach((b, j) => {
      b.setAttribute('aria-selected', String(j === actual));
      b.tabIndex = j === actual ? 0 : -1; // roving tabindex
    });
    pintarInk();
    pintarIndicador();
    if (anterior !== actual && anuncioPanel) {
      anuncioPanel.textContent = 'Menú ' + NOMBRES_VISIBLES[actual];
    }
    if (mostrar || anterior !== actual) mostrarIndicador();
    aplicarInert(inmediato);
    enviarVisibilidad();
    try { history.replaceState(null, '', '#' + NOMBRES[actual]); } catch (e) {}
    if (foco) tabs[actual].focus();
  }
  tabs.forEach((b, i) => b.addEventListener('click', () => { if (!suprimirClick) ir(i); }));
  header.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const pos = posicionDe(prefs?.orden, i);
    let destino = null;
    if (e.key === 'ArrowRight') destino = vecinoIdentidad(prefs?.orden, i, pos === 2 ? -2 : 1);
    else if (e.key === 'ArrowLeft') destino = vecinoIdentidad(prefs?.orden, i, pos === 0 ? 2 : -1);
    else if (e.key === 'Home') destino = NOMBRES.indexOf(prefs?.orden?.[0] || 'descubrir');
    else if (e.key === 'End') destino = NOMBRES.indexOf(prefs?.orden?.[2] || 'biblioteca');
    if (destino !== null && destino >= 0) { e.preventDefault(); ir(destino, { foco: true }); }
  });
  addEventListener('resize', () => { pintarInk(); if (!drag) ir(actual, { inmediato: true }); });
  addEventListener('hashchange', () => {
    const i = NOMBRES.indexOf(location.hash.replace(/^#/, ''));
    if (i >= 0 && i !== actual) ir(i);
  });
  addEventListener('keydown', (e) => {
    if (!prefs?.gestos.teclado || capturandoAtajo) return;
    const t = e.target;
    if (t && (t.closest?.('input,select,textarea,[contenteditable="true"]'))) return;
    const combo = Prefs?.atajoDeEvento(e);
    if (!combo) return;
    if (combo === prefs.atajos.anterior) { e.preventDefault(); ir(vecinoIdentidad(prefs.orden, actual, -1)); }
    else if (combo === prefs.atajos.siguiente) { e.preventDefault(); ir(vecinoIdentidad(prefs.orden, actual, 1)); }
    else if (combo === prefs.atajos.personalizacion) { e.preventDefault(); abrirPersonalizacion(); }
  });

  // --- Swipe: delta desde el inicio, sin realimentación de coordenadas ---
  let drag = null;
  let suprimirClick = false;
  function dragStart(origen) {
    if (drag) return;
    cancelAnimationFrame(rafPanel);
    animandoPanel = false;
    const w = viewport.clientWidth || innerWidth;
    drag = {
      origen, dx: 0, dxPendiente: 0, raf: 0, w,
      pos: posicionDe(prefs?.orden, actual),
      t: performance.now(), ultimoX: 0, ultimoT: performance.now(), vel: 0,
    };
    track.classList.add('dragging');
    avisarTransicion(true); // blur de cristal apagado durante el gesto
    mostrarIndicador({ mantener: true }); // visible mientras dura el gesto
  }
  function dragMove(dx) {
    if (!drag || !esNum(dx)) return;
    dx = clamp(dx, -drag.w, drag.w);
    const ahora = performance.now();
    const dt = ahora - drag.ultimoT;
    if (dt > 4) { // velocidad suavizada, sin picos por eventos agrupados
      const v = (dx - drag.ultimoX) / dt;
      drag.vel = drag.vel * 0.6 + v * 0.4;
      drag.ultimoX = dx; drag.ultimoT = ahora;
    }
    drag.dx = dx;
    drag.dxPendiente = dx;
    if (drag.raf) return; // un transform por frame, no por pointermove
    drag.raf = requestAnimationFrame(() => {
      if (!drag) return;
      drag.raf = 0;
      let d = drag.dxPendiente;
      if ((drag.pos === 0 && d > 0) || (drag.pos === 2 && d < 0)) d *= 0.35; // resistencia
      pintarTrack(-drag.pos * drag.w + d);
    });
  }
  function dragEnd(cancelado = false) {
    if (!drag) return;
    const { dx, vel, origen } = drag;
    if (drag.raf) cancelAnimationFrame(drag.raf);
    // Última posición del dedo antes de soltar, sin esperar al frame.
    let dFinal = dx;
    if ((drag.pos === 0 && dFinal > 0) || (drag.pos === 2 && dFinal < 0)) dFinal *= 0.35;
    pintarTrack(-drag.pos * drag.w + dFinal);
    drag = null;
    track.classList.remove('dragging');
    if (origen === 'cabecera' && Math.abs(dx) > 10) {
      suprimirClick = true;
      setTimeout(() => { suprimirClick = false; }, 350);
    }
    let destino = actual;
    if (!cancelado) {
      const sens = prefs?.sensibilidad || 1;
      if (dx < -60 / sens || (dx < -24 / sens && vel < -0.45 / sens)) destino = vecinoIdentidad(prefs?.orden, actual, 1);
      else if (dx > 60 / sens || (dx > 24 / sens && vel > 0.45 / sens)) destino = vecinoIdentidad(prefs?.orden, actual, -1);
    }
    ir(destino, { mostrar: true, velocidad: vel });
  }
  let punteroCabecera = null;
  header.addEventListener('pointerdown', (e) => {
    if (punteroCabecera !== null) return;
    if (!prefs?.gestos.cabecera) return;
    if (e.target.closest?.('.nav-btn')) return; // botones: clic, no gesto
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    punteroCabecera = { id: e.pointerId, x0: e.clientX, y0: e.clientY, activo: false };
    // Sin captura todavía: capturarla aquí retargeta el click a la cabecera
    // y las pestañas dejan de responder. Se captura al activar el gesto.
  });
  header.addEventListener('pointermove', (e) => {
    const p = punteroCabecera;
    if (!p || e.pointerId !== p.id) return;
    const dx = e.clientX - p.x0;
    if (!p.activo) {
      if (Math.abs(e.clientY - p.y0) > Math.abs(dx) && Math.abs(e.clientY - p.y0) > 12) {
        punteroCabecera = null; return;
      }
      if (Math.abs(dx) < 8) return;
      p.activo = true;
      try { header.setPointerCapture(e.pointerId); } catch (err) {}
      dragStart('cabecera');
    }
    dragMove(dx);
  });
  const finCabecera = (cancelado) => (e) => {
    const p = punteroCabecera;
    if (!p || e.pointerId !== p.id) return;
    punteroCabecera = null;
    if (p.activo) dragEnd(cancelado);
  };
  header.addEventListener('pointerup', finCabecera(false));
  header.addEventListener('pointercancel', finCabecera(true));

  // --- Colas entre paneles ---
  let animeListo = false;
  const colaAnime = []; // mensajes de Descubrir hasta que Anime responda
  let bibliotecaLista = false;
  const colaPdfs = []; // lotes de File hasta el ack biblioteca-lista
  const enviarA = (i, m) => frames[i].contentWindow?.postMessage(m, location.origin);
  // --- Personalización: aplicar en la carcasa y difundir a los paneles ---
  var capturandoAtajo = null;
  // Avisa a cada panel cargado si es el visible (y el documento también):
  // al cambiar de panel, al cargar un panel y al ocultar/mostrar la app.
  function enviarVisibilidad() {
    const documentoVisible = document.visibilityState !== 'hidden';
    frames.forEach((f, i) => {
      if (!cargados.has(i)) return;
      enviarA(i, {
        source: 'anime-biblioteca', type: 'panel-visible',
        visible: i === actual && documentoVisible, panel: NOMBRES[i],
      });
    });
  }
  document.addEventListener('visibilitychange', enviarVisibilidad);
  function enviarPrefsA(i) {
    if (!prefs || !cargados.has(i)) return;
    enviarA(i, { source: 'anime-biblioteca', type: 'personalizacion', prefs });
    enviarA(i, {
      source: 'anime-biblioteca', type: 'tema',
      tema: { auto: 'auto', claro: 'light', oscuro: 'dark' }[prefs.tema],
    });
  }
  function aplicarPrefsCarcasa({ navegar = true } = {}) {
    if (!prefs) return;
    document.body.classList.toggle('pestanas-abajo', prefs.pestanas === 'abajo');
    document.body.classList.toggle('pestanas-ocultas', prefs.pestanas === 'ocultas');
    document.body.classList.toggle('pestanas-indicador', prefs.pestanas === 'indicador');
    if (prefs.pestanas !== 'indicador') ocultarIndicador();
    // Descubrir lee esta clave simple para decidir si marca lo nuevo;
    // la preferencia de ⚙ es la fuente de verdad y se refleja aquí.
    try {
      localStorage.setItem('descubrirAvisarNuevos',
        prefs.descubrir?.avisosNuevos === false ? '0' : '1');
    } catch (e) {}
    pintarBadgeDescubrir();
    document.body.classList.toggle('anim-fundido', prefs.animacion === 'fundido');
    document.body.classList.toggle('anim-ninguna', prefs.animacion === 'ninguna');
    // Orden visual sin mover iframes: flex order en el track y pestañas
    // reordenadas en el DOM (los botones sí se pueden mover sin recargar).
    secciones.forEach((sec, i) => { sec.style.order = String(posicionDe(prefs.orden, i)); });
    const ancla = document.getElementById('btnSiguiente');
    prefs.orden.forEach((n) => header.insertBefore(tabs[NOMBRES.indexOf(n)], ancla));
    if (indicador) prefs.orden.forEach((n) => indicador.append(indItems[NOMBRES.indexOf(n)]));
    pintarIndicador();
    const botones = prefs.gestos.botones;
    document.getElementById('btnAnterior').hidden = !botones;
    document.getElementById('btnSiguiente').hidden = !botones;
    document.getElementById('btnAnteriorFlotante').hidden = !botones;
    document.getElementById('btnSiguienteFlotante').hidden = !botones;
    document.getElementById('flotantes').hidden = lectorAbierto
      || !['ocultas', 'indicador'].includes(prefs.pestanas);
    if (navegar) ir(actual, { inmediato: true }); // recolocar sin cambiar de panel
    sincronizarDialogo();
    frames.forEach((f, i) => enviarPrefsA(i));
  }
  const guardarPrefs = (nuevas) => { if (Prefs && Prefs.guardar(nuevas)._persistido === false) toast('No se pudo guardar la personalización: almacenamiento lleno.'); };
  const guardarPanel = (panel, parche) => guardarPrefs({
    ...prefs,
    paneles: { ...prefs.paneles, [panel]: { ...prefs.paneles[panel], ...parche } },
  });
  if (Prefs) {
    Prefs.suscribir((nuevas) => { prefs = nuevas; aplicarPrefsCarcasa(); });
  }
  const irVecino = (delta) => ir(vecinoIdentidad(prefs?.orden, actual, delta));
  document.getElementById('btnAnterior').addEventListener('click', () => irVecino(-1));
  document.getElementById('btnSiguiente').addEventListener('click', () => irVecino(1));
  document.getElementById('btnAnteriorFlotante').addEventListener('click', () => irVecino(-1));
  document.getElementById('btnSiguienteFlotante').addEventListener('click', () => irVecino(1));

  // --- Diálogo de personalización ---
  const dialogo = document.getElementById('personalizacion');
  const $p = (id) => document.getElementById(id);
  const NOMBRES_PANEL = { descubrir: 'Descubrir', anime: 'Anime', biblioteca: 'Biblioteca' };
  const NOMBRES_ACCION = {
    actualizar: 'Actualizar datos ⟳', personalizar: 'Personalizar ⚙',
    anime: 'Ir a mi lista (Anime)', biblioteca: 'Ir a Biblioteca',
  };
  const NOMBRES_ACENTO = { rojo: 'Rojo', azul: 'Azul', verde: 'Verde', morado: 'Morado', naranja: 'Naranja' };
  const NOMBRES_ACCION_PANEL = {
    anime: {
      agregar: 'Agregar', listas: 'Mis listas', edicion: 'Edición',
      posicionar: 'Posicionar', agrupar: 'Agrupar',
      estadisticas: 'Estadísticas', opciones: 'Opciones',
      personalizar: 'Personalizar ⚙',
    },
    biblioteca: {
      buscar: 'Buscar', sincronizar: 'Sincronizar',
      'anadir-archivos': 'Añadir archivos', 'anadir-carpeta': 'Añadir carpeta',
      favoritos: 'Favoritos', vista: 'Cambiar vista',
      personalizar: 'Personalizar ⚙', ajustes: 'Ajustes',
    },
  };
  const NOMBRES_MENU_PANEL = {
    anime: {
      serie: ['Serie', {
        siguiente: 'Siguiente capítulo', ultimo: 'Último capítulo',
        generos: 'Géneros', estado: 'Cambiar estado', mover: 'Mover a otra lista',
        agrupar: 'Agrupar', 'copiar-enlace': 'Copiar enlace', eliminar: 'Eliminar',
      }],
      coleccion: ['Colección', {
        'editar-contenido': 'Añadir/quitar series',
        'copiar-nombre': 'Copiar nombre', desagrupar: 'Desagrupar',
      }],
    },
    biblioteca: {
      obras: ['Obra', {
        favorito: 'Favorito', portada: 'Cambiar portada',
        'buscar-portada': 'Buscar portada online',
        'portada-original': 'Portada original',
        'quitar-dispositivo': 'Quitar del dispositivo',
        eliminar: 'Eliminar y borrar progreso',
      }],
      volumenes: ['Volumen', {
        portada: 'Usar como portada', descargar: 'Descargar / sin conexión',
        'quitar-dispositivo': 'Quitar del dispositivo',
        eliminar: 'Eliminar y borrar progreso',
      }],
    },
  };
  // Atajos extra principales expuestos; el resto del esquema conserva
  // su valor (sin atajo por defecto) y se puede fijar importando JSON.
  const ATAJOS_PANEL = {
    anime: [['buscar', 'Buscar'], ['agregar', 'Agregar'],
      ['opciones', 'Opciones'], ['vista', 'Cambiar vista']],
    biblioteca: [['buscar', 'Buscar'], ['sincronizar', 'Sincronizar'],
      ['ajustes', 'Ajustes'], ['vista', 'Cambiar vista']],
  };
  // Casillas de menú y filas de atajo por panel (las acciones críticas
  // Abrir/Editar/Ficha/Leído no se exponen: siempre están en el menú).
  ['anime', 'biblioteca'].forEach((panel) => {
    const contMenus = $p(panel === 'anime' ? 'persAnimeMenus' : 'persBibMenus');
    Object.entries(NOMBRES_MENU_PANEL[panel]).forEach(([lado, [etiqueta, ids]]) => {
      Object.entries(ids).forEach(([id, nombre]) => {
        const etiquetaEl = document.createElement('label');
        etiquetaEl.className = 'pers-check';
        const casilla = document.createElement('input');
        casilla.type = 'checkbox';
        casilla.dataset.menuPanel = panel;
        casilla.dataset.menuLado = lado;
        casilla.dataset.menuId = id;
        casilla.addEventListener('change', () => {
          const menus = prefs.paneles[panel].menus;
          guardarPanel(panel, {
            menus: { ...menus, [lado]: { ...menus[lado], [id]: casilla.checked } },
          });
        });
        etiquetaEl.append(casilla,
          document.createTextNode(etiqueta + ': ' + nombre));
        contMenus.append(etiquetaEl);
      });
    });
    const contAtajos = $p(panel === 'anime' ? 'persAnimeAtajos' : 'persBibAtajos');
    ATAJOS_PANEL[panel].forEach(([clave, nombre]) => {
      const fila = document.createElement('div');
      fila.className = 'pers-fila';
      const textoNombre = document.createElement('span');
      textoNombre.textContent = nombre;
      const controles = document.createElement('span');
      const kbd = document.createElement('kbd');
      kbd.dataset.atajoTexto = panel + ':' + clave;
      const cambiar = document.createElement('button');
      cambiar.type = 'button';
      cambiar.className = 'pers-btn';
      cambiar.dataset.capturar = panel + ':' + clave;
      cambiar.textContent = 'Cambiar';
      const quitar = document.createElement('button');
      quitar.type = 'button';
      quitar.className = 'pers-btn';
      quitar.dataset.quitarAtajo = panel + ':' + clave;
      quitar.textContent = 'Quitar';
      controles.append(kbd, cambiar, quitar);
      fila.append(textoNombre, controles);
      contAtajos.append(fila);
    });
  });
  function abrirPersonalizacion() {
    if (!dialogo || dialogo.open) return;
    ocultarIndicador();
    sincronizarDialogo();
    dialogo.showModal();
    $p('persCerrar').focus();
  }
  document.getElementById('btnPersonalizar').addEventListener('click', abrirPersonalizacion);
  document.getElementById('btnPersonalizarFlotante').addEventListener('click', abrirPersonalizacion);
  $p('persCerrar').addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('close', () => mostrarIndicador());
  // Anclas internas sin tocar el hash del panel activo.
  dialogo.querySelectorAll('.pers-nav a').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      dialogo.querySelector(a.getAttribute('href'))?.scrollIntoView({ block: 'start' });
    });
  });
  dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });

  // Lista ordenable con subir/bajar y, si procede, casilla de visibilidad.
  function pintarLista(ul, items, nombres, alCambiar) {
    ul.textContent = '';
    items.forEach((item, idx) => {
      const li = document.createElement('li');
      const nombre = document.createElement('span');
      nombre.className = 'pers-nombre';
      nombre.textContent = nombres[item.id] || item.id;
      li.append(nombre);
      if (typeof item.activa === 'boolean') {
        const etiqueta = document.createElement('label');
        const casilla = document.createElement('input');
        casilla.type = 'checkbox';
        casilla.checked = item.activa;
        casilla.setAttribute('aria-label', 'Mostrar ' + (nombres[item.id] || item.id));
        casilla.addEventListener('change', () => {
          const copia = items.map((x) => ({ ...x }));
          copia[idx].activa = casilla.checked;
          alCambiar(copia);
        });
        etiqueta.append(casilla, document.createTextNode('Mostrar'));
        li.append(etiqueta);
      }
      [['↑', -1, 'Subir'], ['↓', 1, 'Bajar']].forEach(([simbolo, delta, verbo]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pers-mover';
        b.textContent = simbolo;
        b.disabled = idx + delta < 0 || idx + delta >= items.length;
        b.setAttribute('aria-label', verbo + ' ' + (nombres[item.id] || item.id));
        b.dataset.lista = ul.id;
        b.dataset.item = item.id;
        b.dataset.delta = String(delta);
        b.addEventListener('click', () => {
          const copia = items.map((x) => (typeof x === 'string' ? x : { ...x }));
          [copia[idx], copia[idx + delta]] = [copia[idx + delta], copia[idx]];
          alCambiar(copia);
          // La lista se repinta al guardar: devolver el foco al mismo botón.
          requestAnimationFrame(() => {
            dialogo.querySelector(
              `button[data-lista="${ul.id}"][data-item="${item.id}"][data-delta="${delta}"]`)?.focus();
          });
        });
        li.append(b);
      });
      ul.append(li);
    });
  }
  function sincronizarDialogo() {
    if (!prefs || !dialogo) return;
    $p('persInicio').value = prefs.inicio;
    $p('persPestanas').value = prefs.pestanas;
    $p('persGestoBorde').checked = prefs.gestos.borde;
    $p('persGestoCabecera').checked = prefs.gestos.cabecera;
    $p('persGestoCompleto').checked = prefs.gestos.completo;
    $p('persGestoBotones').checked = prefs.gestos.botones;
    $p('persGestoTeclado').checked = prefs.gestos.teclado;
    $p('persGestoRecargar').checked = prefs.gestos.recargar !== false;
    $p('persSensibilidad').value = prefs.sensibilidad;
    $p('persSensibilidadValor').textContent = '×' + prefs.sensibilidad.toFixed(1);
    $p('persAnimacion').value = prefs.animacion;
    $p('persTema').value = prefs.tema;
    $p('persDensidad').value = prefs.densidad;
    [['Descubrir', 'descubrir'], ['Anime', 'anime'], ['Biblioteca', 'biblioteca']].forEach(([sufijo, k]) => {
      $p('persPortada' + sufijo).value = prefs.portadas[k];
      $p('persPortada' + sufijo + 'Valor').textContent = Math.round(prefs.portadas[k] * 100) + ' %';
    });
    $p('persRadio').value = prefs.tarjetas.radio;
    $p('persRadioValor').textContent = prefs.tarjetas.radio + ' px';
    $p('persSombra').checked = prefs.tarjetas.sombra;
    $p('persBorde').checked = prefs.tarjetas.borde;
    $p('persMenuContextual').checked = prefs.menus.contextual;
    $p('persMenuAnadir').checked = prefs.menus.anadir;
    $p('persMenuFuente').checked = prefs.menus.fuente;
    $p('persMenuCopiar').checked = prefs.menus.copiar;
    $p('persAtajoAnterior').textContent = prefs.atajos.anterior || 'Sin atajo';
    $p('persAtajoSiguiente').textContent = prefs.atajos.siguiente || 'Sin atajo';
    $p('persAtajoPersonalizacion').textContent = prefs.atajos.personalizacion || 'Sin atajo';
    dialogo.querySelectorAll('.pers-acento').forEach((b) => {
      b.setAttribute('aria-checked', String(b.dataset.acento === prefs.acento));
      b.tabIndex = b.dataset.acento === prefs.acento ? 0 : -1;
    });
    pintarLista($p('persOrdenPaneles'), prefs.orden.map((id) => ({ id })), NOMBRES_PANEL,
      (copia) => guardarPrefs({ ...prefs, orden: copia.map((x) => x.id) }));
    $p('persFuenteInicial').value = ['animeav1', 'manhwaweb'].includes(prefs.descubrir.fuente) ? prefs.descubrir.fuente : 'animeav1';
    $p('persDescubrirAvisosNuevos').checked = prefs.descubrir.avisosNuevos !== false;
    pintarLista($p('persAcciones'), prefs.accionesRapidas, NOMBRES_ACCION,
      (copia) => guardarPrefs({ ...prefs, accionesRapidas: copia }));
    const pa = prefs.paneles.anime;
    const pb = prefs.paneles.biblioteca;
    $p('persAnimeLayout').value = pa.layout || '';
    $p('persAnimeColumnas').value = pa.columnas === null ? '' : String(pa.columnas);
    $p('persAnimeMenuContextual').checked = pa.menus.contextual;
    pintarLista($p('persAnimeAcciones'), pa.accionesRapidas,
      NOMBRES_ACCION_PANEL.anime,
      (copia) => guardarPanel('anime', { accionesRapidas: copia }));
    $p('persBibLayoutObras').value = pb.layoutObras;
    $p('persBibLayoutVolumenes').value = pb.layoutVolumenes;
    $p('persBibColumnas').value = String(pb.columnas);
    $p('persBibColumnasVolumenes').value = String(pb.columnasVolumenes);
    $p('persBibMenuContextual').checked = pb.menus.contextual;
    pintarLista($p('persBibAcciones'), pb.accionesRapidas,
      NOMBRES_ACCION_PANEL.biblioteca,
      (copia) => guardarPanel('biblioteca', { accionesRapidas: copia }));
    dialogo.querySelectorAll('[data-menu-panel]').forEach((casilla) => {
      casilla.checked = prefs.paneles[casilla.dataset.menuPanel]
        .menus[casilla.dataset.menuLado][casilla.dataset.menuId] !== false;
    });
    dialogo.querySelectorAll('[data-atajo-texto]').forEach((kbd) => {
      const [panel, clave] = kbd.dataset.atajoTexto.split(':');
      kbd.textContent = prefs.paneles[panel].atajos[clave] || 'Sin atajo';
    });
  }
  // Acentos como radios con muestra de color (paleta AA de theme.js).
  Object.entries(Prefs?.ACENTOS || {}).forEach(([id, paleta]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pers-acento';
    b.dataset.acento = id;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    const muestra = document.createElement('span');
    muestra.className = 'muestra';
    muestra.style.background = paleta.relleno;
    b.append(muestra, document.createTextNode(NOMBRES_ACENTO[id] || id));
    b.addEventListener('click', () => guardarPrefs({ ...prefs, acento: id }));
    b.addEventListener('keydown', (e) => {
      const botones = [...$p('persAcentos').querySelectorAll('.pers-acento')];
      const i = botones.indexOf(b);
      let j = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % botones.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + botones.length) % botones.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = botones.length - 1;
      if (j === null) return;
      e.preventDefault();
      botones[j].focus();
      guardarPrefs({ ...prefs, acento: botones[j].dataset.acento });
    });
    $p('persAcentos').append(b);
  });
  const alCambiar = (id, fn) => $p(id).addEventListener('change', (e) => fn(e.target));
  alCambiar('persInicio', (el) => guardarPrefs({ ...prefs, inicio: el.value }));
  alCambiar('persPestanas', (el) => guardarPrefs({ ...prefs, pestanas: el.value, pestanasElegidas: true }));
  alCambiar('persAnimacion', (el) => guardarPrefs({ ...prefs, animacion: el.value }));
  alCambiar('persTema', (el) => guardarPrefs({ ...prefs, tema: el.value }));
  alCambiar('persDensidad', (el) => guardarPrefs({ ...prefs, densidad: el.value }));
  [['persGestoBorde', 'borde'], ['persGestoCabecera', 'cabecera'], ['persGestoCompleto', 'completo'],
    ['persGestoBotones', 'botones'], ['persGestoTeclado', 'teclado'],
    ['persGestoRecargar', 'recargar']].forEach(([id, k]) => {
    alCambiar(id, (el) => guardarPrefs({ ...prefs, gestos: { ...prefs.gestos, [k]: el.checked } }));
  });
  // Sliders en vivo con un pequeño debounce (no saturar storage/difusión).
  const timersRango = new Map(); // un timer por slider: mover dos
  // seguidos no cancela el guardado del primero
  const alMoverRango = (id, fn) => $p(id).addEventListener('input', (e) => {
    clearTimeout(timersRango.get(id));
    const valor = Number(e.target.value);
    timersRango.set(id, setTimeout(() => fn(valor), 120));
  });
  alMoverRango('persSensibilidad', (v) => guardarPrefs({ ...prefs, sensibilidad: v }));
  [['persPortadaDescubrir', 'descubrir'], ['persPortadaAnime', 'anime'],
    ['persPortadaBiblioteca', 'biblioteca']].forEach(([id, k]) => {
    alMoverRango(id, (v) => guardarPrefs({ ...prefs, portadas: { ...prefs.portadas, [k]: v } }));
  });
  alMoverRango('persRadio', (v) => guardarPrefs({ ...prefs, tarjetas: { ...prefs.tarjetas, radio: v } }));
  alCambiar('persFuenteInicial', (el) => guardarPrefs({ ...prefs, descubrir: { ...prefs.descubrir, fuente: el.value } }));
  alCambiar('persDescubrirAvisosNuevos', (el) => guardarPrefs({
    ...prefs, descubrir: { ...prefs.descubrir, avisosNuevos: el.checked },
  }));
  alCambiar('persSombra', (el) => guardarPrefs({ ...prefs, tarjetas: { ...prefs.tarjetas, sombra: el.checked } }));
  alCambiar('persBorde', (el) => guardarPrefs({ ...prefs, tarjetas: { ...prefs.tarjetas, borde: el.checked } }));
  [['persMenuContextual', 'contextual'], ['persMenuAnadir', 'anadir'],
    ['persMenuFuente', 'fuente'], ['persMenuCopiar', 'copiar']].forEach(([id, k]) => {
    alCambiar(id, (el) => guardarPrefs({ ...prefs, menus: { ...prefs.menus, [k]: el.checked } }));
  });
  const columnasDeSelect = (v) => (v === '' ? null : v === 'auto' ? 'auto' : Number(v));
  alCambiar('persAnimeLayout', (el) => guardarPanel('anime', { layout: el.value || null }));
  alCambiar('persAnimeColumnas', (el) => guardarPanel('anime', { columnas: columnasDeSelect(el.value) }));
  alCambiar('persBibLayoutObras', (el) => guardarPanel('biblioteca', { layoutObras: el.value }));
  alCambiar('persBibLayoutVolumenes', (el) => guardarPanel('biblioteca', { layoutVolumenes: el.value }));
  alCambiar('persBibColumnas', (el) => guardarPanel('biblioteca', { columnas: columnasDeSelect(el.value) }));
  alCambiar('persBibColumnasVolumenes', (el) => guardarPanel('biblioteca', { columnasVolumenes: columnasDeSelect(el.value) }));
  [['persAnimeMenuContextual', 'anime'], ['persBibMenuContextual', 'biblioteca']]
    .forEach(([id, panel]) => {
      alCambiar(id, (el) => guardarPanel(panel, {
        menus: { ...prefs.paneles[panel].menus, contextual: el.checked },
      }));
    });
  // Atajos: captura con detección de conflictos y combinaciones reservadas.
  const errorAtajo = (msg) => {
    const el = $p('persAtajoError');
    el.textContent = msg || '';
    el.hidden = !msg;
  };
  dialogo.querySelectorAll('[data-capturar]').forEach((b) => {
    b.addEventListener('click', () => {
      capturandoAtajo = b.dataset.capturar;
      dialogo.querySelectorAll('[data-capturar]').forEach((x) => {
        x.classList.toggle('capturando', x === b);
        x.textContent = x === b ? 'Pulsa la combinación…' : 'Cambiar';
      });
      errorAtajo('');
      b.focus();
    });
  });
  // Destino de atajo: 'anterior' (global) o 'anime:buscar' (del panel).
  const guardarAtajo = (destino, combo) => {
    const [panel, clave] = destino.split(':');
    if (!clave) {
      guardarPrefs({ ...prefs, atajos: { ...prefs.atajos, [panel]: combo } });
    } else {
      guardarPanel(panel, {
        atajos: { ...prefs.paneles[panel].atajos, [clave]: combo },
      });
    }
  };
  dialogo.querySelectorAll('[data-quitar-atajo]').forEach((b) => {
    b.addEventListener('click', () => guardarAtajo(b.dataset.quitarAtajo, ''));
  });
  dialogo.addEventListener('keydown', (e) => {
    if (!capturandoAtajo) return;
    e.preventDefault();
    e.stopPropagation();
    const fin = () => {
      capturandoAtajo = null;
      dialogo.querySelectorAll('[data-capturar]').forEach((x) => {
        x.classList.remove('capturando');
        x.textContent = 'Cambiar';
      });
    };
    if (e.key === 'Escape') { fin(); errorAtajo(''); return; }
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return; // esperar la tecla
    const combo = Prefs?.atajoDeEvento(e);
    if (!combo) { errorAtajo('Usa Control, Alt o Meta junto a otra tecla.'); return; }
    if (Prefs.RESERVADOS.includes(combo)) {
      errorAtajo(combo + ' está reservado por el navegador; elige otra combinación.');
      return;
    }
    // Conflicto con un global o con otro atajo del mismo panel (Anime y
    // Biblioteca pueden compartir combinación entre sí).
    const [panelDestino] = capturandoAtajo.split(':');
    const enUso = [
      ...Object.entries(prefs.atajos).map(([k, v]) => [k, v]),
      ...Object.entries(prefs.paneles.anime.atajos)
        .map(([k, v]) => ['anime:' + k, v]),
      ...Object.entries(prefs.paneles.biblioteca.atajos)
        .map(([k, v]) => ['biblioteca:' + k, v]),
    ].filter(([destino]) => {
      const [panel] = destino.split(':');
      return panelDestino === 'anime' || panelDestino === 'biblioteca'
        ? !destino.includes(':') || panel === panelDestino
        : true;
    });
    const choque = enUso.find(([destino, v]) => destino !== capturandoAtajo && v === combo);
    if (choque) {
      errorAtajo(combo + ' ya se usa para «' + choque[0] + '»; cambia primero ese atajo.');
      return;
    }
    const destino = capturandoAtajo;
    fin();
    errorAtajo('');
    guardarAtajo(destino, combo);
  }, true);
  // Exportar / importar / restablecer: solo preferencias, nunca datos.
  const estadoPers = (msg) => { $p('persEstado').textContent = msg; };
  $p('persExportar').addEventListener('click', () => {
    let aliasDesc = {}, fuentesDesc = null;
    try { aliasDesc = JSON.parse(localStorage.getItem('descubrirAliasV1') || '{}') || {}; } catch (e) {}
    try {
      const f = JSON.parse(localStorage.getItem('descubrirFuentesV1') || 'null');
      // Solo fuentes/orden/ocultas: la clave de IA opcional vive en otra
      // clave local y jamás viaja en la exportación de ajustes.
      if (f && typeof f === 'object') {
        fuentesDesc = {
          manuales: Array.isArray(f.manuales) ? f.manuales : [],
          orden: Array.isArray(f.orden) ? f.orden : [],
          activa: typeof f.activa === 'string' ? f.activa : '',
          ocultas: (Array.isArray(f.ocultas) ? f.ocultas : [])
            .filter((x) => ['animeav1', 'manhwaweb'].includes(x)),
        };
      }
    } catch (e) {}
    const blob = new Blob([JSON.stringify({ ...prefs, descubrirAlias: aliasDesc, descubrirFuentes: fuentesDesc }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'anime-biblioteca-personalizacion.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    estadoPers('Ajustes exportados en JSON.');
  });
  $p('persImportar').addEventListener('click', () => $p('persFichero').click());
  $p('persFichero').addEventListener('change', async (e) => {
    const fichero = e.target.files?.[0];
    e.target.value = '';
    if (!fichero) return;
    if (fichero.size > 65536) { estadoPers('Ese fichero es demasiado grande para ser de ajustes.'); return; }
    try {
      const entrada = JSON.parse(await fichero.text());
      if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) throw new Error('forma');
      const validas = Prefs.validar(entrada);
      if (!confirm('¿Aplicar los ajustes importados? Se validan y lo que no encaje vuelve al valor de AnimeAV1.')) return;
      guardarPrefs(validas);
      if (entrada.descubrirAlias && typeof entrada.descubrirAlias === 'object'
        && !Array.isArray(entrada.descubrirAlias)) {
        const limpios = {};
        for (const [k, v] of Object.entries(entrada.descubrirAlias).slice(0, 2000)) {
          if (/^(ANIME|MANGA):\d+$/.test(k) && v && typeof v === 'object'
            && typeof v.titulo === 'string') {
            limpios[k] = { listaId: String(v.listaId || '').slice(0, 200),
              titulo: v.titulo.slice(0, 300), url: String(v.url || '').slice(0, 2000) };
          }
        }
        try { localStorage.setItem('descubrirAliasV1', JSON.stringify(limpios)); } catch (e) {}
      }
      if (entrada.descubrirFuentes && typeof entrada.descubrirFuentes === 'object'
        && !Array.isArray(entrada.descubrirFuentes)) {
        const manuales = (Array.isArray(entrada.descubrirFuentes.manuales)
          ? entrada.descubrirFuentes.manuales : []).slice(0, 30).filter((f) =>
          f && typeof f === 'object' && typeof f.nombre === 'string'
          && /^https?:\/\//.test(String(f.url || ''))).map((f) => ({
            id: String(f.id || '').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'manual',
            nombre: f.nombre.slice(0, 60), url: String(f.url).slice(0, 2000),
            tipo: ['ANIME', 'MANGA', 'MANHWA', 'NOVELA'].includes(f.tipo) ? f.tipo : 'MANHWA',
            manual: true,
            receta: Object.fromEntries(['item', 'titulo', 'enlace', 'portada', 'capitulo', 'cuando']
              .map((k) => [k, String(f.receta?.[k] || '').slice(0, 200)]).filter(([, v]) => v)),
          }));
        const orden = (Array.isArray(entrada.descubrirFuentes.orden)
          ? entrada.descubrirFuentes.orden : []).filter((x) => typeof x === 'string').slice(0, 40);
        const ocultas = [...new Set((Array.isArray(entrada.descubrirFuentes.ocultas)
          ? entrada.descubrirFuentes.ocultas : [])
          .filter((x) => ['animeav1', 'manhwaweb'].includes(x)))];
        try {
          localStorage.setItem('descubrirFuentesV1',
            JSON.stringify({ manuales, orden, activa: '', ocultas }));
        } catch (e) {}
      }
      if (cargados.has(0)) cargarPanel(0, true); // fuentes/alias importados
      estadoPers('Ajustes importados y aplicados.');
    } catch (err) {
      estadoPers('No se pudo importar: el fichero no es un JSON de ajustes válido.');
    }
  });
  $p('persRestaurarFuentes')?.addEventListener('click', () => {
    let f = {};
    try { f = JSON.parse(localStorage.getItem('descubrirFuentesV1') || '{}') || {}; } catch (e) {}
    f.ocultas = [];
    try { localStorage.setItem('descubrirFuentesV1', JSON.stringify(f)); } catch (e) {}
    if (cargados.has(0)) cargarPanel(0, true);
    estadoPers('AnimeAV1 y Manhwaweb restauradas en Descubrir.');
  });
  $p('persRestablecer').addEventListener('click', () => {
    if (!confirm('¿Restablecer el aspecto y la navegación a los valores de AnimeAV1? Tu lista y tu biblioteca no se tocan.')) return;
    guardarPrefs(Prefs.defaults());
    estadoPers('Aspecto restablecido.');
  });


  function vaciarColaAnime() {
    while (colaAnime.length) {
      const { m, ts } = colaAnime.shift();
      // Si Descubrir ya dio la petición por agotada, no ejecutarla tarde:
      // un alta sorpresa tras el aviso de «sin confirmar» sería peor.
      const limite = m.type === 'anime-anadida' ? 14000 : 11000;
      if (Date.now() - ts > limite) {
        enviarA(0, { source: 'anime-biblioteca', type: 'anime-respuesta', id: m.id, res: { ok: false, error: 'TIMEOUT' } });
      } else enviarA(1, m);
    }
  }
  function vaciarColaPdfs() {
    while (colaPdfs.length) {
      enviarA(2, { source: 'anime-biblioteca', type: 'abrir-pdfs', files: colaPdfs.shift(), permitirDrop: true });
    }
  }

  // --- Instalación: la carcasa captura el prompt y lo ofrece a Biblioteca ---
  let promptInstalar = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptInstalar = e;
    if (cargados.has(2)) enviarA(2, { source: 'anime-biblioteca', type: 'install-disponible' });
  });
  addEventListener('appinstalled', () => {
    promptInstalar = null;
    if (cargados.has(2)) enviarA(2, { source: 'anime-biblioteca', type: 'app-instalada' });
  });
  async function pedirInstalacion() {
    if (!promptInstalar) {
      enviarA(2, { source: 'anime-biblioteca', type: 'install-resultado', outcome: 'no-disponible' });
      return;
    }
    const p = promptInstalar;
    promptInstalar = null;
    try {
      p.prompt();
      const eleccion = await p.userChoice;
      enviarA(2, {
        source: 'anime-biblioteca', type: 'install-resultado',
        outcome: eleccion?.outcome === 'accepted' ? 'accepted' : 'dismissed',
      });
    } catch (e) {
      enviarA(2, { source: 'anime-biblioteca', type: 'install-resultado', outcome: 'dismissed' });
    }
  }

  // --- Mensajes de los paneles: origen + e.source + esquema ---
  addEventListener('message', (e) => {
    if (e.origin !== location.origin) return;
    const i = frames.findIndex((f) => f.contentWindow && e.source === f.contentWindow);
    if (i < 0) return; // no viene de ninguno de los tres paneles
    const m = e.data;
    if (!m || typeof m !== 'object' || m.source !== 'anime-biblioteca') return;
    switch (m.type) {
      case 'drag-start':
        if (i === actual && !(lectorAbierto && i === 2)) dragStart(NOMBRES[i]);
        break;
      case 'lector-abierto':
        if (i === 2) {
          lectorAbierto = true;
          ocultarIndicador();
          document.getElementById('flotantes').hidden = true;
        }
        break;
      case 'lector-cerrado':
        if (i === 2) {
          lectorAbierto = false;
          document.getElementById('flotantes').hidden =
            !['ocultas', 'indicador'].includes(prefs?.pestanas);
        }
        break;
      case 'drag-move':
        if (drag && drag.origen === NOMBRES[i] && esNum(m.dx)) dragMove(m.dx);
        break;
      case 'drag-end':
        if (drag && drag.origen === NOMBRES[i]) dragEnd(false);
        break;
      case 'drag-cancel':
        if (drag && drag.origen === NOMBRES[i]) dragEnd(true);
        break;
      case 'ir': {
        const destino = Number.isInteger(m.panel) ? m.panel : NOMBRES.indexOf(m.panel);
        if (destino >= 0 && destino <= 2) ir(destino);
        break;
      }
      case 'ir-relativo':
        if (m.delta === -1 || m.delta === 1) ir(vecinoIdentidad(prefs?.orden, actual, m.delta));
        break;
      case 'estado-ui':
        estadoUI[i] = { dialogo: m.dialogo === true, escribiendo: m.escribiendo === true };
        if (i === actual && (estadoUI[i].dialogo || estadoUI[i].escribiendo)) ocultarIndicador();
        break;
      case 'abrir-personalizacion':
        abrirPersonalizacion();
        break;
      case 'personalizacion':
        // Propuesta de un panel: se valida entera antes de guardar/difundir.
        if (Prefs && m.prefs && typeof m.prefs === 'object' && !Array.isArray(m.prefs)) {
          guardarPrefs(Prefs.validar(m.prefs));
        }
        break;
      case 'toast':
        if (typeof m.msg === 'string' && m.msg) toast(m.msg.slice(0, 200));
        break;
      case 'panel-listo':
        enviarPrefsA(i);
        enviarVisibilidad();
        break; // solo informativo; los acks reales son anime-listo/biblioteca-lista
      case 'anime-listo':
        if (i === 1) { animeListo = true; enviarPrefsA(i); enviarVisibilidad(); vaciarColaAnime(); }
        break;
      case 'biblioteca-lista':
        if (i === 2) {
          enviarPrefsA(i);
          enviarVisibilidad();
          bibliotecaLista = true;
          vaciarColaPdfs();
          if (promptInstalar) enviarA(2, { source: 'anime-biblioteca', type: 'install-disponible' });
        }
        break;
      case 'anime-lista':
      case 'anime-listas':
      case 'anime-anadida': {
        if (i !== 0 || !idValido(m.id)) return;
        const limpio = { source: 'anime-biblioteca', type: m.type, id: m.id };
        if (m.type === 'anime-anadida') {
          limpio.serie = sanitizarSerie(m.serie);
          if (typeof m.listaId === 'string' && m.listaId) limpio.listaId = m.listaId.slice(0, 200);
          if (!limpio.serie) {
            enviarA(0, { source: 'anime-biblioteca', type: 'anime-respuesta', id: m.id, res: { ok: false, error: 'serie no válida' } });
            return;
          }
        }
        cargarPanel(1);
        if (animeListo) enviarA(1, limpio);
        else if (colaAnime.length < 20) colaAnime.push({ m: limpio, ts: Date.now() });
        else enviarA(0, { source: 'anime-biblioteca', type: 'anime-respuesta', id: m.id, res: { ok: false, error: 'cola llena' } });
        break;
      }
      case 'anime-respuesta':
        if (i === 1 && idValido(m.id)) {
          enviarA(0, { source: 'anime-biblioteca', type: 'anime-respuesta', id: m.id, res: sanitizarRespuesta(m.res) });
        }
        break;
      case 'descubrir-nuevos':
      case 'nuevos-descubrir':
      case 'descubrir-badge': {
        if (i !== 0) break;
        const total = [m.total, m.nuevos, m.contador, m.count]
          .find((v) => esNum(v) && v >= 0);
        nuevosDescubrir = total === undefined ? 0 : Math.min(9999, Math.trunc(total));
        pintarBadgeDescubrir();
        break;
      }
      case 'install-pedir':
        if (i === 2) pedirInstalacion();
        break;
      case 'tema':
        if (['auto', 'light', 'dark'].includes(m.tema) && Prefs) {
          // Pasa por preferencias: persiste, difunde personalizacion+tema.
          guardarPrefs({ ...prefs, tema: { auto: 'auto', light: 'claro', dark: 'oscuro' }[m.tema] });
        }
        break;
      default:
        break;
    }
  });

  // Abrir PDFs con la app instalada: en cola hasta el ack real de Biblioteca.
  if ('launchQueue' in window) {
    launchQueue.setConsumer(async (lanzamiento) => {
      if (!lanzamiento.files?.length) return;
      const files = [];
      for (const h of lanzamiento.files.slice(0, 50)) {
        try {
          const f = await h.getFile();
          if (f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) files.push(f);
        } catch (e) {}
      }
      if (!files.length) return;
      ir(2);
      colaPdfs.push(files);
      if (bibliotecaLista) vaciarColaPdfs();
      else toast('Abriendo Biblioteca para añadir tus PDFs…');
    });
  }

  // --- Service worker: aviso de actualización con botón de recargar ---
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    let habiaControlador = !!navigator.serviceWorker.controller;
    let recargando = false;
    const aviso = document.getElementById('actualizacion');
    let registro = null;
    const mostrarAviso = () => { aviso.hidden = false; };
    document.getElementById('btnAhoraNo').addEventListener('click', () => { aviso.hidden = true; });
    document.getElementById('btnRecargar').addEventListener('click', () => {
      if (recargando) return;
      recargando = true;
      const esperando = registro?.waiting;
      if (esperando) {
        esperando.postMessage({ type: 'SKIP_WAITING' });
        setTimeout(() => location.reload(), 1500); // por si no hay controllerchange
      } else location.reload();
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!habiaControlador) { habiaControlador = true; return; }
      if (recargando) { location.reload(); return; }
      mostrarAviso();
    });
    // Destino de un aviso push con la app ya abierta (lo manda el SW).
    navigator.serviceWorker.addEventListener('message', (e) => {
      const m = e.data;
      if (!m || m.source !== 'anime-biblioteca-sw' || m.type !== 'abrir-destino') return;
      let u;
      try { u = new URL(m.url, location.href); } catch (err) { return; }
      if (u.origin !== location.origin) return;
      const p = u.searchParams;
      if (p.get('atajo') || p.get('comparar') || p.get('title') || p.get('text') || p.get('url')) {
        for (const k of ['title', 'text', 'url', 'atajo', 'comparar']) {
          if (p.get(k)) params.set(k, p.get(k)); else params.delete(k);
        }
        animeListo = false;
        cargarPanel(1, true); // el atajo/compartir lo procesa Anime al cargar
        ir(1);
      } else if (p.has('continue')) {
        ir(2);
        if (bibliotecaLista) enviarA(2, { source: 'anime-biblioteca', type: 'continuar' });
      } else {
        const destino = NOMBRES.indexOf(u.hash.replace(/^#/, ''));
        ir(destino >= 0 ? destino : NOMBRES.indexOf(prefs?.inicio || 'anime'));
      }
    });
    let ultimaRevision = 0;
    const revisarActualizacion = () => {
      if (!registro || Date.now() - ultimaRevision < 60000) return;
      ultimaRevision = Date.now();
      registro.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') revisarActualizacion();
    });
    addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js?v=190').then((reg) => {
        registro = reg;
        if (reg.waiting && navigator.serviceWorker.controller) mostrarAviso();
        reg.addEventListener('updatefound', () => {
          const nuevo = reg.installing;
          nuevo?.addEventListener('statechange', () => {
            if (nuevo.state === 'installed' && navigator.serviceWorker.controller) mostrarAviso();
          });
        });
      }).catch((e) => console.error('[AnimeAV1 Biblioteca] SW:', e));
    });
  }

  // Arranque: solo el panel inicial (el elegido en personalización, Anime
  // por defecto, salvo acción explícita contraria).
  aplicarPrefsCarcasa({ navegar: false });
  ir(panelInicial(params, location.hash, prefs?.inicio), { inmediato: true, mostrar: true });
  programarPrecargaVecinos();
  if (params.has('personalizar')) abrirPersonalizacion();
})();
