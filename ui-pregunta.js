// ui-pregunta.js — tarjeta «¿Es la misma serie?» (copia de la de content.js) para las páginas fuente.
// --- Aviso "¿Es la misma serie?" -----------------------------------------------
// Tarjeta flotante dentro de la página (Shadow DOM, para que el CSS del sitio no
// la afecte). Devuelve { decision: "misma", candidato } | { decision: "otra" } | null.
function mostrarPregunta({ nuevaFila, candidatos }) {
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
