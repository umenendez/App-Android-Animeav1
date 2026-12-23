# AnimeAV1 Biblioteca 1.9.1

Una sola PWA instalable con tres paneles, en este orden al deslizar:

1. **Descubrir** — últimas novedades por fuente, cada una en su pestaña:
   **AnimeAV1** (últimos episodios de animeav1.com) y **Manhwaweb**
   (últimos capítulos; su portada es una SPA sin tarjetas en el HTML,
   así que se lee la misma API pública JSON que usa su web,
   `api.manhwaweb.com/latest/new-manhwa`, solo la lista «Principal»).
   Ninguna de las dos da CORS, así que ambas se leen a través del proxy
   de tu Worker de Cloudflare: **para Manhwaweb hace falta redesplegar
   `worker-completo.js`** (v1.3.1 añade manhwaweb.com a su lista
   blanca); sin redesplegar, AnimeAV1 sigue funcionando y Manhwaweb
   avisa de que el Worker no está actualizado. Con «＋ Fuente» un
   asistente guiado en 4 pasos añade tus propias fuentes: pegas la URL
   de novedades, eliges visualmente el grupo de tarjetas detectado,
   ajustas título/enlace/portada/capítulo con vista previa (selectores
   CSS avanzados plegados) y pruebas antes de guardar; opcionalmente
   una IA con tu propia clave puede proponer los selectores (solo se
   le envía un extracto limpio del HTML público, la clave queda en tu
   dispositivo y nunca viaja en la exportación de ajustes). En gestión
   (≣) puedes reordenar, editar y eliminar cualquier fuente, también
   AnimeAV1 y Manhwaweb, con deshacer y restauración desde gestión o
   ⚙; todo viaja con el JSON de ajustes.
   Cada tarjeta lleva portada, título, episodio/capítulo y «hace X» si la
   fuente lo da; lo que ya tienes sale con ✓ y tu nombre de la lista,
   las temporadas con «Ya tienes…» y el botón «+» deja elegir lista,
   estado (Por ver / Viendo / Visto / Sin ver / Dropeado) y capítulo
   inicial. **Lo nuevo desde tu última visita** a cada fuente lleva
   marca «Nuevo», contador en el selector de fuentes y badge en la
   pestaña/indicador de Descubrir (primera visita sin avalancha; se
   apaga en ⚙ → Descubrir). El buscador encuentra por título, por el
   nombre que tienes en tu lista y por el slug del enlace, las
   novedades se deduplican por ficha con el capítulo más reciente y
   la cabecera dice cuándo se actualizó la caché. Sin conexión se ve
   lo último guardado con su hora y los errores explican qué hacer.
   **Añadir una fuente es un tour guiado** (v1.7.0): pegas la
   dirección de novedades y la página se muestra saneada en solo
   lectura dentro de la app; solo tocas una tarjeta, el título, la
   portada, el capítulo y el botón de siguiente página, y cada
   selección se resalta en todas las tarjetas con ejemplos de lo
   entendido. Sin selectores CSS a la vista (quedan en «Avanzado»),
   con aviso si tocas un menú o un comentario, vista previa antes
   de guardar y corrección paso a paso. La IA opcional propone y su
   propuesta se confirma en el mismo tour. Si la página exige
   JavaScript (como Manhwaweb), devuelve JSON o es un feed, el tour
   se hace sobre una vista sustituta con las novedades reales
   detectadas, tocable igual que la página original. Las vistas de
   la biblioteca de Manhwaweb (`manhwaweb.com/library?…`) conservan
   sus filtros y orden —por ejemplo populares sin erótico— al
   traducirse a su API, y paginan en ese mismo orden.
   **Descubrir es infinito** (v1.6.0): al bajar se cargan más páginas
   sin duplicados —AnimeAV1 continúa con su catálogo por últimos
   lanzamientos tras los episodios de la portada, Manhwaweb pide las
   siguientes páginas a su API y las fuentes manuales siguen su enlace
   «Siguiente» o el patrón de página de su URL— con botón «Cargar más»
   accesible, mensaje al llegar al final y reintento si una página
   falla, sin perder lo ya cargado. Cambiar de fuente conserva lo
   cargado y la posición; recargar vuelve a la primera página.
