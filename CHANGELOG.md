# Cambios

## 1.9.1 — diciembre de 2026

Arreglo del botón de siguiente capítulo en Manhwaweb. **No hace falta
redesplegar el Worker.**

- **⏭ en series de Manhwaweb**: el último capítulo visto se registraba,
  pero el botón de siguiente no aparecía aunque hubiera capítulo nuevo.
  Manhwaweb viene integrado en Descubrir, pero el botón solo funcionaba
  si además tenías importada su receta de la extensión, y la
  confirmación leía el HTML de la página del capítulo, que en Manhwaweb
  es una cáscara vacía que responde igual exista o no el capítulo.
  Ahora Manhwaweb es una fuente integrada también para el siguiente
  capítulo y se confirma contra su API pública
  (`chapters/seeprevpost`), que devuelve la dirección exacta del
  siguiente —con su sufijo `_01`, decimales o especiales tal cual— o
  dice que aún no hay. Si no se puede comprobar, sale el ↻ discreto
  para reintentar, sin darlo por no publicado.
- Las series de Manhwaweb (y de otras fuentes) con siguiente confirmado
  cuentan ya en «Pendientes», en el orden «Con capítulo nuevo primero»
  y en el contador de avisos, igual que las de AnimeAV1.

Versión visible 1.9.1, archivos versionados `?v=191` y caché
`anime-biblioteca-v23`.

## 1.9.0 — diciembre de 2026

Descubrir avisa de lo nuevo, lector más accesible y deshacer que
respeta tu orden. **No hace falta redesplegar el Worker.**

- **Descubrir: «Nuevo desde tu última visita»** por fuente. Lo que
  entra desde que miraste esa fuente lleva marca «Nuevo» en la
  tarjeta, contador en el selector de fuentes y badge en la pestaña
  e indicador de Descubrir. La primera visita de una fuente no marca
  nada (se siembra como visto) y lo nuevo se da por visto tras unos
  segundos mirando la fuente o al salir habiéndola visto, no al pasar
  de refilón. Se puede apagar en ⚙ → Descubrir → «Marcar lo nuevo
  desde tu última visita»; la preferencia viaja en la exportación de
  ajustes y el registro de vistos se queda solo en tu dispositivo.
  Ojo: el badge de fuentes que no has abierto sale de su última
  caché guardada, sin descargarlas en segundo plano.
- **Descubrir más listo**: novedades deduplicadas por ficha quedándose
  el capítulo más reciente, buscador que encuentra también por el
  nombre que tienes en tu lista y por el slug del enlace, y edad de
  la caché visible («Actualizado hace X», aviso si pasa de 6 horas).
  Los errores dicen qué pasó y qué hacer (401/403/404/429/5xx, red,
  receta sin series, Worker sin redesplegar…).
- **Añadir con estado y capítulo**: el diálogo de «+» deja elegir
  lista, estado (Por ver / Viendo / Visto / Sin ver / Dropeado) y
  capítulo inicial, prerrellenado con el último conocido si eliges
  Viendo o Visto. El capítulo entra como último visto cuando hay
  enlace construible; si no, se guarda como número en listas locales
  y de la nube, y en Sheets avisa de que no se pudo guardar ahí.
- **Lector modal y accesible**: foco que entra y vuelve a la tarjeta
  o ficha de origen, fondo inerte, anuncio de «Página X de Y» para
  lectores de pantalla, barras ocultas no enfocables y Escape que
  cierra también desde buscar/número de página. Con el lector abierto
  no se cambia de panel deslizando. Las pestañas de panel se alcanzan
  con teclado y flechas aunque el indicador sea transitorio.
- **Error del lector con salida**: reintentar, iniciar sesión en
  Google si es de sesión/Drive, descargar el original o cerrar.
  Cerrar o cambiar de volumen aborta la descarga en curso y lo
  parcial no entra en la caché automática.
- **Búsqueda en el PDF**: cuenta todas las coincidencias («3
  coincidencias», luego «1 de 3»), anterior/siguiente con vuelta al
  principio/final (también F3/Shift+F3) y resaltado sobre la página,
  con la actual en naranja. Miniaturas navegables con flechas,
  Inicio/Fin y RePág/AvPág; Enter abre.
- **Contraste y táctil en Biblioteca**: etiquetas de tipo y chips
  legibles en tema claro (≥4,5:1) sin tocar el oscuro, y objetivos
  táctiles de al menos 40 px en pantallas táctiles. Presupuesto de
  memoria del lector: pliegos, miniaturas, texto extraído y
  resaltados con límites LRU en píxeles/caracteres.
- **Deshacer respeta la posición**: eliminar o mover (también mover
  varias) se deshace devolviendo cada serie a su sitio original, no
  al final, con pila de hasta 10 acciones. En la nube la posición se
  restaura en este dispositivo; el orden no viaja entre dispositivos.
