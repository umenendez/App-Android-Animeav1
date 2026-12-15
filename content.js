// content.js
// Se ejecuta en https://animeav1.com/media/*
// Detecta cuando el usuario abre un EPISODIO (ej: /media/one-piece/12),
// lo que interpretamos como "empezar a ver" ese anime.

(function () {
  const vivo = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const V = window.__av1tVisto; // visto.js: cuándo cuenta un capítulo como visto

  // Es una web de una sola página: al pasar de un capítulo al siguiente la dirección cambia sin recargar,
  // así que se vigila la dirección (y cada capítulo cancela las esperas del anterior).
  let rutaActual = null, ciclo = 0;
  function revisar() {
    const path = location.pathname.replace(/\/+$/, ""); // sin barra final
    if (path === rutaActual) return;
    rutaActual = path;
    const mio = ++ciclo;
    const match = path.match(/^\/media\/([^/]+)\/(\d+)$/);
    if (!match) return; // no es una página de episodio, no hacemos nada
    procesar(match[1], location.origin + path, parseInt(match[2], 10), () => ciclo === mio && vivo())
      .catch((e) => console.error("[AnimeAV1 Tracker] Error:", e));
  }
  revisar();
  const reloj = setInterval(() => { if (!vivo()) { clearInterval(reloj); return; } revisar(); }, 1000);

  async function procesar(slug, episodeUrl, ep, vigente) {
    // Ajuste «Cuándo se registra»: al abrir (siempre fue así) o al terminar de verlo
    let visto = false;
    if (V && (await V.modo()) === "terminar") {
      visto = await V.esperarVisto(() => !vigente());
      if (!visto) return; // cambió de capítulo o cerró antes de verlo: no se registra
    }

    // Siempre avisamos al background, que es quien decide qué hacer
    // según el estado actual de la hoja (no nos fiamos de un registro
    // local, porque el usuario puede haber cambiado el estado a mano).
    // Si la serie parece otra temporada de una ya registrada, el background
    // devuelve una "pregunta" y la mostramos aquí, en la propia página.
    const info = await extraerInfoAnime(slug);
    const res = await chrome.runtime.sendMessage({ type: "EPISODIO_DETECTADO", slug, episodeUrl, ...info });
    if (res && res.pregunta) {
      const r = await mostrarPregunta(res.pregunta);
      if (!r) return; // cerró el aviso sin contestar: se volverá a preguntar la próxima vez
      await chrome.runtime.sendMessage({
        type: "RESOLVER_SECUELA",
        decision: r.decision,
        slug: res.pregunta.slug,
        existingUrl: r.candidato?.url || "",
        existingTitle: r.candidato?.title || "",
        nuevaFila: res.pregunta.nuevaFila,
      });
    }
    await comprobarFinal(slug, ep, vigente, visto);
  }

  // Si este es el último capítulo publicado y la serie ya ha terminado, propone pasarla a «Visto».
  // La pregunta sale cuando el capítulo cuenta como visto (no nada más abrirlo).
  async function comprobarFinal(slug, ep, vigente, yaVisto) {
    const f = await chrome.runtime.sendMessage({ type: "COMPROBAR_FINAL", slug, ep }).catch(() => null);
    if (!f || !f.ok || !f.proponer) return;
    if (!yaVisto) {
      const ok = V ? await V.esperarVisto(() => !vigente()) : false;
      if (!ok) return;
    }
    const r = await mostrarFinal(f);
    if (r === "si") {
      const m = await chrome.runtime.sendMessage({ type: "MARCAR_VISTO", slug }).catch(() => null);
      mostrarAviso(m && m.ok && m.marcada ? `«${f.title}» marcada como Visto ✔` : "No se pudo marcar como Visto. Hazlo desde la lista.");
    } else if (r === "no") {
      await chrome.runtime.sendMessage({ type: "DESCARTAR_FINAL", slug, ep }).catch(() => {});
    }
  }
})();

