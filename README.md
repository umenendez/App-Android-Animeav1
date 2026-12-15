# AnimeAV1 Tracker — extensión de Chrome

Extensión (Manifest V3) para registrar y gestionar la lista de anime desde
AnimeAV1 y páginas fuente (beta): listas en Google Sheets, listas locales en
el dispositivo y listas en la nube sincronizadas con el Worker. Es el cliente
de escritorio del proyecto; la PWA cubre el móvil y comparten protocolo.

- `background.js`: service worker (Sheets, nube, fuentes, avisos).
- `popup.html` / `popup.js`: ventana de la lista.
- `content.js` / `visto.js` / `home.js`: registro automático y marcas en
  AnimeAV1. `fuente.js`: registro y asistente en páginas fuente beta.
  `ui-pregunta.js`: tarjeta «¿Es la misma serie?» compartida.
- `CAMBIOS.md`: historial de versiones.

La extensión **no usa Web Push**: los avisos de capítulos nuevos son
notificaciones locales de Chrome generadas por el service worker, así que el
`secretoDispositivo` del protocolo push no le aplica.

## Cargar sin empaquetar (desarrollo / prueba)

1. Abre `chrome://extensions` y activa el **modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y elige esta carpeta (`extension/`).
3. La `key` del manifest fija el id de la extensión: no la cambies, o Chrome
   la tratará como otra extensión y los datos de `chrome.storage.local`
   (listas locales, fuentes, sesión) no se verán.
4. Tras editar código, pulsa el botón de recargar en `chrome://extensions`.
   Las pestañas de AnimeAV1/fuentes ya abiertas conservan el script de
   contenido viejo hasta recargarlas; recarga también esas pestañas.

## Probar a mano

- **Listas**: abre el popup con una lista de Sheets, una local y una de nube;
  cambia nota/estado/géneros y comprueba que se guarda y que el scroll y el
  foco se mantienen tras repintar. Busca con el buscador (debounce), limpia
  con Escape y cierra paneles con Escape.
- **URL inválida**: en una lista local, edita una serie y pon como enlace o
  portada algo como `javascript:alert(1)`. El título no debe enlazar, la
  portada muestra «Sin portada» y el dato sigue visible en el modo edición
  para corregirlo; al poner una URL https vuelve a enlazar.
- **Conflicto de nube** (Worker nuevo): edita la misma serie en dos clientes
  con marcas de tiempo cruzadas. El cambio perdedor no debe reenviarse en
  bucle, el popup avisa y la versión ganadora queda en pantalla; la perdedora
  queda guardada en los metadatos `d.nube.conflictos` de la lista.
- **Rol lectura**: con un cambio local pendiente y un cambio remoto saltado,
  pasa el rol a lectura desde otro cliente; al sincronizar se aplica el
  remoto y tu versión queda en `conflictos`.
- **Worker viejo**: sin `resultados` en la respuesta, el envío se comporta
  como antes (todo aplicado).
- **Fila movida en Sheets**: con el popup abierto, mueve/borra filas en la
  hoja y edita una serie: debe avisar «la fila ya no es esa serie» sin
  escribir en otra fila.
- **Datos corruptos**: en la consola del service worker, rompe una clave
  (p. ej. `datosLista:<id>` a un valor que no sea el esperado) y abre el
  popup: debe avisar y dejar copia en `<clave>:corrupto` sin vaciar la lista.
- **Fuentes beta**: añade una página fuente, reproduce un capítulo y
  comprueba el registro automático, la pregunta de secuela y que el botón de
  siguiente capítulo usa los enlaces vistos en la página.
- **Avisos**: con una lista «Viendo» de AnimeAV1, fuerza la comprobación de
  capítulos nuevos y comprueba la notificación local y su clic.

## Permisos

Sin cambios en 1.31.0: reducirlos sin un flujo de solicitud en la interfaz
rompería flujos conocidos (fuentes beta, avisos, portadas con Referer).

| Permiso | Para qué |
|---|---|
| `storage` | Listas, datos locales/nube, fuentes, sesión, ajustes, índice «Viendo», respaldos `:corrupto`. |
| `identity` | OAuth de Google Sheets y login de la nube. |
| `notifications` | Avisos locales de capítulos nuevos. |
| `scripting` | Registrar/inyectar `fuente.js` en las webs beta que añades. |
| `declarativeNetRequest` | Poner el Referer correcto al cargar portadas de fuentes que lo exigen. |
| `alarms` | Reintento de sincronización y comprobación periódica de capítulos. |

`host_permissions` fijos: AnimeAV1 y su CDN (registro, marcas y portadas),
`*.animeflv.net` (migración y portadas de series que aún apuntan allí),
`sheets.googleapis.com` (API de Sheets) y el Worker de la nube. Sin ellos,
los scripts de contenido y las llamadas del service worker no funcionarían.

`optional_host_permissions` (`https://*/*`, `http://*/*`) no se conceden de
golpe: la extensión pide el origen concreto al añadir una fuente beta o al
necesitar descargar portadas de un servidor de imágenes.

Candidatos a opcionales en el futuro, solo con su flujo de solicitud y
pruebas: `*.animeflv.net` (pedirlo al iniciar la migración), y
`notifications`/`alarms`/`declarativeNetRequest` (pedirlos al activar avisos
o fuentes). Moverlos sin ese flujo degradaría funciones existentes.

## Datos y vuelta atrás

- Los datos viven en `chrome.storage.local` (listas, `datosLista:<id>`,
  `fuentes`, sesión, ajustes) y en `localStorage` del popup (preferencias y
  cachés). Actualizar la carpeta no los toca.
- Los metadatos nuevos de sincronización (`nube.conflictos`,
  `nube.remotosSaltados`) son aditivos: una versión anterior los ignora. Si
  vuelves atrás, los conflictos guardados dejan de mostrarse pero no se
  pierden; al volver a 1.31.0 siguen ahí.
- Vuelta atrás: recarga la carpeta de la versión anterior con **Cargar
  descomprimida** (misma `key`, mismo id) y recarga las pestañas abiertas.
  No borres los datos de la extensión salvo que quieras empezar de cero.
- Las copias `<clave>:corrupto` quedan para recuperación manual; bórralas
  cuando el dato esté reparado.

## Pendientes

- **ID estable en Sheets**: columna oculta con un id por serie para escribir
  sin depender de la fila. Hoy se verifica la identidad de la fila antes de
  escribir (ver `CAMBIOS.md`), pero queda la ventana entre comprobar y
  escribir, y los escritores internos siguen yendo por fila.
- **Pantalla de conflictos**: hoy se avisa y la versión perdedora queda en
  `d.nube.conflictos`, pero no hay interfaz para revisarla o restaurarla.
  Una edición local pendiente sin versión remota al pasar a lectura queda
  local sin aplicar (no hay remoto con el que resolverla).
- **Permisos opcionales** con flujo de solicitud (arriba).
- **CSP explícita** en el manifest: MV3 ya impone una por defecto; añadir
  una propia exige probar fetch e imágenes de fuentes beta antes.
- **Tests automatizados** en el repo para la sincronización (ack, conflictos,
  remotos saltados, rol lectura) y datos corruptos; en 1.31.0 se verificó
  con un harness local con `chrome.storage`/`fetch` simulados, sin contactar
  servicios reales.