- **Borrar también en Sheets**: eliminar ya se ofrece en listas de
  hoja de Google, con confirmación y deshacer. Solo se limpian las
  columnas que gestiona la app (A, C, D, F, J, K, L) tras verificar
  que la fila es esa serie: no se pisan columnas ajenas ni se mueven
  las filas de debajo, aunque en la hoja queda esa fila vacía en las
  columnas de la app. Al dar de alta reutilizando una fila tampoco se
  escriben ya las columnas ajenas.
- **Arreglo CSP**: en Descubrir la política de seguridad bloqueaba
  el estilo de gesto inyectado; esas reglas viven ahora en
  `descubrir.css` y el swipe de paneles conserva su `touch-action`.

Versión visible 1.9.0, archivos versionados `?v=190` y caché
`anime-biblioteca-v22`.

## 1.8.0 — diciembre de 2026

Datos y rendimiento. **No hace falta redesplegar el Worker.**

- **Cada lista tiene un solo origen**: local, hoja de Google o nube.
  Se abandona la sincronización Hoja↔Nube. Si tenías una lista
  vinculada, al actualizar quedan las dos listas separadas, cada una
  con sus datos intactos en su origen; ninguna copia se borra ni se
  fusiona, y la app lo avisa una vez. Convertir una lista sigue
  siendo copiarla («A la nube» crea una lista nueva y la original
  no cambia). Cada lista muestra su origen (📱 Local · 📄 Hoja de
  Google · ☁ Nube) y desaparecen los botones de vincular/sincronizar.
- **Tipo y formato por obra**: al añadir desde Descubrir se guardan
  `tipo`/`format` en listas locales y de la nube (en Sheets manda el
  género marcador MANGA / MANWHA / NOVELA), y Descubrir los recibe
  sin adivinar por género o URL.
- **Rendimiento**: las portadas de Anime ya no se asignan fuera de
  pantalla aunque estén en memoria (antes cada repintado decodificaba
  cientos), montaje de la lista con fragmento, precarga de paneles
  vecinos mucho más tardía (no compite con el arranque), pdf.js solo
  se carga al abrir el lector, Biblioteca precarga solo las portadas
  cercanas (6 prioritarias) y no descarta una portada buena por estar
  sin conexión.
- **Biblioteca**: la ficha conserva scroll y foco al marcar
  volúmenes, botón de opciones con zona táctil de 40 px y tarjetas
  con `content-visibility`.
Versión visible 1.8.0, archivos versionados `?v=180` y caché
`anime-biblioteca-v21`.

## 1.7.5 — diciembre de 2026

Solo textos de Descubrir, sin tocar datos, formatos ni Worker:
cuando una fuente es de populares o un listado cualquiera (como
«Manhwaweb populares»), la app ya no dice «novedades» ni «últimas
novedades» en la cabecera, la carga, el final del listado, los
avisos del asistente de fuentes ni los errores; usa el nombre de
la fuente y «series». Las fuentes de novedades de verdad
(AnimeAV1 y Manhwaweb) siguen igual donde el texto es específico.
Versión visible 1.7.5, archivos versionados `?v=175` y caché
`anime-biblioteca-v20`. **No hace falta redesplegar el Worker.**

## 1.7.4 — diciembre de 2026

Los filtros de Biblioteca se ven como los del panel Anime. Sin
tocar datos, formatos ni Worker.

- **Chips de estado con contador** arriba: Todo · Sin empezar ·
  Leyendo · Terminados · ♥ Favoritos, desplazables en horizontal,
  con el activo teñido de su color como los estados de Anime.
  «Todo» limpia estado y favoritos de una vez.
- **Fila compacta Buscar · Tipo · Orden** bajo los chips: la
  búsqueda sale de la cabecera —donde estaba entre los iconos— y
  queda siempre visible en la fila, como en Anime; el tipo
  (Manga/Manhwa/Novela/Otro) se elige en un panel bajo la fila,
  como los géneros de Anime, con contadores por tipo; el orden
  queda a la derecha, ya no al final de una fila larga.
- **«✕ Limpiar»** aparece en la fila cuando hay algún filtro
  activo y también en el estado «Sin resultados».
- La cabecera queda solo con logo, título y acciones (sincronizar,
  añadir, vista, personalizar, ajustes). Favoritos y vista siguen
  en la cabecera si los tienes en acciones rápidas, sincronizados
  con el chip de favoritos.
- Buscar, filtrar y ordenar se combinan igual que antes y no se
  pierden al cambiar de panel ni al recargar deslizando; la
  búsqueda y el orden no se recrean al repintar, así que no se
  pierde el foco escribiendo. Escape cierra el panel de tipos.
- Versión visible 1.7.4, archivos versionados `?v=174` y caché
  `anime-biblioteca-v19`. **No hace falta redesplegar el Worker.**

## 1.7.3 — diciembre de 2026

Corrección de la prueba real de la 1.7.2 en Chrome: lo publicado
coincidía byte a byte con la fuente, pero el navegador mezclaba
piezas de dos versiones. Sin redesplegar el Worker.

