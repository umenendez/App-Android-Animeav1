// Salvaguarda de arranque: si pasados 20 s la app sigue en «Cargando tu
// lista…» sin lista, sin error y sin bienvenida (promesa de arranque colgada,
// error JS al inicio, archivos mezclados por la caché…), se ofrece una salida
// visible con reintento en vez de un spinner eterno. No toca ningún dato.
(function () {
  setTimeout(() => {
    try {
      const cargando = document.getElementById("cargando");
      if (!cargando || cargando.hidden) return;
      const lista = document.getElementById("lista");
      const error = document.getElementById("error");
      const bienvenida = document.getElementById("bienvenida");
      if ((lista && lista.children.length) || (error && !error.hidden) || (bienvenida && !bienvenida.hidden)) return;
      cargando.innerHTML = "";
      const texto = document.createElement("p");
      texto.textContent = "La lista está tardando demasiado en cargar. Puede ser la sesión de Google o la conexión; tus datos guardados no se han tocado.";
      const reintentar = document.createElement("button");
      reintentar.className = "btn";
      reintentar.type = "button";
      reintentar.textContent = "Reintentar";
      reintentar.addEventListener("click", () => location.reload());
      const seguir = document.createElement("button");
      seguir.className = "btn";
      seguir.type = "button";
      seguir.textContent = "Seguir esperando";
      seguir.addEventListener("click", () => { cargando.innerHTML = '<div class="spinner"></div>Cargando tu lista…'; });
      cargando.append(texto, reintentar, document.createTextNode(" "), seguir);
    } catch (e) {}
  }, 20000);
})();

// Registro del service worker con aviso de versión nueva.
// register-sw.js no muestra nada por sí mismo: avisa por evento
// («animeav1:nueva-version») y popup.js lo enseña como toast no intrusivo.
(function () {
  if (!("serviceWorker" in navigator)) return;
  let habiaControlador = !!navigator.serviceWorker.controller;
  let avisado = false;
  function avisarNuevaVersion() {
    if (avisado) return;
    avisado = true;
    try { window.dispatchEvent(new CustomEvent("animeav1:nueva-version")); } catch (e) {}
  }
  // El nuevo SW toma el control (skipWaiting + clients.claim): si ya había uno
  // controlando, la página sigue con el código anterior hasta recargar.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!habiaControlador) { habiaControlador = true; return; } // primera instalación: nada que avisar
    avisarNuevaVersion();
  });
  window.addEventListener("load", async () => {
    let registro;
    try {
      registro = await navigator.serviceWorker.register("./sw.js");
    } catch (e) {
      console.error("[AnimeAV1 Tracker] No se pudo registrar el service worker:", e);
      return;
    }
    registro.addEventListener("updatefound", () => {
      const nuevo = registro.installing;
      if (!nuevo) return;
      nuevo.addEventListener("statechange", () => {
        if (nuevo.state === "installed" && navigator.serviceWorker.controller) avisarNuevaVersion();
      });
    });
    // Comprobación suave de actualizaciones: al volver a la app y cada hora.
    const revisar = () => { registro.update().catch(() => {}); };
    setInterval(revisar, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") revisar();
    });
  });
})();