2. **AnimeAV1 Tracker** (panel de inicio, el que se abre por defecto) —
   tu lista de siempre: Google Sheets, listas locales, nube D1, enlaces
   públicos y avisos push. La lista se puede ordenar por nota, título
   A-Z/Z-A, recientes (última actividad en este dispositivo) o con
   capítulo nuevo confirmado primero. Eliminar y mover (también varias)
   se deshacen devolviendo cada serie a su posición original, y en
   listas de Google Sheets también se puede borrar desde la app: solo
   se limpian las columnas que gestiona la app, sin pisar las ajenas.
   El botón ⏭ solo aparece si el
   capítulo siguiente está confirmado; si no se pudo comprobar sale un
   ↻ para reintentar sin abrir nada. El estado de las notificaciones
   push dice si el Worker confirma el registro (con última
   sincronización y series seguidas) o si la suscripción caducó.
3. **Biblioteca** (Pdf Reader) — tu lector de PDFs de manga/manhwa/novelas
   desde Google Drive o del dispositivo, con progreso sincronizado.
   Sus filtros se ven como los de Anime (v1.7.4): chips de estado con
   contador (Todo · Sin empezar · Leyendo · Terminados · ♥ Favoritos)
   y fila compacta Buscar · Tipo · Orden, con el tipo en un panel bajo
   la fila y «✕ Limpiar» cuando hay filtros activos. El lector es un
   diálogo modal accesible (foco que entra y vuelve, fondo inerte,
   anuncio de página, barras ocultas no enfocables), su error ofrece
   reintentar / iniciar sesión / descargar / cerrar y aborta la
   descarga al cerrar, y la búsqueda en el PDF cuenta todas las
   coincidencias con anterior/siguiente y resaltado en la página.
   Miniaturas navegables con teclado, etiquetas legibles en claro y
   objetivos táctiles ≥40 px.

Cambia de panel deslizando desde el borde de la pantalla, con
Ctrl+flechas o con Tab hasta las pestañas y flechas (también en modo
indicador transitorio). Estando arriba del todo en un panel, deslizar hacia abajo
recarga solo ese panel (Anime sincroniza la lista, Descubrir actualiza
la fuente activa y Biblioteca sincroniza Drive); se puede desactivar
en ⚙ → Navegación → «Recargar deslizando hacia abajo». Al abrir la app y al cambiar de menú aparece abajo, solo
un instante, un indicador de cristal con los tres menús y el actual
marcado con el degradado Aurora; se desvanece solo y no bloquea toques.
El ⚙ de personalización queda flotante y discreto. Dentro del lector, el
gesto horizontal sigue pasando página: solo el borde extremo cambia de
panel. Si prefieres pestañas permanentes arriba o abajo, elígelas en
⚙ → Navegación → Pestañas.

Los tres paneles comparten el estilo Aurora de AnimeAV1 Tracker
1.35.7: fondo con resplandores, cristal translúcido y degradado
carmesí→rosa→violeta, en claro y oscuro.

Sin build: sube estos archivos a GitHub Pages (o cualquier hosting
estático HTTPS) tal cual y funciona.

## Personalización

El botón ⚙ abre el diálogo de personalización: orden e inicio de paneles,
pestañas, gestos, tema, acento, densidad, portadas, tarjetas, fuente inicial, marcas de «Nuevo» y menús de Descubrir, y por panel:

- **Anime**: vista rejilla/lista y columnas (o «como en Opciones de
  Anime», que no pisa tu ajuste local), acciones rápidas de la cabecera
  activables y ordenables, acciones del menú contextual de series y
  colecciones, y atajos extra (buscar, agregar, opciones, vista).
- **Biblioteca**: vista y columnas de obras y de volúmenes, acciones
  rápidas activables y ordenables, acciones del menú contextual de obras
  y volúmenes, y atajos extra (buscar, sincronizar, ajustes, vista).

Todo se guarda en el dispositivo en `localStorage["animeBibliotecaPrefsV1"]`
(esquema validado en `theme.js`, rama `paneles.anime`/`paneles.biblioteca`
para lo de cada panel) y se aplica en vivo a los tres paneles. Puedes
exportar/importar esos ajustes en JSON desde el propio diálogo y
restablecer el aspecto sin tocar tu lista ni tu biblioteca. Los atajos
exigen Control/Alt/Meta, no aceptan combinaciones reservadas del
navegador ni repetidas dentro del mismo panel.