- **Actualización atómica**: todos los archivos propios van
  versionados (`?v=173`), la precarga del service worker es todo o
  nada —si un archivo falla, sigue mandando la versión anterior
  completa—, no hay activación automática a medias y lo versionado
  se sirve de caché. Ya no puede quedar el index nuevo con el
  `descubrir.js` viejo, que era lo que ignoraba el enlace de
  populares y las correcciones del asistente.
- **Novedades de Manhwaweb**: comprobado en directo que su API
  `/latest/new-manhwa` no pagina (`page` se ignora y la ruta da
  404). Al llegar al final ya no sale «No se pudo cargar más»:
  dice que Manhwaweb solo publica una tanda y sugiere añadir su
  biblioteca como fuente, que sí pagina. El mock de pruebas ahora
  es fiel a eso y ya no inventa páginas.
- **Tarjeta de ejemplo** en horizontal y contenida: título,
  portada y capítulo visibles sin desplazar en PC y móvil.
- Versión visible 1.7.3 y caché `anime-biblioteca-v18`.
  **No hace falta redesplegar el Worker**: comprobado que el suyo
  ya permite `api.manhwaweb.com` y la biblioteca por popularidad
  responde a través de él.

## 1.7.2 — diciembre de 2026

La biblioteca de Manhwaweb ya funciona como fuente, también ordenada
por popularidad. Sin cambios de formato incompatibles y sin
redesplegar el Worker.

- **Causa:** cualquier dirección de manhwaweb.com se convertía en
  «últimas novedades» ignorando ruta y parámetros, y el lector de su
  API solo entendía esa respuesta (con capítulo obligatorio). Una
  vista como `manhwaweb.com/library?…&erotico=no&…&order_item=popularidad&order_dir=desc&page=0`
  no enseñaba las populares que pedía.
- **Ahora** `/library` se traduce a la API pública
  `api.manhwaweb.com/manhwa/library` conservando buscar, estado, tipo,
  erotico, demografia, generes, order_item, order_dir y page. El
  asistente por pasos muestra esas series para seleccionar, sugiere
  el nombre según el orden («Manhwaweb populares») y avisa si algún
  filtro de la dirección no tiene equivalente en la API.
- La respuesta de biblioteca (`{data:[…], next}`) se lee sin exigir
  capítulo —esas series salen «Sin capítulo», sin inventarlo desde el
  id— y Descubrir pagina page=1, 2, … conservando filtros y orden,
  sin duplicados y parando cuando la API dice `next: false`.
- **Asistente sin confusiones** (prueba real en Chrome): la tarjeta
  de ejemplo de los pasos de título/portada/capítulo ya cabe en
  pantalla con todo visible sin desplazar; tocar selecciona y
  «Seguir» confirma en todos los pasos, sin avances automáticos;
  «Entendido» etiqueta los ejemplos de otras tarjetas; la opción
  de siguiente ya no duplica comillas; el nombre sugerido no choca
  con una fuente existente y avisa si el elegido ya existe; y si
  la página no muestra capítulo, ese paso se salta solo.
- **Paginación de Manhwaweb**: su API de novedades cuenta páginas
  desde 0 —la segunda es `page=1`— y si una estrategia de
  paginación da error se prueba la siguiente antes de enseñar
  «No se pudo cargar más».
- Versión visible 1.7.2 y caché del service worker
  `anime-biblioteca-v17`. **No hace falta redesplegar el Worker.**

## 1.7.1 — diciembre de 2026

Corrección del tour guiado con Manhwaweb y AnimeAV1, que en la
v1.7.0 podía decir «Esta página no se puede mostrar aquí». Sin
cambios de formato incompatibles y sin redesplegar el Worker.

- **Manhwaweb ya entra en el tour.** Su portada es una app web
  (SPA) que llega vacía sin JavaScript; ahora, si pegas
  manhwaweb.com, la app lee las novedades de su API pública —la
  misma que usa Descubrir— y el tour se hace sobre una vista
  sustituta con las tarjetas reales detectadas: tocar tarjeta,
  título, portada, capítulo y siguiente funciona igual, y la
  fuente guardada carga en Descubrir desde esa API y pagina.
- **AnimeAV1 se muestra tal cual** y el título tocado ya no se
  confunde con «Episodio N» al inferir el selector.
- **Generalizado:** cualquier página que exija JavaScript, devuelva
  JSON o sea un feed RSS/Atom ofrece la vista sustituta con lo
  detectado antes que el mensaje de error. Ese mensaje queda solo
  cuando no hay nada seleccionable, dice el motivo concreto
  (vacía, JSON sin novedades, feed sin entradas, bloqueada) y
  ofrece reintentar, IA o seguir a mano en Avanzado.
