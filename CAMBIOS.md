# Cambios de la extensión

## 1.31.0 — 15 de diciembre de 2026

Equivalente en la extensión a las correcciones de la PWA (seguridad de URLs,
sincronización sin pérdida silenciosa, datos locales y rendimiento/UX). No se
ha desplegado nada ni se ha contactado con servicios reales al preparar esta
versión; el Worker y el esquema se actualizan por separado.

### URLs seguras

- Solo se enlazan o cargan URLs `http:`/`https:`: título, último capítulo,
  siguiente capítulo, portada (tarjeta, grupo, comparación, posicionador),
  enlace público y navegación desde páginas fuente. Un dato guardado con otro
  esquema (`javascript:`, `data:`, `file:`…) no se enlaza ni se descarga, pero
  **no se borra**: sigue en la lista y visible en el modo edición para
  corregirlo. En Sheets, una portada no segura se guarda como texto, sin
  fórmula; un enlace de título no seguro se rechaza con error visible porque
  en la hoja solo puede vivir como hyperlink.
- La fórmula `IMAGE` de Sheets va escapada (comillas duplicadas) en **todas**
  las rutas de escritura de `background.js` (antes varias no escapaban), y la
  lectura de la fórmula entiende las comillas duplicadas.
- Los scripts de contenido filtran esquemas al extraer portadas/enlaces; la
  portada de la página de la serie solo se descarga si es del mismo sitio, y
  el asistente de fuentes solo navega dentro del mismo origen.

### Sincronización con la nube (protocolo nuevo del Worker)

- El envío lee el ack por cambio: `resultados: [{id, aplicado}]` y
  `conflictos`. Con un Worker viejo (sin `resultados`) se asume aplicado,
  como hasta ahora.
- Si un cambio no se aplica (`aplicado: false`, había una versión más
  reciente), la versión perdedora se guarda en `d.nube.conflictos[sid]` con
  lo que se envió y la versión del servidor si viene; se marca resuelta para
  no reenviarla en bucle, el cursor `n.desde` se pone a 0 y se trae la
  ganadora en la misma sincronización. El popup avisa del conflicto.
- Al traer, los cambios remotos que se saltan por un cambio local pendiente
  más reciente se guardan en `d.nube.remotosSaltados` antes de avanzar el
  cursor (antes podían no volver a pedirse). Si el rol pasa a lectura se
  aplican esos saltados y la versión local perdedora queda en `conflictos`.
- Compatible con metadatos viejos (sin `conflictos`/`remotosSaltados`) y con
  `chrome.storage.local`. La extensión no usa Web Push (solo notificaciones
  locales de Chrome), así que `secretoDispositivo` no le aplica.

### Datos locales corruptos y cuota

- Si los datos de una lista local/nube, la lista de listas o las recetas de
  fuentes están corruptos, ya no se sustituyen por vacío: se deja una copia
  en `<clave>:corrupto`, se registra el error y el popup lo explica. El
  siguiente guardado ya no sobrescribe los datos reales con nada.
- Los fallos de cuota al guardar datos/listas se traducen a un error visible
  (`SIN_ESPACIO_LOCAL`); la caché de la lista avisa si no cabe. En el popup,
  el JSON de preferencias/cachés corrupto se respalda en `<clave>:corrupto`
  antes de volver a los valores por defecto.

### Google Sheets: identidad de fila

- El popup manda la identidad de la serie (título/enlace) con cada
  `UPDATE_ANIME`, `UPDATE_TITLE_URL` y lote de géneros; `background.js`
  verifica que la fila sigue siendo esa serie antes de escribir y, si no,
  falla con `FILA_CAMBIADA` sin escribir en otra serie. En listas locales la
  verificación es equivalente.
- Pendiente de fondo: un ID estable por serie en una columna oculta de la
  hoja. La verificación evita el caso típico (filas movidas/borradas fuera),
  pero no elimina la ventana entre comprobar y escribir, y los llamantes
  internos que acaban de leer la fila (registro de capítulo, vínculo,
  grupos) siguen escribiendo por fila.

### Rendimiento y UX del popup

- Buscador con debounce de 120 ms (Enter busca al momento, Escape limpia).
- `render()` preserva scroll y foco (tarjeta/control equivalente, chips y
  panel de géneros); al buscar se vuelve arriba. El panel de géneros oculto
  ya no se repinta en cada render y conserva su texto de búsqueda.
- `content-visibility: auto` en las cards, `decoding="async"` en portadas y
  placeholder «Sin portada» si una portada falla o su URL no es válida.
- Objetivos táctiles más razonables para la ventana del popup (botones de
  cabecera, nota, siguiente capítulo, chips, selects, switches, `btn-mini`),
  foco visible en switches, `aria-controls`/`aria-expanded` en paneles y
  menús, Escape cierra paneles devolviendo el foco, y etiquetas con el
  título de la serie en nota/estado/géneros/capítulos.

### Mensajes entre contextos y arreglos encontrados

- `background.js` solo acepta mensajes de la propia extensión; desde scripts
  de contenido solo la lista blanca de mensajes de registro/pregunta, y el
  capítulo registrado tiene que ser de la misma página que avisa.
- `guardarEnlacesCap` no existía: `ENLACES_CAP` siempre fallaba y el botón de
  siguiente capítulo en páginas fuente nunca podía usar los enlaces vistos.
  Implementada con validación (origen fuente activa, rutas con límite).
- `portadaAlternativas` no existía en la extensión: la miniatura de
  «Comparar con un amigo» rompía con portadas https. Ahora usa la URL segura
  directamente, con placeholder si falla.
- Límites de tamaño en las recetas de fuentes que manda el script de
  contenido; slug validado antes de construir la URL de una notificación.

### Manifest

- Versión 1.31.0 y descripción actualizada (listas locales y nube). Sin
  cambios de permisos ni de `key`: ver la tabla de permisos y los candidatos
  a opcionales en `README.md`.

## Anterior — corrección de grupos y portadas

- Las series dentro del diálogo de un grupo cargan sus portadas inmediatamente, sin depender del IntersectionObserver de la lista principal.
- La portada del propio grupo usa el mismo sistema de caché/CORS que las portadas normales.
- El vínculo Google Sheets ↔ nube ahora sincroniza también `group` e `isGroup`.
- La columna L se incluye al escribir/actualizar filas desde la nube.
- Las filas de grupo creadas en Google Sheets pasan a la nube como grupos y no como series normales.
- Los cambios de pertenencia de una serie al grupo se propagan entre hoja y nube.