## Actualizar sin perder datos

Los datos viven en el navegador por origen (dominio, sin la ruta) y en tus
cuentas (Sheets, D1, Drive), no en los archivos de la app:

1. **Antes de actualizar** (recomendado): exporta tu lista de AnimeAV1 a
   JSON, la copia JSON de Biblioteca (Ajustes) y la personalización
   (diálogo ⚙ → Exportar JSON). Guarda también una copia de los archivos
   de la versión anterior si quieres poder volver atrás.
2. Sube los archivos nuevos **al mismo sitio** (mismo repositorio/ruta).
   No borres los datos del sitio en el navegador.
3. Abre la app: el service worker detecta la versión nueva y ofrece
   «Recargar». La caché de la app pasa a `anime-biblioteca-v22`; las
   cachés de portadas y tus datos locales no se tocan.
4. Comprueba lista, biblioteca y personalización. Si algo se ve raro,
   recarga una vez más (puede quedar un panel con la versión anterior
   hasta recargar).

**Ojo con el origen:** en GitHub Pages el origen es
`https://tuusuario.github.io`, compartido por TODOS tus repositorios
publicados ahí (la ruta no separa los datos locales). Otro proyecto tuyo
bajo el mismo origen puede leer el almacenamiento local de esta app, y
publicar en otro repo del mismo origen conserva lista y sesión. Solo un
dominio distinto es un origen distinto, y ahí ambas apps empiezan
vacías; no hay migración automática entre orígenes. Para llevarte los datos: importa en AnimeAV1 el JSON exportado
(o conecta la misma hoja/nube) y en Biblioteca importa la copia JSON y
reconecta Drive con las mismas carpetas raíz. Los PDFs locales y portadas
manuales no viajan solos entre orígenes. Si lo publicas en el mismo sitio
que tu AnimeAV1 actual, tu lista y sesión siguen ahí; la Biblioteca
empezará vacía en ese origen hasta conectar Drive y añadir las carpetas
raíz (el progreso se recupera de Drive).

### Volver atrás (rollback)

Vuelve a subir los archivos de la versión anterior al mismo sitio y
recarga cuando la app ofrezca la actualización. Tus datos locales y de
cuenta no se tocan al bajar de versión; la personalización guardada por
una versión nueva se lee de forma tolerante (lo que la versión antigua no
entienda se ignora, sin romper nada). Si habías exportado copias JSON,
puedes reimportarlas en cualquier momento.

## Privacidad

Ver [PRIVACY.md](PRIVACY.md) (y `privacy.html`, la página enlazada desde
la app). Resumen: sin analíticas ni publicidad; cada fuente de Descubrir solo recibe
consultas públicas; Sheets/Drive/D1/push solo si los activas.

## Archivos

- `index.html`, `shell.css`, `shell.js` — carcasa con los 3 paneles y el
  diálogo de personalización.
- `theme.js` — núcleo de personalización compartido (esquema, validación
  y difusión entre paneles).
- `descubrir.html/css/js` — panel Descubrir (novedades por fuente).
- `anime.html`, `popup.js`, `pwa-api.js`, `config.js` — AnimeAV1 Tracker.
- `biblioteca.html/css/js`, `utils.js`, `pdf.min.js`, `pdf.worker.min.js`
  — Biblioteca (Pdf Reader).
- `panel-bridge.js` — gesto de borde y mensajes entre paneles.
- `sw.js`, `manifest.webmanifest` — una sola PWA instalable (caché v23).
- `worker-completo.js`, `schema.sql` — Worker de AnimeAV1. La v1.9.1
  **no exige redesplegarlo**: es compatible con el Worker v1.3.1 ya
  redesplegado (el arreglo va solo en la PWA). Si aún no redesplegaste
  el de la v1.3.1, hazlo para que la pestaña Manhwaweb funcione; tus
  secrets, D1 y Cron no se tocan.
- `tests/` — tests con Node: `node --test tests/anime-datos.test.mjs
  tests/biblioteca-datos.test.mjs tests/shell-descubrir.test.mjs`.