- **Añadir fuentes es ahora un asistente por pasos** a pantalla
  completa, una pregunta por pantalla con progreso «Paso X de 7»:
  dirección, ¿cuáles son las series? (conjuntos grandes con
  portadas reales o tocar la página), título, portada y capítulo
  sobre una tarjeta de ejemplo ampliada con opciones numeradas,
  botón para ver más antiguas y previa final tal cual quedará en
  Descubrir. Botones grandes abajo (Atrás, Saltar, Seguir), sin
  jerga en el flujo normal; lo técnico queda en Avanzado.
- Versión visible 1.7.1 y caché del service worker
  `anime-biblioteca-v16`. **No hace falta redesplegar el Worker.**

## 1.7.0 — diciembre de 2026

Añadir fuentes es ahora un tour guiado tocando la página elegida:
solo hay que seleccionar cosas. Sin cambios de formato incompatibles
(las recetas anteriores siguen valiendo) y sin redesplegar el Worker.

- **Tour visual sobre la página.** Al pegar la dirección de
  novedades, la página se muestra dentro de la app saneada y en solo
  lectura (sin scripts, formularios ni enlaces activos) y un
  bocadillo Aurora guía paso a paso con progreso: toca una tarjeta
  de serie (se iluminan todas las iguales), el título, la portada,
  el capítulo (saltable), confirma el enlace detectado solo y toca
  el botón de siguiente página si lo hay (saltable) para que la
  fuente también sea infinita. Cada selección se resalta en todas
  las tarjetas y enseña ejemplos reales de lo entendido.
- **Solo seleccionar.** Ningún selector CSS a la vista en el flujo
  normal; quedan en «Avanzado» plegado. Los selectores inferidos
  evitan clases con hash o números cambiantes para sobrevivir a
  cambios de la web, y la receta se valida contando novedades
  útiles antes de guardar, con avisos si solo salen 1-2 o si
  título/capítulo salen vacíos en la mayoría.
- **Si tocas lo que no es**, como un menú o un comentario, el tour
  avisa con suavidad y marca con borde discontinuo la zona de
  novedades detectada. Al terminar, vista previa tal cual quedará
  en Descubrir, nombre sugerido editable y botones para corregir
  cada paso sin empezar de cero.
- **La IA opcional sigue ahí** como «Que lo detecte la IA»: su
  propuesta se enseña resaltada en el mismo tour para confirmarla
  tocando, no a ciegas. También sigue la lista de grupos detectados
  para elegir sin tocar la página (teclado/lector de pantalla), y
  si la página no se puede leer, salida clara a la receta manual.
- La receta guarda además el selector del botón «Siguiente»
  tocado (`siguiente`), que el scroll infinito usa antes que la
  detección automática; las fuentes sin ese campo no cambian.
- Versión visible 1.7.0 y caché del service worker
  `anime-biblioteca-v15`. **No hace falta redesplegar el Worker.**

## 1.6.0 — diciembre de 2026

Descubrir infinito: las novedades ya no se acaban en la primera
página. Sin cambios de formato incompatibles y sin redesplegar el
Worker (la paginación va por el proxy actual).

- **Scroll infinito en cada fuente.** Al acercarse al final se carga
  la siguiente página y las tarjetas se añaden poco a poco (tandas
  por frame, reconocimiento incremental, portadas perezosas), con
  indicador Aurora de «Cargando más…» y botón «Cargar más» visible
  para teclado y lector de pantalla. Con un filtro de texto activo
  no se autocarga; el botón sigue disponible.
- **AnimeAV1** sigue tras los episodios de la portada con su catálogo
  ordenado por últimos lanzamientos (`catalogo?order=latest_released
  &page=N`, 20 por página), sin repetir las series ya vistas.
- **Manhwaweb** pide las siguientes páginas a su misma API a través
  del proxy (`?page=N`, con alternativas si la API lo ignora: si una
  página se repite, se prueba otra forma antes de declarar el final).
- **Fuentes manuales** siguen su enlace «Siguiente» cuando existe o
  derivan el patrón de página de su URL (`?page=`, `/pagina/N/`…);
  si no ofrecen más páginas, lo indican sin error.
- **Sin duplicados entre páginas** (deduplicación por ficha, aunque
  la lista se mueva entre cargas o cambie el capítulo) y sin perder
  el ✓/«Ya tienes…» ni el + con selector de lista en las tarjetas
  nuevas. El orden sigue siendo el de la fuente.
- **Final y errores claros.** Al llegar al final de verdad se dice
  «Has llegado al final…»; si una página falla (o no hay red) se
  mantiene todo lo cargado y sale «Reintentar». Tope de 600 tarjetas
  por fuente con aviso elegante antes de que el móvil sufra.
- **Cambiar de fuente** cancela la carga en curso y volver conserva
  lo cargado y la posición. Recargar (⟳ o deslizando hacia abajo)
  vuelve a la primera página con datos frescos. Solo la primera
  página va a la caché offline, como hasta ahora.
- Versión visible 1.6.0 y caché del service worker
  `anime-biblioteca-v14`. **No hace falta redesplegar el Worker.**

## 1.5.0 — diciembre de 2026

