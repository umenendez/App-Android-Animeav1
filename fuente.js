// fuente.js
// Se inyecta (chrome.scripting.registerContentScripts) en las páginas "fuente" que el usuario ha añadido en
// Opciones > Otras páginas fuente (BETA). Hace dos cosas:
//  1) Si hay un asistente en marcha para este sitio, deja que el usuario señale de dónde coger los datos
//     (título, portada y enlace a la ficha de la serie) y guarda una "receta" de la web.
//  2) Si no, y la página es un capítulo según la receta, registra la serie y el capítulo con el mismo flujo
//     que animeav1.com (mensaje EPISODIO_DETECTADO).
(function () {
  // Tras actualizar o recargar la extensión, la copia anterior de este script queda «huérfana» en la página (ya no puede
  // hablar con la extensión) pero sigue ahí y marcaba la página como atendida: la nueva debe tomar el relevo.
  // Solo se respeta una copia anterior si sigue viva.
  const vivo = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const previo = window.__av1tFuente;
  if (previo && typeof previo.vivo === "function" && previo.vivo()) return;
  const yo = { vivo };
  window.__av1tFuente = yo;
  const ORIGEN = location.origin;

  // ---------- utilidades ----------
  // ---- Qué número de la dirección es el del capítulo ----
  // ref = { seg, num } (parte de la ruta) o { q, num } (parámetro de la dirección). `num` cuenta los números de
  // esa parte DESDE EL FINAL (-1 = el último), así no se rompe si el nombre de la serie lleva números.
  function refCapituloPorDefecto(urlStr) {
    try {
      const u = new URL(urlStr);
      const segs = u.pathname.split("/");
      for (let i = segs.length - 1; i >= 0; i--) if (/\d/.test(segs[i])) return { seg: i, num: -1 };
      for (const [k, v] of u.searchParams) if (/\d/.test(v)) return { q: k, num: -1 };
    } catch (e) {}
    return null;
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
  // Dibuja la dirección con cada número como botón; el elegido queda marcado
  function pintarUrlConNumeros(cont, urlStr, ref, alElegir, claseBoton) {
    cont.textContent = "";
    let u;
    try { u = new URL(urlStr); } catch (e) { cont.textContent = "(no hay una dirección de ejemplo)"; return; }
    const mismo = (a, b) => !!a && !!b && a.seg === b.seg && a.q === b.q && a.num === b.num;
    const trozos = (texto, hacerRef) => {
      const total = (texto.match(/\d+/g) || []).length;
      let ultimo = 0, j = 0, m;
      const re = /\d+/g;
      while ((m = re.exec(texto))) {
        if (m.index > ultimo) cont.append(texto.slice(ultimo, m.index));
        const r = hacerRef(j - total);
        const b = document.createElement("button");
        b.type = "button"; b.textContent = m[0]; b.className = claseBoton;
        b.setAttribute("aria-pressed", String(mismo(r, ref)));
        b.addEventListener("click", () => { alElegir(r); pintarUrlConNumeros(cont, urlStr, r, alElegir, claseBoton); });
        cont.append(b);
        ultimo = m.index + m[0].length; j++;
      }
      if (ultimo < texto.length) cont.append(texto.slice(ultimo));
    };
    cont.append(u.origin);
    u.pathname.split("/").forEach((seg, i) => { if (i > 0) cont.append("/"); trozos(seg, (num) => ({ seg: i, num })); });
    let primero = true;
    for (const [k, v] of u.searchParams) { cont.append(primero ? "?" : "&", k + "="); primero = false; trozos(v, (num) => ({ q: k, num })); }
  }


  const slugify = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, "\\$&"));
  const texto = (el) => (el && el.textContent ? el.textContent.replace(/\s+/g, " ").trim() : "");
  const absoluta = (u) => {
    try {
      const x = new URL(u, location.href);
      return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
    } catch (e) { return ""; }
  };
  const sinHash = (u) => String(u).split("#")[0];
  const hostDe = (u) => { try { return new URL(u).hostname; } catch (e) { return ""; } };
  const busca = (sel) => { try { return sel ? document.querySelector(sel) : null; } catch (e) { return null; } };

  // Imagen de un elemento: <img> (también perezosas), o la primera <img> de dentro, o un background-image
  function srcImagen(el) {
    if (!el) return "";
    const img = el.tagName === "IMG" ? el : el.querySelector && el.querySelector("img");
    if (img) {
      const s = img.currentSrc || img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || "";
      if (s && !s.startsWith("data:")) return absoluta(s);
      const ss = (img.getAttribute("srcset") || "").split(",")[0].trim().split(" ")[0];
      if (ss) return absoluta(ss);
    }
    const m = (getComputedStyle(el).backgroundImage || "").match(/url\(["']?(.*?)["']?\)/);
    return m ? absoluta(m[1]) : "";
  }

  // Selector CSS corto y único para un elemento (clases "estables" + posición si hace falta)
  function selectorCss(el) {
    const unico = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; } };
    const ruta = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id) && !/\d{4,}/.test(n.id)) {
        ruta.unshift("#" + esc(n.id));
        if (unico(ruta.join(" > "))) break;
        continue;
      }
      let parte = n.tagName.toLowerCase();
      const clases = [...n.classList].filter((c) => /^[A-Za-z_][\w-]*$/.test(c) && c.length <= 30 && !/\d{3,}/.test(c)).slice(0, 2);
      if (clases.length) parte += "." + clases.map(esc).join(".");
      const padre = n.parentElement;
      if (padre) {
        const iguales = [...padre.children].filter((h) => h.matches(parte));
        if (iguales.length > 1) parte += `:nth-of-type(${[...padre.children].filter((h) => h.tagName === n.tagName).indexOf(n) + 1})`;
      }
      ruta.unshift(parte);
      if (unico(ruta.join(" > "))) break;
    }
    return ruta.join(" > ");
  }

  // Patrón (expresión regular sobre la ruta) que reconoce "una página de capítulo" a partir de un ejemplo:
  // números -> \d+, el nombre de la serie -> [^/]+, y se conservan palabras como /leer/, /manga/, capitulo-
  const PALABRAS = /^(capitulo|capitulos|chapter|chapters|episodio|episodios|episode|episodes|ver|leer|read|reader|watch|manga|manhwa|manhua|anime|serie|series|media|title|comic|novel|obra|lector|online)$/i;
  const PREFIJO_NUM = /^(cap|capitulo|chap|chapter|ep|episodio|episode|ch|c)[-_ ]?$/i;
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function patronDesdeRuta(ruta) {
    const partes = ruta.split("/").filter(Boolean).map((seg) => {
      if (/^\d+$/.test(seg)) return "\\d+";
      const m = seg.match(/^(.*?)(\d+)$/);
      if (m && m[1]) return PREFIJO_NUM.test(m[1]) ? escRe(m[1]) + "\\d+" : "[^/]*\\d+";
      return PALABRAS.test(seg) ? escRe(seg) : "[^/]+";
    });
    return "^/" + partes.join("/") + "/?$";
  }

  // ---------- registro automático de capítulos ----------
  function esCapitulo(r) { try { return new RegExp(r.patron).test(location.pathname); } catch (e) { return false; } }

  // Si la última parte de la ruta es solo un número (/<serie>/<n>/), la ficha de la serie es la ruta sin ella
  function serieSupuesta() {
    const segs = location.pathname.split("/").filter(Boolean);
    if (segs.length >= 2 && /^\d+$/.test(segs[segs.length - 1])) return ORIGEN + "/" + segs.slice(0, -1).join("/") + "/";
    return "";
  }

  function extraer(r) {
    const title = texto(busca(r.selectores && r.selectores.titulo));
    if (!title) return null;
    const enlace = busca(r.selectores.serie);
    const a = enlace && (enlace.closest ? enlace.closest("a") : null);
    const episodeUrl = sinHash(location.href);
    return {
      title, cover: srcImagen(busca(r.selectores.portada)), episodeUrl,
      serieUrl: (a && absoluta(a.href)) ? sinHash(absoluta(a.href)) : (serieSupuesta() || episodeUrl),
    };
  }

  // Imagen de un elemento de OTRO documento (la página de la serie, descargada o dentro de un iframe)
  function srcDoc(el, abs, win) {
    const img = el.tagName === "IMG" ? el : el.querySelector && el.querySelector("img");
    if (img) {
      const s = img.currentSrc || img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || (img.getAttribute("srcset") || "").split(",")[0].trim().split(" ")[0];
      if (s && !s.startsWith("data:")) return abs(s);
    }
    let bg = (el.getAttribute && el.getAttribute("style")) || "";
    try { if (win) bg = win.getComputedStyle(el).backgroundImage || bg; } catch (e) {}
    const m = bg.match(/url\(["']?(.*?)["']?\)/);
    return m ? abs(m[1]) : "";
  }

  // Busca la portada en un documento (el de la página de la serie): primero con el selector que señaló el
  // usuario; si no aparece, una imagen del mismo servidor que la de ejemplo cuyo texto alternativo coincide
  // con el título o cuya dirección dice «cover/portada/poster».
  function leerPortada(r, doc, base, win, titulo) {
    const abs = (u) => {
      try {
        const x = new URL(u, base);
        return x.protocol === "http:" || x.protocol === "https:" ? x.href : "";
      } catch (e) { return ""; }
    };
    let el = null;
    try { el = r.selectores.portadaSerie ? doc.querySelector(r.selectores.portadaSerie) : null; } catch (e) { el = null; }
    let src = el ? srcDoc(el, abs, win) : "";
    const host = r.ejemplo && r.ejemplo.hostPortada;
    if (!src && host) {
      const t = String(titulo || "").toLowerCase();
      const delHost = [...doc.querySelectorAll("img")].map((im) => ({ im, s: srcDoc(im, abs, win) })).filter((x) => { try { return x.s && new URL(x.s).hostname === host; } catch (e) { return false; } });
      const porAlt = t && delHost.find((x) => (x.im.getAttribute("alt") || "").toLowerCase().includes(t));
      const porNombre = delHost.find((x) => /cover|portada|poster/i.test(x.s));
      src = (porAlt || porNombre || {}).s || "";
    }
    return src;
  }

  // Muchas webs dibujan la página de la serie con JavaScript: en el HTML descargado no hay nada. Se carga la
  // página de la serie (mismo sitio) en un iframe invisible, se espera a que se dibuje y se lee la portada.
  function portadaRenderizada(r, serieUrl, titulo) {
    return new Promise((resolve) => {
      let hecho = false, intentos = 0, og = "";
      const f = document.createElement("iframe");
      f.style.cssText = "position:fixed;left:-12000px;top:0;width:1280px;height:900px;border:0;opacity:0;pointer-events:none;";
      f.setAttribute("aria-hidden", "true");
      f.tabIndex = -1;
      const t = setInterval(() => {
        intentos++;
        try {
          const d = f.contentDocument; // lanza si la web no deja cargarse dentro de otra página
          if (d && d.body && d.readyState !== "loading") {
            const v = leerPortada(r, d, serieUrl, d.defaultView, titulo);
            if (v) return fin(v);
            if (!og) { const m = d.querySelector('meta[property="og:image"]'); if (m && m.content) og = absoluta(m.content); }
          }
        } catch (e) { return fin(og); }
        if (intentos >= 28) fin(og); // ~11 s
      }, 400);
      function fin(v) { if (hecho) return; hecho = true; clearInterval(t); f.remove(); resolve(v || ""); }
      f.src = serieUrl;
      document.documentElement.append(f);
    });
  }

  // 1) descarga rápida de la página de la serie; 2) si no hay portada ahí (web que se dibuja con JavaScript), iframe
  async function portadaDeSerie(r, serieUrl, titulo) {
    if (!serieUrl || sinHash(serieUrl) === sinHash(location.href)) return "";
    try { if (new URL(serieUrl).origin !== ORIGEN) return ""; } catch (e) { return ""; }
    let og = "";
    try {
      const res = await fetch(serieUrl, { credentials: "include" });
      if (res.ok) {
        const doc = new DOMParser().parseFromString(await res.text(), "text/html");
        const v = leerPortada(r, doc, serieUrl, null, titulo);
        if (v) return v;
        const m = doc.querySelector('meta[property="og:image"]');
        if (m && m.content) og = absoluta(m.content);
      }
    } catch (e) {}
    if (!r.selectores.portadaSerie && !(r.ejemplo && r.ejemplo.hostPortada)) return og; // nada que buscar en la página dibujada
    return (await portadaRenderizada(r, serieUrl, titulo)) || og;
  }

  async function esperarDatos(r) { // webs que pintan con JavaScript: el título puede tardar en aparecer
    for (let i = 0; i < 10; i++) {
      const d = extraer(r);
      if (d) return d;
      await new Promise((res) => setTimeout(res, 700));
    }
    return null;
  }

  // Capítulos vistos en esta página (enlaces que cumplen el patrón de capítulo, ya dibujados): sirven para saber
  // si existe el capítulo siguiente sin tener que adivinarlo. Se avisa a background (ENLACES_CAP).
  let ultimosEnlaces = "";
  async function escanearEnlaces() {
    try {
      if (asistenteActivo) return;
      const { fuentes = [] } = await chrome.storage.local.get("fuentes");
      const r = fuentes.find((x) => x.origen === ORIGEN && x.activa !== false);
      if (!r) return;
      const re = new RegExp(r.patron);
      const rutas = new Set();
      if (re.test(location.pathname)) rutas.add(location.pathname);
      for (const a of document.querySelectorAll("a[href]")) {
        let u; try { u = new URL(a.getAttribute("href"), location.href); } catch (e) { continue; }
        if (u.origin === ORIGEN && re.test(u.pathname)) rutas.add(u.pathname);
      }
      const lista = [...rutas].slice(0, 600);
      const firma = lista.join("|");
      if (!lista.length || firma === ultimosEnlaces) return;
      ultimosEnlaces = firma;
      await chrome.runtime.sendMessage({ type: "ENLACES_CAP", origen: ORIGEN, rutas: lista });
    } catch (e) {}
  }
  function programarEscaneo() { [900, 3000, 7000].forEach((ms) => setTimeout(escanearEnlaces, ms)); }

  // Si el capítulo no llega a registrarse (la web tarda en dibujar el título, el segundo plano estaba dormido…) se
  // vuelve a intentar unas veces en vez de esperar a que cambie la dirección.
  const intentos = {};
  function reintentar() {
    const u = location.href;
    intentos[u] = (intentos[u] || 0) + 1;
    if (intentos[u] < 4) setTimeout(() => { if (ultimaUrl === u) ultimaUrl = ""; }, 4000);
  }

  let ultimaUrl = "";
  async function revisar() {
    if (asistenteActivo || location.href === ultimaUrl) return;
    ultimaUrl = location.href;
    programarEscaneo();
    const { fuentes = [] } = await chrome.storage.local.get("fuentes");
    const r = fuentes.find((f) => f.origen === ORIGEN && f.activa !== false);
    if (!r || !esCapitulo(r)) return;
    const d = await esperarDatos(r);
    if (!d) { reintentar(); return; }
    // Ajuste «Cuándo se registra»: con «al terminar», solo se registra cuando el capítulo cuenta como visto (visto.js)
    const V = window.__av1tVisto;
    if (V && (await V.modo()) === "terminar") {
      const url0 = location.href;
      const visto = await V.esperarVisto(() => location.href !== url0 || window.__av1tFuente !== yo);
      if (!visto) return; // cambió de capítulo (el reloj lo revisará) o la copia quedó huérfana
    }
    try {
      const res = await chrome.runtime.sendMessage({
        type: "EPISODIO_DETECTADO", slug: slugify(d.title), episodeUrl: d.episodeUrl,
        title: d.title, url: d.serieUrl, score: "", description: "", cover: d.cover, listaId: r.listaId || undefined,
      });
      if (res && res.pregunta) {
        const resp = await mostrarPregunta(res.pregunta); // tarjeta de ui-pregunta.js
        if (!resp) { ultimaUrl = ""; return; } // cerró sin contestar: se volverá a preguntar
        await chrome.runtime.sendMessage({
          type: "RESOLVER_SECUELA", decision: resp.decision, slug: res.pregunta.slug,
          existingUrl: (resp.candidato && resp.candidato.url) || "", existingTitle: (resp.candidato && resp.candidato.title) || "",
          nuevaFila: res.pregunta.nuevaFila, listaId: r.listaId || undefined,
        });
      }
      await completarPortada(r, d);
    } catch (e) { console.error("[AnimeAV1 Tracker] Fuente:", e); if (vivo()) reintentar(); }
  }

  // La serie ya está registrada. Si no tiene portada, se busca: página de la serie (descargada o dibujada) y,
  // como último recurso, la imagen og:image de esta página. Va aparte para no retrasar el registro del capítulo.
  async function completarPortada(r, d) {
    const q = await chrome.runtime.sendMessage({ type: "PORTADA_SERIE", title: d.title, url: d.serieUrl, listaId: r.listaId || undefined });
    if (!q || !q.necesita) return;
    let cover = await portadaDeSerie(r, d.serieUrl, d.title);
    if (!cover) { const og = document.querySelector('meta[property="og:image"]'); if (og && og.content) cover = absoluta(og.content); }
    if (!cover) { console.debug("[AnimeAV1 Tracker] No se encontró portada para", d.title); return; }
    await chrome.runtime.sendMessage({ type: "PORTADA_SERIE", title: d.title, url: d.serieUrl, cover, listaId: r.listaId || undefined });
  }

  // ---------- asistente: el usuario señala de dónde coger los datos ----------
  let asistenteActivo = false;

  function iniciarAsistente(progreso) {
    asistenteActivo = true;
    const sel = Object.assign({}, progreso && progreso.sel);
    const muestra = Object.assign({}, progreso && progreso.muestra);
    const rutaCapitulo = (progreso && progreso.rutaCapitulo) || location.pathname; // de la página de capítulo donde empezó
    const urlCapitulo = (progreso && progreso.urlCapitulo) || sinHash(location.href);
    let capRef = progreso && progreso.capRef !== undefined ? progreso.capRef : refCapituloPorDefecto(urlCapitulo);
    let fase = (progreso && progreso.fase) || "capitulo";
    let modo = null; // paso de «pulsar un elemento» en curso (null = los clics funcionan con normalidad)
    let resalte = null;

    const MODOS = {
      titulo: { tipo: "texto", cab: "Paso 1 de 3 · Título de la serie", ayuda: "Pulsa el texto con el NOMBRE DE LA SERIE (no el del capítulo).", ejemplo: "Ejemplo: «One Piece», no «Capítulo 1100».", obligatorio: false, sig: () => pedir("serie") },
      serie: { tipo: "enlace", cab: "Paso 2 de 3 · Enlace a la serie (opcional)", ayuda: "Pulsa un ENLACE que lleve a la página de la serie, la que lista todos sus capítulos.", ejemplo: "Suele ser el nombre de la serie sobre el lector o un «Volver a la serie». Si no hay ninguno, pulsa «Omitir».", obligatorio: true, sig: () => pintarDecision() },
      portada: { tipo: "imagen", cab: "Paso 3 de 3 · Portada (en esta página)", ayuda: "Pulsa la IMAGEN DE PORTADA de la serie.", ejemplo: "", obligatorio: true, sig: () => pintarRevision() },
      portadaSerie: { tipo: "imagen", cab: "Paso 3 de 3 · Portada (en la página de la serie)", ayuda: "Pulsa la IMAGEN DE PORTADA de la serie.", ejemplo: "Estás en la página de la serie: la portada suele verse junto al título y la lista de capítulos.", obligatorio: true, sig: () => pintarRevision() },
    };
    MODOS.titulo.obligatorio = false; // el título es el único paso que no se puede omitir
    const OMITIBLE = { titulo: false, serie: true, portada: true, portadaSerie: true };

    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;left:0;right:0;bottom:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "open" });
    // HTML estático propio, sin datos de la página (esos van siempre por textContent)
    root.innerHTML = `<style>
      .p{font:13px/1.4 system-ui,sans-serif;margin:8px;padding:12px;border-radius:12px;background:#1b1d26;color:#eceef4;border:1px solid #333847;box-shadow:0 8px 28px rgba(0,0,0,.5);max-width:520px;margin-left:auto;margin-right:auto;max-height:70vh;overflow:auto}
      .t{display:flex;align-items:center;gap:8px;font-weight:700;margin-bottom:6px}
      .b{font-size:9px;letter-spacing:.05em;background:#f97316;color:#fff;border-radius:999px;padding:1px 6px}
      .i{margin:0 0 8px;color:#eceef4}.q{font-weight:700;font-size:14px}.h{margin:-4px 0 8px;font-size:11.5px;color:#8b90a3}
      .m{margin:0 0 8px;font-size:12px;word-break:break-word;color:#b9bdcc}.m b{color:#eceef4}
      button{font:inherit;cursor:pointer;padding:6px 10px;border-radius:8px;border:1px solid #3d4356;background:#262a37;color:#eceef4;margin:0 6px 6px 0}
      button.ok{background:#3b5bdb;border-color:#3b5bdb}
      input,select{font:inherit;width:100%;box-sizing:border-box;padding:6px 8px;border-radius:8px;border:1px solid #3d4356;background:#12141b;color:#eceef4;margin:2px 0 6px}
      label{font-size:11px;color:#8b90a3}img{height:64px;border-radius:6px;vertical-align:middle}
      .u{word-break:break-all;font-size:12px;margin:2px 0 6px;color:#b9bdcc}.n{padding:1px 7px;margin:0 1px;border-radius:6px;font-size:12px}.n[aria-pressed=true]{background:#3b5bdb;border-color:#3b5bdb}
    </style><div class="p"><div class="t">Añadir página fuente <span class="b">BETA</span></div><div id="c"></div></div>`;
    const c = root.getElementById("c");
    document.documentElement.append(host);

    // Estado del asistente: así continúa aunque se cambie de página (p. ej. a la de la serie)
    function guardar(pantalla) {
      return chrome.storage.local.set({ asistenteFuente: { origen: ORIGEN, ts: Date.now(), progreso: { sel, muestra, rutaCapitulo, urlCapitulo, capRef, fase, pantalla } } });
    }
    function boton(txt, fn, clase) { const b = document.createElement("button"); b.textContent = txt; if (clase) b.className = clase; b.addEventListener("click", fn); return b; }
    function parrafo(txt, clase) { const p = document.createElement("p"); p.className = clase || "i"; p.textContent = txt; return p; }
    function linea(k, v) { const d = document.createElement("div"); const b = document.createElement("b"); b.textContent = k + ": "; d.append(b, v); return d; }
    function cancelar() { quitar(); chrome.runtime.sendMessage({ type: "CANCELAR_ASISTENTE_FUENTE" }); }
    function quitar() {
      asistenteActivo = false;
      ["click", "mousedown", "mouseup", "pointerdown"].forEach((ev) => document.removeEventListener(ev, alPulsar, true));
      document.removeEventListener("mousemove", alMover, true);
      if (resalte) resalte.remove();
      host.remove();
    }
    const mismaPagina = (u) => !!u && sinHash(u).replace(/\/+$/, "") === sinHash(location.href).replace(/\/+$/, "");

    function resumen() {
      const r = document.createElement("div");
      r.className = "m";
      if (muestra.titulo) r.append(linea("✔ Título", muestra.titulo));
      if (muestra.serie) r.append(linea("✔ Enlace de la serie", muestra.serie));
      const pt = muestra.portada || muestra.portadaSerie;
      if (pt && absoluta(pt)) { const d = linea("✔ Portada", ""); const im = document.createElement("img"); im.src = absoluta(pt); im.alt = ""; im.decoding = "async"; im.referrerPolicy = "no-referrer"; d.append(im); r.append(d); }
      return r;
    }

    function pintarIntro() {
      modo = null; c.innerHTML = "";
      c.append(parrafo("Vamos a enseñar a la extensión dónde está cada dato en esta web. Son 3 pasos y lleva menos de un minuto."));
      c.append(parrafo("Antes de empezar, comprueba que estás en la página de UN CAPÍTULO (donde lees o ves el capítulo), no en la lista de capítulos ni en la portada de la web. Si no lo estás, pulsa «Cancelar», ve a un capítulo y vuelve a empezar desde Opciones.", "m"));
      c.append(parrafo("Durante los pasos de señalar, la web no reacciona a tus clics: solo sirven para elegir.", "h"));
      c.append(boton("Empezar", () => pedir("titulo"), "ok"), boton("Cancelar", cancelar));
    }

    // Pantalla de «pulsa un elemento»
    function pedir(clave) {
      modo = Object.assign({ clave }, MODOS[clave]);
      guardar(clave);
      c.innerHTML = "";
      c.append(parrafo(modo.cab, "i q"), parrafo(modo.ayuda));
      if (modo.ejemplo) c.append(parrafo(modo.ejemplo, "h"));
      c.append(parrafo("Mueve el ratón: se resalta en naranja lo que vas a señalar. Pulsa para elegirlo.", "m av"), resumen());
      if (clave === "serie") c.append(boton("← Atrás", () => { delete sel.titulo; delete muestra.titulo; pintarIntro(); }));
      if (clave === "portada" || clave === "portadaSerie") c.append(boton("← Atrás", () => pintarDecision()));
      if (OMITIBLE[clave]) c.append(boton("Omitir", () => { delete sel[clave]; delete muestra[clave]; modo.sig(); }));
      c.append(boton("Cancelar", cancelar));
    }

    function pintarDecision() {
      modo = null; fase = "capitulo"; guardar("decision"); c.innerHTML = "";
      c.append(parrafo("Paso 3 de 3 · ¿Dónde se ve la portada?", "i q"));
      c.append(parrafo("En muchas webs la portada no sale en la página del capítulo, sino en la página de la serie (la que lista todos los capítulos)."));
      c.append(resumen());
      c.append(boton("Se ve en esta página", () => pedir("portada")));
      c.append(boton("Está en la página de la serie", async () => {
        fase = "serie"; await guardar("esperando"); // antes de cambiar de página, para que no se pierda
        let destinoSerie = "";
        try { const u = new URL(muestra.serie || ""); if (u.origin === ORIGEN) destinoSerie = u.href; } catch (e) {}
        if (destinoSerie && !mismaPagina(destinoSerie)) { c.innerHTML = ""; c.append(parrafo("Abriendo la página de la serie… el asistente continuará allí.")); location.assign(destinoSerie); }
        else pintarEsperandoSerie();
      }, "ok"));
      c.append(boton("Omitir (se usará la imagen que declare la web)", () => { delete sel.portada; delete sel.portadaSerie; delete muestra.portada; delete muestra.portadaSerie; pintarRevision(); }));
      c.append(boton("← Atrás", () => { delete sel.serie; delete muestra.serie; pedir("serie"); }), boton("Cancelar", cancelar));
    }

    function pintarEsperandoSerie() {
      modo = null; guardar("esperando"); c.innerHTML = "";
      c.append(parrafo("Abre la página de la serie", "i q"));
      c.append(parrafo("Ahora ve a la página de la serie de esta web, la que lista todos los capítulos: pulsa el nombre de la serie, usa el buscador de la web o el menú. El asistente seguirá allí. Cuando estés en ella, pulsa «Estoy en la página de la serie»."));
      c.append(boton("Estoy en la página de la serie", () => pedir("portadaSerie"), "ok"));
      c.append(boton("← Atrás", () => pintarDecision()), boton("Cancelar", cancelar));
    }

    function pintarRevision() {
      modo = null; guardar("revision"); c.innerHTML = "";
      c.append(parrafo("Último paso · Revisa y guarda", "i q"));
      const m = resumen();
      if (!muestra.portada && !muestra.portadaSerie) m.append(linea("Portada", "no indicada: se usará la imagen que declare la web, si existe"));
      if (!muestra.serie) m.append(linea("Enlace de la serie", "no indicado: se deducirá de la dirección del capítulo si se puede"));
      c.append(m);
      const l1 = document.createElement("label"); l1.textContent = "Nombre de la página (cómo saldrá en Opciones)";
      const nombre = document.createElement("input"); nombre.value = location.hostname.replace(/^www\./, "");
      const l3 = document.createElement("label"); l3.textContent = "¿En qué lista se registrarán las series de esta web?";
      const lista = document.createElement("select");
      const op0 = document.createElement("option"); op0.value = ""; op0.textContent = "La lista que tenga abierta en cada momento"; lista.append(op0);
      chrome.runtime.sendMessage({ type: "GET_LISTAS" }).then((r) => {
        for (const l of (r && r.listas) || []) { const o = document.createElement("option"); o.value = l.id; o.textContent = l.name + (l.activa ? " (abierta ahora)" : ""); lista.append(o); }
      }).catch(() => {});
      const h3 = parrafo("Elige una lista concreta (por ejemplo «Mangas») para que se guarden ahí aunque tengas otra abierta. Se puede cambiar luego en Opciones.", "h");
      const l2 = document.createElement("label"); l2.textContent = "Cómo reconoce la extensión que una página es un capítulo (avanzado)";
      const patron = document.createElement("input"); patron.value = patronDesdeRuta(rutaCapitulo);
      const estado = document.createElement("div"); estado.className = "m";
      const probar = () => { let ok = false; try { ok = new RegExp(patron.value).test(rutaCapitulo); } catch (e) {} estado.textContent = ok ? "✔ La página de capítulo donde empezaste se reconoce. Normalmente no hace falta tocar nada aquí." : "✖ No se reconoce la página de capítulo donde empezaste: corrige el patrón."; return ok; };
      patron.addEventListener("input", probar);
      probar();
      // Qué número de la dirección es el del capítulo (para el botón «Siguiente capítulo»)
      const lc = document.createElement("label"); lc.textContent = "¿Qué número de la dirección es el del capítulo?";
      const hc = parrafo("Pulsa el número que cambia de un capítulo al siguiente. Sirve para el botón ⏭ (siguiente capítulo).", "h");
      const urlBox = document.createElement("div"); urlBox.className = "u";
      const prev = document.createElement("div"); prev.className = "m";
      const verPrev = () => { const s = urlCapituloSiguiente(urlCapitulo, capRef); prev.textContent = capRef ? (s ? "Siguiente capítulo: " + s : "Con ese número no se puede calcular el siguiente.") : "La dirección no tiene números: el botón ⏭ no estará disponible."; };
      pintarUrlConNumeros(urlBox, urlCapitulo, capRef, (r) => { capRef = r; verPrev(); guardar("revision"); }, "n");
      verPrev();
      c.append(l1, nombre, l3, lista, h3, lc, hc, urlBox, prev, l2, patron, estado);
      c.append(boton("Guardar página fuente", async () => {
        if (!probar()) return;
        const r = await chrome.runtime.sendMessage({ type: "GUARDAR_FUENTE", receta: { nombre: nombre.value.trim() || location.hostname, origen: ORIGEN, patron: patron.value, listaId: lista.value, selectores: { titulo: sel.titulo, portada: sel.portada || "", portadaSerie: sel.portadaSerie || "", serie: sel.serie || "" }, capitulo: capRef || null, ejemplo: { titulo: muestra.titulo, ruta: rutaCapitulo, portada: muestra.portadaSerie || muestra.portada || "", hostPortada: hostDe(muestra.portadaSerie || muestra.portada) } } });
        if (!r || !r.ok) { estado.textContent = "No se pudo guardar: " + ((r && r.error) || "error"); return; }
        quitar();
        ultimaUrl = "";
        revisar(); // si esta página es un capítulo, ya cuenta como el primero
      }, "ok"));
      c.append(boton("← Atrás", () => pintarDecision()), boton("Cancelar", cancelar));
    }

    // --- selección con el ratón (solo cuando hay un paso de señalar en curso) ---
    const dentro = (n) => n === host || host.contains(n);
    function alMover(e) {
      if (!modo || dentro(e.target)) { if (resalte) resalte.style.display = "none"; return; }
      if (!resalte) {
        resalte = document.createElement("div");
        resalte.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #f97316;background:rgba(249,115,22,.18);border-radius:4px;";
        document.documentElement.append(resalte);
      }
      const r = e.target.getBoundingClientRect();
      resalte.style.cssText += `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
    }
    function aviso(t) { const m = c.querySelector(".av"); if (m) { m.textContent = t; m.style.color = "#fdba74"; } }
    function alPulsar(e) {
      if (!modo || dentro(e.target)) return; // sin paso de señalar, o clic en el panel: funciona con normalidad
      e.preventDefault();
      e.stopPropagation();
      if (e.type !== "click") return;
      const k = modo.clave;
      let el = e.target;
      if (modo.tipo === "imagen") {
        const img = el.closest("img") || el.querySelector("img") || el;
        if (!srcImagen(img)) { aviso("Ahí no hay ninguna imagen. Pulsa directamente sobre la imagen de portada (o «Omitir»)."); return; }
        el = img; muestra[k] = srcImagen(img);
      } else if (modo.tipo === "enlace") {
        const a = el.closest("a[href]");
        if (!a) { aviso("Eso no es un enlace. Pulsa un texto o imagen que, al pulsarlo normalmente, lleve a la página de la serie (o «Omitir»)."); return; }
        if (!absoluta(a.href)) { aviso("Ese enlace no lleva a una página web normal. Pulsa otro enlace (o «Omitir»)."); return; }
        el = a; muestra[k] = sinHash(absoluta(a.href));
      } else {
        if (!texto(el)) { aviso("Ese elemento no tiene texto. Pulsa el texto con el nombre de la serie."); return; }
        muestra[k] = texto(el);
      }
      sel[k] = selectorCss(el);
      modo.sig();
    }

    document.addEventListener("mousemove", alMover, true);
    ["click", "mousedown", "mouseup", "pointerdown"].forEach((ev) => document.addEventListener(ev, alPulsar, true));

    // Reanudar donde se quedó (p. ej. al llegar a la página de la serie) o empezar
    const pant = progreso && progreso.pantalla;
    if (pant === "esperando" || pant === "portadaSerie") { if (mismaPagina(muestra.serie)) pedir("portadaSerie"); else pintarEsperandoSerie(); }
    else if (pant === "revision") pintarRevision();
    else if (pant === "decision") pintarDecision();
    else if (pant && MODOS[pant]) pedir(pant);
    else pintarIntro();
  }

  // ---------- arranque ----------
  (async function () {
    const { asistenteFuente } = await chrome.storage.local.get("asistenteFuente");
    if (asistenteFuente && asistenteFuente.origen === ORIGEN && Date.now() - asistenteFuente.ts < 30 * 60 * 1000) {
      iniciarAsistente(asistenteFuente.progreso);
      return;
    }
    revisar();
    const reloj = setInterval(() => { // webs de una sola página: la dirección cambia sin recargar
      if (window.__av1tFuente !== yo || !vivo()) { clearInterval(reloj); return; } // otra copia tomó el relevo, o esta quedó huérfana
      revisar();
    }, 1000);
  })();
  window.__av1tFuenteTest = { patronDesdeRuta, selectorCss, slugify, extraer, esCapitulo, iniciarAsistente };
})();