async function extraerInfoAnime(slug) {
  const mainUrl = `https://animeav1.com/media/${slug}`;
  const res = await fetch(mainUrl);
  const html = await res.text();
  const doc = new DOMParser().parseFromString(html, "text/html");

  // Título
  const title = (doc.querySelector("h1")?.textContent || slug).trim();

  // Puntuación (aparece como "8.73" seguido de "MAL RATING")
  const bodyText = doc.body.innerText || "";
  const scoreMatch = bodyText.match(/(\d+(?:[.,]\d+)?)\s*\n*\s*MAL RATING/i);
  const score = scoreMatch ? parseFloat(scoreMatch[1].replace(",", ".")).toFixed(1) : "";

  // Descripción: tomamos los párrafos largos de la sinopsis
  // (después de los géneros y antes de la puntuación/tráiler) y los
  // dejamos como texto seguido, sin saltos de línea ni dobles espacios.
  const paragraphs = Array.from(doc.querySelectorAll("p"))
    .map((p) => p.textContent.replace(/\s+/g, " ").trim())
    .filter(
      (t) =>
        t.length > 60 &&
        !/derechos|copyright|términos|política de privacidad/i.test(t)
    );
  const description = paragraphs.slice(0, 2).join(" ").replace(/\s+/g, " ").trim();

  // Portada (póster junto a la sinopsis): cdn.animeav1.com/covers/<id>.jpg
  const coverMatch = html.match(/cdn\.animeav1\.com\/covers\/\d+\.jpg/i);
  const cover = coverMatch ? `https://${coverMatch[0]}` : "";

  return { title, url: mainUrl, score, description, cover };
}

// --- Aviso "¿Es la misma serie?" -----------------------------------------------
// Tarjeta flotante dentro de la página (Shadow DOM, para que el CSS del sitio no
// la afecte). Devuelve { decision: "misma", candidato } | { decision: "otra" } | null.
function mostrarPregunta({ nuevaFila, candidatos }) {
  candidatos = Array.isArray(candidatos) ? candidatos : [];
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });

    const estilo = document.createElement("style");
    estilo.textContent = `
      .card{font:14px/1.4 system-ui,sans-serif;width:340px;box-sizing:border-box;padding:14px;border-radius:12px;
        background:#1b1d26;color:#eceef4;border:1px solid #333847;box-shadow:0 8px 28px rgba(0,0,0,.5)}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
      h3{margin:0 0 6px;font-size:15px}
      p{margin:0 0 10px;color:#b9bdcc}
      b{color:#eceef4}
      button{font:inherit;cursor:pointer;width:100%;margin-top:6px;padding:8px 10px;border-radius:8px;
        border:1px solid #3d4356;background:#262a37;color:#eceef4;text-align:left}
      button:hover{background:#30354a}
      .otra{background:#3b5bdb;border-color:#3b5bdb;text-align:center}
      .otra:hover{background:#4c6ef5}
      .x{width:auto;margin:0;padding:0 6px;border:0;background:none;color:#8b90a3;font-size:18px}
      .actual{display:flex;gap:10px;align-items:center;margin-bottom:10px}
      .actual p{margin:0}
      .portada{width:96px;height:136px;flex:none;object-fit:cover;border-radius:8px;background:#262a37}
      .opcion{display:flex;gap:12px;align-items:center;padding:8px}
      .opcion span{flex:1}
    `;

    const card = document.createElement("div");
    card.className = "card";

    const top = document.createElement("div");
    top.className = "top";
    const h = document.createElement("h3");
    h.textContent = "¿Es la misma serie?";
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "×";
    x.title = "Cerrar sin responder";
    x.setAttribute("aria-label", "Cerrar sin responder");
    top.append(h, x);

    const portada = (url) => {
      // Solo http/https: una portada guardada con otro esquema no se carga
      let segura = "";
      try { const u = new URL(String(url || "")); if (u.protocol === "http:" || u.protocol === "https:") segura = u.href; } catch (e) {}
      if (!segura) return null;
      const img = document.createElement("img");
      img.className = "portada";
      img.src = segura;
      img.alt = "";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => img.remove());
      return img;
    };

    const actual = document.createElement("div");
    actual.className = "actual";
    const p = document.createElement("p");
    p.append("Estás viendo ");
    const bn = document.createElement("b");
    bn.textContent = nuevaFila.title;
    p.append(bn, candidatos.length > 1 ? ". ¿Es alguna de estas, que ya tienes en tu lista?" : ". ¿Es la misma que esta, que ya tienes en tu lista?");
    actual.append(p);
    card.append(top, actual);

    const cerrar = (valor) => {
      document.removeEventListener("keydown", onKey, true);
      host.remove();
      resolve(valor);
    };
    const onKey = (e) => { if (e.key === "Escape") cerrar(null); };

    for (const c of candidatos) {
      const b = document.createElement("button");
      b.className = "opcion";
      const img = portada(c.cover);
      if (img) b.append(img);
      const txt = document.createElement("span");
      txt.textContent = `Sí, es «${c.title}»`;
      b.append(txt);
      b.addEventListener("click", () => cerrar({ decision: "misma", candidato: c }));
      card.append(b);
    }
    const otra = document.createElement("button");
    otra.className = "otra";
    otra.textContent = "No, es otra serie (registrar aparte)";
    otra.addEventListener("click", () => cerrar({ decision: "otra" }));
    card.append(otra);

    x.addEventListener("click", () => cerrar(null));
    document.addEventListener("keydown", onKey, true);
    root.append(estilo, card);
    document.documentElement.append(host);
  });
}