Tanda «Anime y push» del plan de mejoras, más recargar deslizando
hacia abajo. Sin cambios de formato incompatibles y sin redesplegar
el Worker.

- **Órdenes nuevos en Anime.** El selector añade «Título: A → Z»,
  «Título: Z → A», «Recientes primero» (última actividad en este
  dispositivo: guardar un cambio u abrir el siguiente capítulo; sin
  actividad, las añadidas después primero) y «Con capítulo nuevo
  primero» (confirmados arriba, luego el resto). Los de nota y la
  preferencia guardada se conservan; las colecciones ordenan por su
  representante y el orden es estable con 490 series.
- **Siguiente capítulo solo si está confirmado.** El ⏭ ya no se
  ofrece a ciegas en AnimeAV1 cuando la ficha no se pudo leer: solo
  aparece si la ficha lista ese capítulo o la fuente externa confirma
  que existe. Si no se pudo comprobar sale un ↻ discreto para
  reintentar (también «Comprobar capítulo nuevo» en el menú); si aún
  no está publicado, no sale nada. Al abrir el siguiente se invalida
  la caché del próximo y se refresca el contador de avisos. Las
  consultas tienen timeout y las cachés caducan y se podan.
- **Push que dice la verdad.** El ajuste muestra el registro real:
  sin registrar, registrando, activas y registradas en el Worker con
  última sincronización y series seguidas, suscripción local sin
  confirmar por el Worker, permiso denegado, no compatible y
  suscripción caducada/revocada. Botones de prueba con su resultado,
  «Re-sincronizar series» y desactivar de verdad (baja en navegador y
  Worker, avisando si el Worker no confirma). Avisa si hay más de 200
  series seguidas o series en «Viendo» sin seguimiento push, y aclara
  que los avisos dependen del cron del Worker, que la app no puede
  comprobar desde aquí.
- **Recargar deslizando hacia abajo.** Estando arriba del todo,
  tirar hacia abajo muestra el indicador Aurora y al soltar recarga
  solo el panel activo: Anime sincroniza la lista, Descubrir la
  fuente activa y Biblioteca Drive, sin recargar la PWA ni perder lo
  pintado si falla o no hay red. No se activa a mitad de scroll, en
  el lector PDF, diálogos ni campos de texto, y no choca con el
  swipe entre paneles. Se desactiva en ⚙ → Navegación.
- Versión visible 1.5.0 y caché del service worker
  `anime-biblioteca-v13`. **No hace falta redesplegar el Worker.**

## 1.4.1 — diciembre de 2026

Auditoría completa de la v1.4.0: correcciones de errores confirmados,
sin funciones nuevas y sin redesplegar el Worker.

- **Biblioteca: los borrados ya no resucitan.** Quitar todas las rutas
  de Drive, borrar una obra/volumen, desfijar un PDF o vaciar la caché
  automática se deshacía al recargar porque al guardar se fusionaba por
  unión con lo almacenado. Ahora esas escrituras reemplazan; la fusión
  queda solo para progreso concurrente entre pestañas. Importar una
  copia en modo «Reemplazar» ahora reemplaza de verdad en este
  dispositivo.
- **Anime: un cambio ya no parece revertido.** Si la lista de red era
  igual que la caché pintada, las tarjetas quedaban ligadas a objetos
  viejos y el siguiente repintado mostraba el estado anterior. La
  recuperación de datos corruptos ahora detecta también corrupción de
  forma (JSON válido con forma inválida). Importar acepta títulos
  largos como los que exporta Sheets.
- **Descubrir: reconocimiento y caché más fiables.** Otra temporada o
  una película ya no cuentan como exacta por parecido («One Piece
  Film Red» no es «One Piece»); «Frieren 2», «One Punch Man 3» y
  temporadas con subtítulo se reconocen como franquicia. La caché de
  Manhwaweb conserva el tipo por obra (manga/manhwa/novela) y editar
  una fuente invalida su caché. Si una lista falla al leerse se avisa
  en vez de darla por vacía. Ids de fuente importados duplicados o
  reservados se renombran. La semilla de reconocimiento desde caché
  vuelve a funcionar.
- **Lector: gesto de borde y teclado.** Deslizar desde el borde para
  cambiar de panel ya no pasa página a la vez; Ctrl+←/→, Ctrl+F y
  Ctrl+B ya no disparan también acciones del lector. En scroll
  vertical, corregir la altura de una página sobre el viewport ya no
  hace saltar la lectura.
- **IA opcional:** el extracto enviado ya no lleva meta/input ni
  atributos o parámetros con token; los selectores propuestos se
  validan de verdad antes de probarlos.
- Importar ajustes recarga Descubrir para aplicar fuentes y vínculos;
  los sliders de personalización guardan cada uno por su cuenta.
- Versión visible 1.4.1 y caché del service worker
  `anime-biblioteca-v12`. **No hace falta redesplegar el Worker.**

## 1.4.0 — diciembre de 2026

