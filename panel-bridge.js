// Puente entre cada panel y la carcasa (index.html).
// - Swipe de borde (delta, con pointer capture) para cambiar de panel sin
//   interferir con el lector, scrolls horizontales, diálogos ni inputs.
// - Sin banner blanco nativo al pasar el ratón (fuera title, queda aria-label).
// - En Anime: anuncia anime-listo solo cuando enviarMensajePWA ya existe y
//   atiende peticiones de Descubrir (lista y añadir). Al añadir NO recarga:
//   llama a window.__recargarAnimeSuave() si existe o emite el evento
//   interno 'anime:recargar-suave' para que Anime repinte su lista.
// - En Biblioteca: recibe abrir-pdfs y lo entrega, por este orden, a
//   window.__abrirPdfsBiblioteca(files), al evento cancelable
//   'anime-biblioteca:abrir-pdfs' (detail.files; preventDefault = ya hecho)
//   o, si el mensaje lo permite (permitirDrop), como drop sintético.
//   Instalación: eventos 'anime-biblioteca:install-disponible' /
//   'anime-biblioteca:install-resultado' y window.__pedirInstalacion().
//   Biblioteca debe emitir {type:'biblioteca-lista'} a la carcasa cuando
//   esté lista de verdad para recibir PDFs (ack que vacía la cola).
// - Personalización (theme.js, esquema animeBibliotecaPrefsV1): aplica las
//   variables --ab-* y data-ab-* en cada panel (también Biblioteca, que no
//   carga theme.js: el puente lo inyecta), respeta gestos/atajos elegidos,
//   expone window.__prefsAnimeBiblioteca + evento
//   'anime-biblioteca:personalizacion' (detail.prefs) y
//   window.__abrirPersonalizacion() para pedir el diálogo a la carcasa.
(() => {
  /*__PURE_START__*/
  const esNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const texto = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const urlSegura = (v) => {
    const s = texto(v, 2000).trim();
    return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
  };
  const ESTADOS = new Set(['-', '✔', '✖', '📉', '@']);
  function sanitizarSerie(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    const title = texto(s.title, 300).trim();
    if (!title) return null;
    const serie = {
      title,
      url: urlSegura(s.url),
      status: ESTADOS.has(s.status) ? s.status : '@',
      genre: texto(s.genre, 500),
      score: texto(s.score, 10),
      cover: urlSegura(s.cover),
    };
    if (Number.isInteger(s.anilistId) && s.anilistId > 0) serie.anilistId = s.anilistId;
    if (s.tipo === 'ANIME' || s.tipo === 'MANGA') serie.tipo = s.tipo;
    if (typeof s.format === 'string' && /^[A-Z_]{2,12}$/.test(s.format)) serie.format = s.format;
    return serie;
  }
  // Un scroll horizontal bloquea el swipe solo si aún puede moverse en la
  // dirección del gesto (dx>0 desliza a la derecha: el contenido se mueve
  // hacia la izquierda, consume scrollLeft; dx<0 al revés).
  function scrollBloquea(scrollLeft, scrollWidth, clientWidth, dx) {
    if (scrollWidth <= clientWidth + 4) return false;
    if (dx > 0) return scrollLeft > 1;
    if (dx < 0) return scrollLeft < scrollWidth - clientWidth - 1;
    return true;
  }
  const idValido = (id) => (Number.isInteger(id) && id >= 0 && id < 1e9)
    || (typeof id === 'string' && id.length > 0 && id.length <= 64);
  /*__PURE_END__*/

  // Biblioteca no carga theme.js en su HTML: inyectarlo (mismo origen) para
  // que también reciba tema/acento/variables --ab-* sin tocar su código.
  if (!window.AnimeBibliotecaPrefs) {
    const guion = document.createElement('script');
    guion.src = 'theme.js';
    guion.addEventListener('load', () => engancharPrefs());
    (document.head || document.documentElement).append(guion);
  }
  const enCarcasa = window.parent !== window;
  const fichero = location.pathname.split('/').pop() || '';
  const panel = fichero.startsWith('descubrir') ? 'descubrir'
    : fichero.startsWith('biblioteca') ? 'biblioteca' : 'anime';
  const avisar = (type, extra = {}) => {
    if (enCarcasa) parent.postMessage({ source: 'anime-biblioteca', type, panel, ...extra }, location.origin);
  };

  // --- Personalización compartida ---
  let prefs = window.AnimeBibliotecaPrefs?.leer() || null;
  window.__prefsAnimeBiblioteca = prefs;
  window.__abrirPersonalizacion = () => avisar('abrir-personalizacion');
  let prefsEnganchadas = false;
  function engancharPrefs() {
    if (prefsEnganchadas || !window.AnimeBibliotecaPrefs) return;
    prefsEnganchadas = true;
    prefs = window.AnimeBibliotecaPrefs.leer();
    window.__prefsAnimeBiblioteca = prefs;
    window.AnimeBibliotecaPrefs.suscribir((nuevas, origen) => {
      prefs = nuevas;
      window.__prefsAnimeBiblioteca = nuevas;
      dispatchEvent(new CustomEvent('anime-biblioteca:personalizacion', {
        detail: { prefs: nuevas, origen },
      }));
    });
  }
  engancharPrefs();

  // Safe-area: la carcasa ya consume el inset superior con las pestañas;
  // dentro del iframe se pone a 0 para no duplicarlo (las CSS de panel que
  // usen var(--safe-top, env(safe-area-inset-top)) lo respetan).
  const raiz = document.documentElement;
  raiz.style.setProperty('--safe-top', enCarcasa ? '0px' : 'env(safe-area-inset-top, 0px)');
  raiz.style.setProperty('--safe-bottom', 'env(safe-area-inset-bottom, 0px)');
  raiz.style.setProperty('--safe-left', 'env(safe-area-inset-left, 0px)');
  raiz.style.setProperty('--safe-right', 'env(safe-area-inset-right, 0px)');
  if (enCarcasa) raiz.classList.add('en-carcasa');
  // Que el navegador no se quede el gesto horizontal: scroll vertical nativo,
  // horizontal para el lector/panel. Por CSSOM (la CSP bloquea <style> inline).
  raiz.style.touchAction = 'pan-y pinch-zoom';
  if (document.body) document.body.style.touchAction = 'pan-y pinch-zoom';

  // Fuera tooltips nativos blancos; el texto queda como aria-label.
  const sinTitle = (nodo) => {
    if (!nodo || nodo.nodeType !== 1) return;
    const quitar = (el) => {
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.getAttribute('title'));
      el.removeAttribute('title');
    };
    if (nodo.hasAttribute?.('title')) quitar(nodo);
    nodo.querySelectorAll?.('[title]').forEach(quitar);
  };
  sinTitle(document.documentElement);
  const nodosTitle = new Set();
  let pendienteTitle = null;
  const programarSinTitle = (nodos) => {
    nodos.forEach((n) => nodosTitle.add(n));
    if (pendienteTitle) return;
    pendienteTitle = requestAnimationFrame(() => {
      pendienteTitle = null;
      nodosTitle.forEach(sinTitle);
      nodosTitle.clear();
    });
  };
  new MutationObserver((ms) => {
    const nodos = [];
    ms.forEach((m) => {
      if (m.type === 'attributes') nodos.push(m.target);
      m.addedNodes?.forEach((n) => { if (n.nodeType === 1) nodos.push(n); });
    });
    if (nodos.length) programarSinTitle(nodos);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });

  if (panel === 'anime' && enCarcasa) {
    // anime-listo solo cuando la API interna ya puede responder; la carcasa
    // encola las peticiones de Descubrir hasta este aviso.
    let avisado = false;
    const comprobar = () => {
      if (avisado) return true;
      if (typeof window.enviarMensajePWA === 'function') {
        avisado = true;
        avisar('anime-listo');
        avisar('panel-listo');
        return true;
      }
      return false;
    };
    if (!comprobar()) {
      const iv = setInterval(() => { if (comprobar()) clearInterval(iv); }, 100);
      setTimeout(() => clearInterval(iv), 60000);
      addEventListener('load', comprobar);
    }
  } else if (enCarcasa) {
    avisar('panel-listo');
  }

  // --- Swipe de borde ---
  if (enCarcasa) {
    // Sin touch-action pan-y el navegador se queda el gesto horizontal
    // para scroll y manda pointercancel: el swipe de panel nunca llega.
    // Las filas con scroll horizontal conservan pan-x.
    const estiloGesto = document.createElement('style');
    estiloGesto.textContent = 'html,body,body *{touch-action:pan-y pinch-zoom}'
      + '.chips,.chips *,.atajos-listas,.atajos-listas *,.opciones-tabs,.opciones-tabs *,'
      + '#filters,#filters *,.row2,.row2 *,input[type="range"]{touch-action:pan-x pan-y}'
      + '#reader #stage,#reader #stage *{touch-action:none}'
      + '#reader.sc #stage,#reader.sc #stage *{touch-action:pan-x pan-y}'
      + 'html.ab-deslizando *,html.ab-deslizando *::before,html.ab-deslizando *::after'
      + '{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}';
    document.head.append(estiloGesto);
    let gesto = null;
    const overlayAbierto = () => {
      if (document.querySelector('dialog[open]')) return true;
      try { if (document.querySelector(':popover-open')) return true; } catch (e) {}
      return [...document.querySelectorAll('[aria-modal="true"]')]
        .some((el) => !el.hidden && el.getClientRects().length > 0);
    };
    const bloqueadoAlInicio = (t) => {
      if (!t || t.nodeType !== 1) return true;
      if (overlayAbierto()) return true;
      if (t.closest('input,select,textarea,[contenteditable="true"],[data-no-swipe]')) return true;
      return false;
    };
    // Bloqueo según dirección: se evalúa al activar el gesto, cuando ya se
    // sabe hacia dónde va y si el scroll horizontal aún tiene recorrido.
    const bloqueadoPorScroll = (t, dx) => {
      for (let el = t; el && el !== document.body && el !== raiz; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 4
          && /(auto|scroll)/.test(getComputedStyle(el).overflowX)
          && scrollBloquea(el.scrollLeft, el.scrollWidth, el.clientWidth, dx)) return true;
      }
      return false;
    };
    const suprimirClick = () => {
      const fn = (e) => { e.preventDefault(); e.stopPropagation(); };
      addEventListener('click', fn, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', fn, { capture: true }), 400);
    };
    addEventListener('pointerdown', (e) => {
      if (gesto) { // segundo dedo: cancelar el gesto en curso
        if (gesto.activo) avisar('drag-cancel');
        gesto = null;
        return;
      }
      if (e.pointerType === 'mouse') return; // el ratón usa pestañas/cabecera
      if (!e.isPrimary) return;
      const gestos = prefs?.gestos || { borde: true, completo: false };
      if (!gestos.borde && !gestos.completo) return;
      const lector = document.getElementById('reader');
      const enLector = lector && !lector.hidden;
      // En el lector siempre solo el borde extremo, aunque el gesto completo
      // esté activo: pasar página no debe cambiar de panel.
      if (enLector || !gestos.completo) {
        const borde = enLector ? 16 : 24;
        if (e.clientX > borde && e.clientX < innerWidth - borde) return;
      }
      if (bloqueadoAlInicio(e.target)) return;
      gesto = { id: e.pointerId, x0: e.clientX, y0: e.clientY, activo: false, destino: e.target };
    }, { passive: true });
    addEventListener('pointermove', (e) => {
      if (!gesto || e.pointerId !== gesto.id) return;
      const dx = e.clientX - gesto.x0;
      const dy = e.clientY - gesto.y0;
      if (!gesto.activo) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) { gesto = null; return; }
        const activacion = 10 / (prefs?.sensibilidad || 1);
        if (Math.abs(dx) < activacion || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        if (bloqueadoPorScroll(gesto.destino, dx) || overlayAbierto()) { gesto = null; return; }
        gesto.activo = true;
        try { gesto.destino.setPointerCapture?.(gesto.id); } catch (err) {}
        avisar('drag-start', { dx: 0 });
      }
      // Como mucho un aviso por frame: pointermove puede disparar más
      // rápido que la pantalla y cada postMessage forzaba un repintado.
      gesto.dxPendiente = dx;
      if (!gesto.raf) {
        gesto.raf = requestAnimationFrame(() => {
          if (!gesto) return;
          gesto.raf = 0;
          avisar('drag-move', { dx: gesto.dxPendiente });
        });
      }
    }, { passive: true });
    const fin = (cancelado) => (e) => {
      if (!gesto || e.pointerId !== gesto.id) return;
      const estabaActivo = gesto.activo;
      if (gesto.raf) cancelAnimationFrame(gesto.raf);
      if (estabaActivo && gesto.dxPendiente !== undefined) avisar('drag-move', { dx: gesto.dxPendiente });
      gesto = null;
      if (estabaActivo) {
        avisar(cancelado ? 'drag-cancel' : 'drag-end');
        suprimirClick();
      }
    };
    addEventListener('pointerup', fin(false), { passive: true });
    addEventListener('pointercancel', fin(true), { passive: true });

    // Estado UI para la carcasa: con diálogo abierto o escribiendo, el
    // indicador inferior transitorio no debe aparecer encima.
    const avisarEstadoUI = () => {
      const t = document.activeElement;
      avisar('estado-ui', {
        dialogo: overlayAbierto(),
        escribiendo: !!(t && t.closest?.('input,select,textarea,[contenteditable="true"]')),
      });
    };
    addEventListener('focusin', avisarEstadoUI);
    addEventListener('focusout', () => setTimeout(avisarEstadoUI, 0));
    new MutationObserver(avisarEstadoUI).observe(document.documentElement,
      { subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-modal'] });

    addEventListener('keydown', (e) => {
      if (prefs && !prefs.gestos.teclado) return;
      const t = e.target;
      if (t && t.closest?.('input,select,textarea,[contenteditable="true"]')) return;
      const combo = window.AnimeBibliotecaPrefs?.atajoDeEvento(e)
        || (e.ctrlKey && !e.altKey && !e.metaKey ? 'Control+' + e.key : null);
      if (!combo) return;
      const atajos = prefs?.atajos || { anterior: 'Control+ArrowLeft', siguiente: 'Control+ArrowRight', personalizacion: 'Control+,' };
      if (combo === atajos.anterior) { e.preventDefault(); avisar('ir-relativo', { delta: -1 }); }
      else if (combo === atajos.siguiente) { e.preventDefault(); avisar('ir-relativo', { delta: 1 }); }
      else if (combo === atajos.personalizacion) { e.preventDefault(); avisar('abrir-personalizacion'); }
    });
  }

  // Instalación (Biblioteca): la carcasa captura beforeinstallprompt.
  if (panel === 'biblioteca') {
    window.__pedirInstalacion = () => avisar('install-pedir');
    addEventListener('anime-biblioteca:pedir-instalacion', () => avisar('install-pedir'));
  }

  // --- Mensajes de la carcasa: origen + e.source === parent + esquema ---
  addEventListener('message', async (e) => {
    if (e.origin !== location.origin) return;
    if (enCarcasa && e.source !== window.parent) return;
    const m = e.data;
    if (!m || typeof m !== 'object' || m.source !== 'anime-biblioteca') return;

    if (m.type === 'personalizacion' && m.prefs && typeof m.prefs === 'object'
      && !Array.isArray(m.prefs)) {
      // Validado por el núcleo compartido antes de aplicar/difundir dentro.
      if (window.AnimeBibliotecaPrefs) window.AnimeBibliotecaPrefs.aplicar(m.prefs);
      else {
        prefs = m.prefs;
        window.__prefsAnimeBiblioteca = m.prefs;
        dispatchEvent(new CustomEvent('anime-biblioteca:personalizacion', {
          detail: { prefs: m.prefs, origen: 'carcasa' },
        }));
      }
      return;
    }
    if (m.type === 'panel-visible') {
      dispatchEvent(new CustomEvent('anime-biblioteca:panel-visible', {
        detail: { visible: m.visible === true, panel: texto(m.panel, 30) },
      }));
      return;
    }
    if (m.type === 'transicion') {
      // Durante el gesto se apagan los efectos caros (blur de cristal):
      // repintarlos en cada frame era gran parte de los trompicones.
      raiz.classList.toggle('ab-deslizando', m.activa === true);
      return;
    }
    if (m.type === 'tema' && ['auto', 'light', 'dark'].includes(m.tema)) {
      raiz.dataset.tema = m.tema;
      dispatchEvent(new CustomEvent('anime-biblioteca:tema', { detail: { tema: m.tema } }));
      return;
    }

    if (panel === 'anime' && (m.type === 'anime-lista' || m.type === 'anime-listas' || m.type === 'anime-anadida')) {
      if (!idValido(m.id)) return;
      const responder = (res) => avisar('anime-respuesta', { id: m.id, res });
      try {
        if (typeof window.enviarMensajePWA !== 'function') throw new Error('Anime aún está cargando');
        if (m.type === 'anime-listas') {
          const r = await window.enviarMensajePWA({ type: 'GET_LISTAS_CONTENIDO' });
          responder(r?.ok ? { ok: true, listas: Array.isArray(r.listas) ? r.listas : [] }
            : { ok: false, error: texto(r?.error, 300) || 'sin listas' });
        } else if (m.type === 'anime-lista') {
          const r = await window.enviarMensajePWA({ type: 'GET_ANIME_LIST', sinSync: true });
          let clave = '';
          try {
            const c = JSON.parse(localStorage.getItem('config') || 'null');
            if (c) clave = `${c.url || ''}|${c.hoja || ''}`;
          } catch (err) {}
          responder(r?.ok ? { ok: true, lista: Array.isArray(r.lista) ? r.lista : [], clave }
            : { ok: false, error: texto(r?.error, 300) || 'sin lista' });
        } else {
          const serie = sanitizarSerie(m.serie);
          if (!serie) { responder({ ok: false, error: 'serie no válida' }); return; }
          const listaId = typeof m.listaId === 'string' && m.listaId ? m.listaId.slice(0, 200) : undefined;
          const r = await window.enviarMensajePWA({ type: 'ADD_SERIE_COMPLETA', serie, listaId });
          responder(r?.ok ? { ok: true, row: esNum(r.row) ? r.row : undefined, listaId: listaId || '' }
            : { ok: false, error: texto(r?.error, 300) || 'no se pudo añadir', listaId: listaId || '' });
          if (r?.ok) {
            // Sin recargar ni repintar en mitad del swipe: Anime lo aplica
            // en ocioso y solo si es la lista que se está viendo.
            if (typeof window.__recargarAnimeSuave === 'function') {
              try { window.__recargarAnimeSuave({ serie, row: r.row, listaId }); } catch (err) {}
            } else {
              dispatchEvent(new CustomEvent('anime:recargar-suave', { detail: { serie, row: r.row, listaId } }));
            }
          }
        }
      } catch (err) { responder({ ok: false, error: texto(String(err?.message || err), 300) }); }
      return;
    }

    if (panel === 'biblioteca' && m.type === 'abrir-pdfs' && Array.isArray(m.files)) {
      const files = m.files.slice(0, 50).filter((f) =>
        f && typeof f === 'object' && typeof f.name === 'string'
        && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)));
      if (!files.length) return;
      if (typeof window.__abrirPdfsBiblioteca === 'function') {
        try { await window.__abrirPdfsBiblioteca(files); return; } catch (err) {}
      }
      const evento = new CustomEvent('anime-biblioteca:abrir-pdfs', {
        detail: { files }, cancelable: true,
      });
      if (!dispatchEvent(evento)) return; // preventDefault: ya lo ha cogido Biblioteca
      if (m.permitirDrop === true && window.__bibliotecaManejaPdfs !== true) {
        try {
          const dt = new DataTransfer();
          files.forEach((f) => dt.items.add(f));
          dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        } catch (err) { /* el usuario puede añadirlos desde la biblioteca */ }
      }
      return;
    }

    if (panel === 'biblioteca' && (m.type === 'install-disponible'
      || m.type === 'install-resultado' || m.type === 'app-instalada' || m.type === 'continuar')) {
      if (m.type === 'install-disponible') window.__installDisponible = true;
      if (m.type === 'app-instalada') window.__installDisponible = false;
      dispatchEvent(new CustomEvent('anime-biblioteca:' + m.type, {
        detail: { outcome: texto(m.outcome, 30) },
      }));
      if (typeof window.__onInstallBiblioteca === 'function') {
        try { window.__onInstallBiblioteca(m.type, m.outcome); } catch (err) {}
      }
    }
  });
})();