// --- Aviso «Has terminado la serie» --------------------------------------------------------
// Devuelve "si" | "no" | null (cerró sin contestar: se volverá a preguntar).
function mostrarFinal({ title, ep }) {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    const estilo = document.createElement("style");
    estilo.textContent = `
      .card{font:14px/1.4 system-ui,sans-serif;width:340px;box-sizing:border-box;padding:14px;border-radius:12px;
        background:#1b1d26;color:#eceef4;border:1px solid #333847;box-shadow:0 8px 28px rgba(0,0,0,.5)}
      .top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
      h3{margin:0 0 6px;font-size:15px}
      p{margin:0 0 10px;color:#b9bdcc}
      b{color:#eceef4}
      button{font:inherit;cursor:pointer;width:100%;margin-top:6px;padding:8px 10px;border-radius:8px;
        border:1px solid #3d4356;background:#262a37;color:#eceef4;text-align:center}
      button:hover{background:#30354a}
      .si{background:#3b5bdb;border-color:#3b5bdb}
      .si:hover{background:#4c6ef5}
      .x{width:auto;margin:0;padding:0 6px;border:0;background:none;color:#8b90a3;font-size:18px}
    `;
    const card = document.createElement("div");
    card.className = "card";
    const top = document.createElement("div");
    top.className = "top";
    const h = document.createElement("h3");
    h.textContent = "¿Has terminado la serie?";
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "×";
    x.title = "Cerrar sin responder";
    x.setAttribute("aria-label", "Cerrar sin responder");
    top.append(h, x);
    const p = document.createElement("p");
    p.append("Has llegado al último capítulo publicado (", String(ep), ") de ");
    const b = document.createElement("b");
    b.textContent = title;
    p.append(b, " y la serie ya ha terminado. ¿La marcas como «Visto»?");
    const si = document.createElement("button");
    si.className = "si";
    si.textContent = "Sí, marcar como Visto";
    const no = document.createElement("button");
    no.textContent = "Ahora no";
    const cerrar = (valor) => {
      document.removeEventListener("keydown", onKey, true);
      host.remove();
      resolve(valor);
    };
    const onKey = (e) => { if (e.key === "Escape") cerrar(null); };
    si.addEventListener("click", () => cerrar("si"));
    no.addEventListener("click", () => cerrar("no"));
    x.addEventListener("click", () => cerrar(null));
    document.addEventListener("keydown", onKey, true);
    card.append(top, p, si, no);
    root.append(estilo, card);
    document.documentElement.append(host);
  });
}

// Mensaje breve que desaparece solo
function mostrarAviso(texto) {
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const d = document.createElement("div");
  d.textContent = texto;
  d.style.cssText = "font:14px/1.4 system-ui,sans-serif;max-width:320px;padding:10px 14px;border-radius:10px;background:#1b1d26;color:#eceef4;border:1px solid #333847;box-shadow:0 8px 28px rgba(0,0,0,.5)";
  root.append(d);
  document.documentElement.append(host);
  setTimeout(() => host.remove(), 3500);
}