- **Eliminar fuentes en Descubrir, también las de serie.** En gestión
  (≣) cada fuente —AnimeAV1, Manhwaweb y manuales— tiene «Eliminar»
  visible, además de reordenar y editar las manuales. Eliminar pide
  confirmación, ofrece «Deshacer» unos segundos y solo quita la pestaña
  y su caché de novedades: no toca tu lista ni tu biblioteca. Si
  eliminas la activa pasas a la siguiente; si las eliminas todas, un
  estado vacío ofrece añadir una o restaurar AnimeAV1 y Manhwaweb.
  Restaurar también está en gestión y en ⚙ → Descubrir, sin duplicar.
  La elección persiste y viaja con el JSON de ajustes; las fuentes
  manuales y vínculos de la v1.3.2 se migran sin pérdida.
- **Añadir fuentes con asistente guiado** en 4 pasos: dirección y tipo
  (con aviso si pegas una ficha o un capítulo y sugerencia de la
  página de novedades), grupos de tarjetas detectados en la página
  para elegir visualmente con vista previa real, ajuste de título,
  enlace, portada, capítulo y cuándo con alternativas en desplegables
  y selectores CSS avanzados plegados, y prueba final con avisos de
  duplicados, títulos vacíos o capítulos no detectados antes de
  guardar. Al guardar aparece su pestaña y se abre en ella. El
  análisis va en tandas en tiempo ocioso, sin congelar.
- **IA opcional para elegir bien las series.** En el paso de grupos,
  «Mejorar con IA» puede conectar con un servicio compatible con
  OpenAI usando tu propia clave, guardada solo en este dispositivo
  (nunca en el repo, nunca en la exportación de ajustes, nunca a tu
  Worker), con dirección y modelo configurables y botón de borrar la
  clave. Solo se envía un extracto limpio y recortado del HTML
  público de novedades, sin tu lista, cuenta ni cookies; la respuesta
  se valida y se prueba localmente antes de guardar, y si falla se
  sigue con el asistente normal. Sin IA todo funciona igual.
- Versión visible 1.4.0 y caché del service worker
  `anime-biblioteca-v11`. **No hace falta redesplegar el Worker**: es
  compatible con el v1.3.1 ya redesplegado. Sin cambios de datos ni
  formatos de tus listas ni de Biblioteca.

## 1.3.2 — diciembre de 2026

- **Sin congelación al cambiar de fuente en Descubrir.** La causa era
  el reconocimiento difuso: por cada tarjeta no reconocida se recorrían
  las ~490 series de la lista calculando distancia de edición, y varias
  veces por tarjeta; eso bloqueaba el hilo principal varios segundos.
  Ahora las señales se normalizan una vez al construir el índice, el
  respaldo difuso solo mira candidatas que comparten algún token, el
  reconocimiento se cachea por obra y las tarjetas se pintan poco a
  poco, en tandas de 6 por frame (cancelables si cambias de fuente o
  filtro). Sin caché se ven esqueletos Aurora al instante y con caché
  se pinta lo guardado mientras actualiza, sin + falsos.
- **Portadas verticales de AnimeAV1.** En novedades cada tarjeta lleva
  la miniatura apaisada del episodio
  (`cdn.animeav1.com/thumbnails/<id>.jpg`) y recortarla en la tarjeta
  2/3 descuadraba las caras. La portada de la ficha es el mismo id en
  `covers/<id>.jpg`, así que se deriva sin pedir cada ficha; también
  corrige lo ya guardado en caché al leerlo. Las fuentes manuales
  conservan su portada tal cual.
- Versión visible 1.3.2 y caché del service worker
  `anime-biblioteca-v10`. **No hace falta redesplegar el Worker**: es
  compatible con el v1.3.1 ya redesplegado. Sin cambios de datos,
  formatos ni personalización.

## 1.3.1 — diciembre de 2026

- Arreglo de la pestaña **Manhwaweb**, que en la 1.3.0 no podía cargar:
  manhwaweb.com no manda cabeceras CORS (comprobado) y además su
  portada es una SPA, una cáscara HTML sin tarjetas. Ahora las
  novedades se leen de la misma API pública JSON que usa su web
  (`api.manhwaweb.com/latest/new-manhwa`, solo la lista «Principal»,
  sin mezclar +18 ni raws) a través del proxy del Worker:
  `manhwaweb.com` entra en `HOSTS_PROXY` (descubrir.js) y en
  `PERMITIDOS` (worker-completo.js), manteniendo el resto de
  protecciones del proxy (solo https, lista blanca revalidada en cada
  redirección, límites de tamaño y tiempo).
- **Hay que redesplegar el Worker**: pega `worker-completo.js` en tu
  Worker de Cloudflare y Deploy (secrets, D1 y Cron intactos). Sin
  redesplegar, AnimeAV1 sigue funcionando y Manhwaweb muestra un
  aviso claro de Worker sin actualizar en vez de fallar en silencio.
