// home.js
// Se ejecuta en https://animeav1.com/* y, solo en la página de inicio, dibuja un
// símbolo (ojo) arriba a la derecha de la imagen de cada serie que tienes en estado
// «Viendo». La lista de series «Viendo» la mantiene background.js en
// chrome.storage.local ("indiceViendo"); aquí solo se lee, sin llamar a Google Sheets.

(function () {
  // --- Ajustes ------------------------------------------------------------------
  // Páginas donde se pintan los símbolos. Para verlos también en el catálogo:
  //   const PAGINAS = /^\/(?:catalogo\/?)?$/;
  const PAGINAS = /^\/?$/;
  // Solo se marcan portadas y miniaturas de episodios (no avatares, logos ni el
  // fondo grande del carrusel superior).
  const IMAGEN_VALIDA = /cdn\.animeav1\.com\/(?:covers|thumbnails)\//i;
  // Posición y tamaño del símbolo
  const TAM = 28; // px
  const MARGEN = 6; // px, desde la esquina superior derecha
  const COLOR = "#f97316"; // mismo naranja que «Viendo» en el popup
  const COLOR_NUEVO = "#22c55e"; // capítulo(s) nuevo(s) que aún no has visto

  let slugsViendo = new Set();
  let ultimos = {}; // slug -> último capítulo visto
  const marcas = new Set(); // hosts de símbolos que hemos insertado

  // --- Datos ----------------------------------------------------------------------
  function cargarIndice(indice) {
    slugsViendo = new Set(indice && Array.isArray(indice.slugs) ? indice.slugs : []);
    ultimos = indice && indice.ultimos && typeof indice.ultimos === "object" ? indice.ultimos : {};
    programar();
  }

  chrome.storage.local.get("indiceViendo").then(({ indiceViendo }) => cargarIndice(indiceViendo)).catch(() => {});
  chrome.storage.onChanged.addListener((cambios, area) => {
    if (area === "local" && cambios.indiceViendo) cargarIndice(cambios.indiceViendo.newValue);
  });
  // Pide a background que actualice el índice si tiene más de unos minutos
  // (por si cambiaste estados a mano en la hoja). Si falla, se usa el guardado.
  try {
    chrome.runtime.sendMessage({ type: "REFRESCAR_VIENDO" }).catch(() => {});
  } catch (e) {}

  // --- Detección de series en la página --------------------------------------------
  // { slug, ep } de un enlace a una serie (ep = 0 si es el enlace de la serie, no de un episodio)
  function infoDeEnlace(a) {
    let u;
    try { u = new URL(a.href, location.href); } catch (e) { return null; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.hostname.replace(/^www\./, "") !== "animeav1.com") return null;
    const m = u.pathname.match(/^\/media\/([^/]+)(?:\/(\d+))?\/?$/);
    return m ? { slug: m[1].toLowerCase(), ep: m[2] ? parseInt(m[2], 10) : 0 } : null;
  }

  function origenImagen(img) {
    return [img.currentSrc, img.src, img.getAttribute("data-src"), img.getAttribute("srcset")].filter(Boolean).join(" ");
  }

  // Sube desde la imagen hasta encontrar el enlace(s) de su tarjeta. Si en algún
  // nivel hay enlaces a series distintas, ya estamos en el contenedor de la rejilla.
  function infoDeImagen(img) {
    const propio = img.closest("a[href]");
    if (propio) { const i = infoDeEnlace(propio); if (i) return i; }
    let nodo = img.parentElement;
    for (let n = 0; n < 6 && nodo && nodo !== document.body; n++, nodo = nodo.parentElement) {
      const porSerie = new Map();
      nodo.querySelectorAll('a[href*="/media/"]').forEach((a) => {
        const i = infoDeEnlace(a);
        if (i) porSerie.set(i.slug, Math.max(porSerie.get(i.slug) || 0, i.ep));
      });
      if (porSerie.size === 1) { const [slug, ep] = [...porSerie][0]; return { slug, ep }; }
      if (porSerie.size > 1) return null;
    }
    return null;
  }

  // --- Símbolo ------------------------------------------------------------------------
  function crearMarca(img, slug, nuevos, proximo) {
    let contenedor = img.parentElement;
    if (contenedor && contenedor.tagName === "PICTURE") contenedor = contenedor.parentElement;
    if (!contenedor) return null;

    const host = document.createElement("div");
    host.dataset.av1tViendo = slug;
    host.dataset.av1tNuevos = String(nuevos);
    host.dataset.av1tProximo = String(proximo);
    host.style.cssText =
      `all:initial;position:absolute;top:${MARGEN}px;right:${MARGEN}px;z-index:30;` +
      `width:${TAM}px;height:${TAM}px;pointer-events:${nuevos > 0 ? "auto" : "none"};`;
    const root = host.attachShadow({ mode: "closed" });

    const NS = "http://www.w3.org/2000/svg";
    const caja = document.createElement("div");
    caja.style.cssText =
      `width:${TAM}px;height:${TAM}px;box-sizing:border-box;border-radius:50%;background:${nuevos > 0 ? COLOR_NUEVO : COLOR};` +
      "border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;";
    caja.setAttribute("role", "img");
    caja.setAttribute("aria-label", nuevos > 0 ? `${nuevos} capítulo(s) nuevo(s)` : "Viendo");
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(Math.round(TAM * 0.6)));
    svg.setAttribute("height", String(Math.round(TAM * 0.6)));
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "#fff");
    svg.setAttribute("stroke-width", "2.4");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const ojo = document.createElementNS(NS, "path");
    ojo.setAttribute("d", "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z");
    const pupila = document.createElementNS(NS, "circle");
    pupila.setAttribute("cx", "12");
    pupila.setAttribute("cy", "12");
    pupila.setAttribute("r", "3");
    svg.append(ojo, pupila);
    if (nuevos > 0) { // capítulos que aún no has visto: «+N» en verde
      caja.textContent = `+${Math.min(nuevos, 9)}${nuevos > 9 ? "+" : ""}`;
      caja.style.cssText += "font:700 12px/1 system-ui,sans-serif;color:#fff;cursor:pointer;";
      caja.title = `Ir al capítulo ${proximo}`;
      // Al pulsar el «+N» se abre el capítulo que toca ver (el siguiente al último registrado),
      // en vez del enlace de la tarjeta (que lleva al último publicado).
      if (!/^[a-z0-9-]+$/i.test(slug) || !Number.isInteger(proximo) || proximo < 1) return null;
      const destino = `${location.origin}/media/${slug}/${proximo}`;
      host.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.ctrlKey || e.metaKey) window.open(destino, "_blank", "noopener");
        else location.assign(destino); // carga completa: así content.js registra el capítulo
      });
      host.addEventListener("auxclick", (e) => {
        if (e.button !== 1) return;
        e.preventDefault();
        e.stopPropagation();
        window.open(destino, "_blank", "noopener");
      });
    } else {
      caja.append(svg);
    }
    root.append(caja);

    // El símbolo se coloca respecto al contenedor de la imagen: tiene que estar posicionado.
    if (getComputedStyle(contenedor).position === "static") {
      contenedor.style.position = "relative";
      host._restaurarPosicion = contenedor;
    }
    host._img = img;
    contenedor.append(host);
    return host;
  }

  function quitarMarca(host) {
    if (host._restaurarPosicion) host._restaurarPosicion.style.position = "";
    host.remove();
    marcas.delete(host);
  }

  // --- Aplicar -----------------------------------------------------------------------
  function aplicar() {
    if (!PAGINAS.test(location.pathname)) {
      [...marcas].forEach(quitarMarca);
      return;
    }

    // 1) Qué imágenes deben llevar símbolo ahora
    const deseadas = new Map(); // img -> { slug, nuevos }
    if (slugsViendo.size) {
      document.querySelectorAll("img").forEach((img) => {
        if (!IMAGEN_VALIDA.test(origenImagen(img))) return;
        const info = infoDeImagen(img);
        if (!info || !slugsViendo.has(info.slug)) return;
        const visto = ultimos[info.slug];
        const nuevos = info.ep && Number.isFinite(visto) && info.ep > visto ? info.ep - visto : 0;
        deseadas.set(img, { slug: info.slug, nuevos, proximo: nuevos ? visto + 1 : 0 });
      });
    }

    // 2) Quitar los que ya no corresponden
    const yaMarcadas = new Set();
    [...marcas].forEach((host) => {
      const d = deseadas.get(host._img);
      const ok = host.isConnected && host._img.isConnected && d && d.slug === host.dataset.av1tViendo && String(d.nuevos) === host.dataset.av1tNuevos && String(d.proximo) === host.dataset.av1tProximo;
      if (ok) yaMarcadas.add(host._img);
      else quitarMarca(host);
    });

    // 3) Añadir los que faltan
    deseadas.forEach(({ slug, nuevos, proximo }, img) => {
      if (yaMarcadas.has(img)) return;
      const host = crearMarca(img, slug, nuevos, proximo);
      if (host) marcas.add(host);
    });
  }

  // La web carga contenido y cambia de página sin recargar: se reaplica (con un pequeño
  // retardo para agrupar cambios) cada vez que cambia el DOM.
  let temporizador = null;
  function programar() {
    clearTimeout(temporizador);
    temporizador = setTimeout(aplicar, 120);
  }

  new MutationObserver((muts) => {
    // Ignora los cambios que hemos provocado nosotros mismos
    const ajenos = muts.some((m) => m.type === "attributes" || ![...m.addedNodes, ...m.removedNodes].every((n) => n.nodeType === 1 && n.dataset && "av1tViendo" in n.dataset));
    if (ajenos) programar();
  }).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["src", "srcset", "data-src"],
  });

  programar();
})();
