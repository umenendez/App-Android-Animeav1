// visto.js — ayudante compartido de los scripts de contenido (animeav1.com y páginas fuente).
// Decide cuándo un capítulo cuenta como «visto»:
//   · si la página tiene un <video> que se puede leer: al llegar al 80 % (o al terminar);
//   · si el reproductor está en otro dominio (iframe) y no se puede leer: tras 15 minutos con la pestaña visible.
// También lee el ajuste «Cuándo se registra un capítulo» (Opciones > Registro de capítulos).
(function () {
  if (window.__av1tVisto && window.__av1tVisto.vivo && window.__av1tVisto.vivo()) return;
  const vivo = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };

  const UMBRAL = 0.8;        // fracción del vídeo que cuenta como visto
  const MIN_RESPALDO = 15;   // minutos con la pestaña visible si no se puede leer el vídeo
  const MIN_DURACION = 120;  // segundos: vídeos más cortos (anuncios, avances) no cuentan

  // "abrir" (por defecto, como siempre) o "terminar"
  async function modo() {
    try {
      const { registroCapitulo } = await chrome.storage.local.get("registroCapitulo");
      return registroCapitulo === "terminar" ? "terminar" : "abrir";
    } catch (e) { return "abrir"; }
  }

  // Devuelve una promesa: true cuando el capítulo cuenta como visto; false si se cancela
  // (cancelado() devuelve true, p. ej. porque se cambió de capítulo) o la extensión se recargó.
  function esperarVisto(cancelado = () => false) {
    return new Promise((resolve) => {
      let fin = false, hayVideo = false, visibleMs = 0, tmrBuscar = null;
      const vistos = new WeakSet();
      const terminar = (valor) => {
        if (fin) return;
        fin = true;
        clearInterval(reloj);
        clearTimeout(tmrBuscar);
        obs.disconnect();
        resolve(valor);
      };
      const mirar = (video) => {
        if (vistos.has(video)) return;
        vistos.add(video);
        const comprobar = () => {
          const d = video.duration;
          if (!Number.isFinite(d) || d < MIN_DURACION) return;
          hayVideo = true;
          if (video.currentTime / d >= UMBRAL) terminar(true);
        };
        ["timeupdate", "ended", "loadedmetadata", "durationchange"].forEach((ev) => video.addEventListener(ev, comprobar));
        comprobar();
      };
      const buscar = () => document.querySelectorAll("video").forEach(mirar);
      const buscarAgrupado = () => { // las webs SPA mutan sin parar: no escanear en cada mutación
        if (tmrBuscar) return;
        tmrBuscar = setTimeout(() => { tmrBuscar = null; if (!fin) buscar(); }, 400);
      };
      const obs = new MutationObserver(buscarAgrupado);
      obs.observe(document.documentElement, { childList: true, subtree: true });
      buscar();
      const reloj = setInterval(() => {
        if (cancelado() || !vivo()) return terminar(false);
        if (document.visibilityState === "visible") visibleMs += 1000;
        if (!hayVideo && visibleMs >= MIN_RESPALDO * 60000) terminar(true);
      }, 1000);
    });
  }

  window.__av1tVisto = { modo, esperarVisto, vivo };
})();