- Parser de AnimeAV1 corregido contra su portada real: la tarjeta es
  un `<article>` y el enlace una capa vacía encima, así que antes las
  tarjetas salían sin portada, sin «hace X» y con el título empezando
  por «Ver». Ahora se leen título, episodio, portada y tiempo de la
  tarjeta completa.
- Versión visible 1.3.1 y caché del service worker
  `anime-biblioteca-v9`. Sin cambios de datos, formatos ni
  personalización.

## 1.3.0 — diciembre de 2026

- Descubrir se rehace como últimas novedades por fuente: pestañas
  **AnimeAV1** (últimos episodios, vía el proxy del Worker ya existente
  para animeav1.com) y **Manhwaweb** (últimos capítulos, lectura directa;
  si CORS lo bloquea se avisa, se muestra lo guardado y se puede abrir la
  fuente). Fuera calendario, temporada actual/próxima, tendencias y
  «Para ti» (ya los tienes en otra app).
- Fuentes manuales desde la app: «＋ Fuente» con nombre, URL, tipo
  (anime/manga/manhwa/novela) y receta de selectores CSS con prueba
  previa; editables, borrables y reordenables (≣), guardadas en este
  dispositivo y exportables/importables con el JSON de ajustes.
- Se conserva el reconocimiento: ✓ con tu nombre de la lista (p. ej.
  «Chii Fuyo»), temporadas/franquicias con «Ya tienes…», distinción
  anime vs manga/novela, botón + circular con selector de lista
  (animes vs mangas/manhwas/novelas) y vínculo manual. Mientras carga
  el matching no salen + falsos (estado de carga o reconocimiento
  cacheado) y la búsqueda no se queda pegada al cambiar de fuente.
- Caché de novedades por fuente con hora de actualización y uso sin
  conexión; reintento acotado con cuenta atrás si una fuente limita
  (429) y error final claro con botón Reintentar, nunca carga infinita.
- Panel «Listas en la nube» coherente con la sesión: si tu lista ya
  sincroniza, dice que falta autorizar solo ese acceso, no que inicies
  sesión como si no hubiera ninguna.
- Personalización: la fuente inicial sustituye a las secciones de
  Descubrir; las preferencias antiguas se migran sin perder el resto.
- Versión visible 1.3.0 y caché del service worker
  `anime-biblioteca-v8`. Sin cambios de datos ni formatos de tus listas
  ni de Biblioteca; no hace falta redesplegar el Worker de Cloudflare.

## 1.2.1 — diciembre de 2026

- Reconocimiento en Descubrir reforzado: ahora casa también por el slug
  del enlace guardado (en animeav1.com/media/… va el romaji completo,
  aunque tu título sea corto, como «Chii Fuyo»), por variantes romaji
  (ou/o, shi/si, chi/ti…) y por parecido con umbral alto.
- Temporadas reconocidas como franquicia: «Kusuriya no Hitorigoto 3rd
  Season» se marca «Ya tienes Kusuriya no Hitorigoto» usando las
  relaciones de AniList y la base sin sufijo de temporada; el botón +
  permite añadir esa temporada como entrada separada sin fingir que ya
  la tienes ni duplicar la base. En «Para ti» no se recomiendan
  temporadas de franquicias que ya sigues.
- Vínculo manual: en una tarjeta no reconocida, «¿Ya la tienes?
  Vincular» deja elegir la entrada de tus listas y se recuerda en este
  dispositivo (viaja con el JSON de ajustes, se puede desvincular y no
  toca tus listas ni la sincronización).
- El calendario busca por el slug cuando tu título es corto, y el
  matching casa por tokens significativos compartidos cuando el romaji
  de AniList no coincide literal con el slug de animeav1.com.
- Si tu lista de Anime no está cargada en el dispositivo (sin sesión),
  Descubrir lo avisa claramente y deshabilita el botón + en vez de
  mostrar todo como no reconocido; el indicador de sincronización de
  Anime ya no dice «Sincronizado» sin sesión ni mientras carga.
- Cabecera de Anime sin corte por arriba en escritorio.
- Versión visible 1.2.1 y caché del service worker
  `anime-biblioteca-v7`. Sin cambios de datos ni formatos; no hace falta
  redesplegar el Worker de Cloudflare.

## 1.2.0 — diciembre de 2026

- Transición entre secciones fluida: los paneles vecinos se precargan en
  tiempo ocioso tras arrancar (ya no cargan en mitad del swipe), el gesto
  se pinta como mucho una vez por frame con `translate3d`, el snap sigue
  la velocidad del dedo con física suave y el blur de cristal Aurora se
  apaga solo durante el gesto.
- Descubrir usa los nombres de AnimeAV1: título romaji como principal y,
  si la obra ya está en alguna lista, el nombre exacto que tiene allí
  («Kusuriya no Hitorigoto», no «The Apothecary Diaries»). Se casa por ID
  de AniList y por cualquier título/sinónimo normalizado en calendario,
  recomendaciones y botón de añadir.
- Botón «+» circular de cristal Aurora en las tarjetas (✓ si ya está en
  alguna lista) y selector de lista destino al añadir: todas tus listas
  con su número de series y si la obra ya está en cada una, recordando la
  última elegida para anime y para manga/manhwa/novela. Añadir a una
  lista no activa no cambia la lista activa.
- Menú profesional arriba de Descubrir (Todo · Calendario · Para ti ·
  Temporada · Próxima · Tendencias) que persiste; las secciones y su
  orden de ⚙ siguen mandando dentro de «Todo».
- Corregida la congelación al añadir desde Descubrir e ir a Anime: el
  repintado de la lista ya no ocurre en mitad del swipe; se aplica en
  tiempo ocioso tras la transición y solo si es la lista que se ve, sin
  releer Sheets/D1.
- Versión visible 1.2.0 y caché del service worker
  `anime-biblioteca-v6`. Sin cambios de datos ni formatos; no hace falta
  redesplegar el Worker de Cloudflare.

## 1.1.2 — diciembre de 2026

- Indicador de menú inferior transitorio como navegación por defecto:
  pastilla flotante de cristal Aurora centrada sobre la zona segura
  inferior, con los tres menús en el orden configurado y el activo con
  el degradado carmesí→rosa→violeta. Aparece al abrir la app y al
  cambiar de página (swipe, botones o teclado), se mantiene durante el
  gesto y se desvanece sola tras ~1,2 s; no bloquea toques ni aparece
  sobre diálogos o mientras se escribe. El ⚙ queda flotante.
- Nueva opción en ⚙ → Navegación → Pestañas: «Indicador inferior al
  cambiar» (defecto), junto a pestañas permanentes arriba/abajo y
  ocultas. Migración sin pérdida: quien no había elegido posición pasa
  al indicador; quien tenía pestañas abajo u ocultas las conserva, y la
  elección expresa de arriba se guarda con marca para respetarla.
- El cambio de menú se anuncia a lector de pantalla y con «reducir
  movimiento» el indicador aparece y desaparece sin animación.
- Versión visible 1.1.2 y caché del service worker
  `anime-biblioteca-v5`. Sin cambios de datos ni formatos.

## 1.1.1 — diciembre de 2026

- Estilo Aurora de AnimeAV1 Tracker 1.35.7 en toda la app: la carcasa
  (pestañas como pastilla de cristal y diálogo de personalización),
  Descubrir y Biblioteca adoptan el fondo perla lavanda / tinta
  azulada con resplandores, superficies de cristal translúcidas,
  degradado carmesí→rosa→violeta en pestaña activa, chips y botones
  principales, tarjetas de cristal tintadas, diálogos y menús de
  cristal, en tema claro, oscuro y automático. Antes solo el panel
  Anime llevaba la capa Aurora y el resto quedaba plano.
- Solo presentación: sin cambios de datos, formatos ni
  personalización. Versión visible 1.1.1 y caché del service worker
  `anime-biblioteca-v4`.

## 1.1.0 — diciembre de 2026

- Personalización por panel persistente: el esquema
  `animeBibliotecaPrefsV1` gana la rama `paneles.anime` /
  `paneles.biblioteca` (vista rejilla/lista, columnas automáticas o
  1–8, acciones rápidas activables y ordenables, acciones de los menús
  contextuales y atajos extra), validada en `theme.js` con ids
  conocidos, acciones críticas de menú siempre presentes y atajos sin
  conflictos ni combinaciones reservadas. Las formas antiguas
  (`accionesRapidas.anime`, `menus.biblioteca`, `layout`/`columnas`
  sueltos, atajos extra en la raíz) se migran a la rama nueva al
  guardar, sin perder nada.
- El diálogo ⚙ gana las secciones **Anime** y **Biblioteca** con esos
  controles; en Anime, vista y columnas pueden quedar «como en
  Opciones de Anime» para no pisar el ajuste local del panel.
- La carcasa avisa a todos los paneles con `panel-visible` al cambiar
  de panel o de visibilidad del documento (Biblioteca guarda el
  progreso y suelta el wake lock al ocultarse).
- Versión visible 1.1.0 (diálogo de personalización y manifest) y
  caché del service worker `anime-biblioteca-v3`.
- Documentación de producción: README con actualización sin pérdida de
  datos y rollback, este CHANGELOG y PRIVACY.md.
- Correcciones: validar preferencias parciales ya no borra los atajos
  globales por defecto; `Control+K` ya no se lee como Ctrl+Shift+K en
  Biblioteca.

## 1.0.0 — diciembre de 2026

- App combinada inicial: Descubrir y calendario (AniList), AnimeAV1
  Tracker y Biblioteca (Pdf Reader) en una sola PWA instalable, con
  personalización compartida (orden de paneles, gestos, tema, acento,
  densidad, portadas, tarjetas, secciones de Descubrir, menús y atajos
  globales) y service worker único.
