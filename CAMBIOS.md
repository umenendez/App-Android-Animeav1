# CAMBIOS

Registro de cambios de **AnimeAV1 Tracker**. Este archivo es idéntico en las dos
carpetas (`chrome-extension_AnimeAV1-tracker/` y `android-app_AnimeAV1-tracker/`):
cualquier cambio de comportamiento se anota aquí una sola vez y se copia a las dos.
Cuando una mejora es solo de una plataforma, se indica con **[ext]** o **[PWA]**.

## 1.35.7

### Portadas de miembros de colección sin aplastar **[PWA + extensión]**

- Las portadas de las series dentro de una colección mantienen siempre la proporción **2/3 vertical**, también en ventana pequeña: la rejilla de miembros usa filas `min-content` (como la lista principal), la tarjeta no se estira a la fila y la portada no se encoge dentro de la tarjeta (`flex: none`, ancho completo, imagen absoluta sobre la caja 2/3). Antes se veían más horizontales que verticales.
- Misma protección en la rejilla del posicionador. Comparar (miniatura fija con `flex: 0 0`) y ficha de serie (tamaño fijo) ya estaban protegidos.
- Caché de la PWA `v70`. `WORKER_VERSION` sube a 1.35.7 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.6

### Portadas de miembros de una colección en ventana pequeña **[PWA + extensión]**

- **Carga inmediata al abrir el grupo:** las portadas de las primeras 24 series del diálogo se cargan directamente al abrirlo, sin depender de un observador de visibilidad. En la extensión el observador de la 1.35.4 nacía antes de insertar la lista y de abrir el diálogo, y en la ventana pequeña del popup podía no disparar nunca para las series visibles (solo aparecían al maximizar). Si el grupo es enorme, el resto se carga con un observador creado ya con el diálogo abierto, más un respaldo al hacer scroll dentro del diálogo.
- **Altura útil garantizada:** la zona de series del diálogo reserva sitio para una fila completa de tarjetas y, en ventanas bajas, los campos de edición del grupo se compactan (sin texto de ayuda y con Nombre/Portada en media fila) en vez de aplastar esa zona. La primera fila se ve entera con su portada en un popup de 400×600.
- **Portadas en caché:** si la imagen ya está completa al asignarla (memoria/caché), se marca como lista igualmente; antes podía quedarse invisible esperando un evento de carga que ya no llegaba. Aplica a la lista principal, al diálogo de grupo, a la portada de la colección y al posicionador/ficha.
- Caché de la PWA `v69`. `WORKER_VERSION` sube a 1.35.6 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.5

### Una colección cuenta como una serie en los contadores **[PWA + extensión]**

- **Chips de estado:** la extensión contaba el grupo más cada miembro (también en «Todos»); ahora usa el mismo criterio que la PWA: la colección es un elemento y por estado suma una vez si algún miembro está en ese estado.
- **Estadísticas:** «Anime en total», estados y % de vistos, nota media/valorados, distribución de notas y géneros frecuentes se calculan sobre los elementos principales en ambas versiones: la colección aporta su nota y sus géneros propios una sola vez, no los de cada miembro. «Sin completar» es la unión (una colección con un miembro sin ver y otro dropeado cuenta 1).
- **Panel de géneros:** los conteos por género parten de las mismas cards que se ven (antes contaban grupo y miembros, y con filtro de estado el grupo ni aparecía en la base).
- **Posicionador y separador de empates:** «Tratar grupos como un solo elemento» pasa a ser el valor por defecto y se respeta desde la apertura (antes se cargaban el grupo y sus miembros a la vez); la extensión gana la misma casilla que ya tenía la PWA. Desmarcarla posiciona cada miembro por separado, como antes.
- **Totales de lista:** los mensajes «Importada/añadida/copia creada (N series)» cuentan la colección como una.
- Sin cambios donde el número es de series reales o de la operación: miembros dentro de la colección («N series», desagrupar), avisos de capítulos pendientes, portadas guardadas, filas que se mueven/importan/exportan y la comparación con un amigo (empareja serie a serie; el JSON público no marca colecciones).
- Caché de la PWA `v68`. `WORKER_VERSION` sube a 1.35.5 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.4

### Portadas de colecciones/grupos **[PWA + extensión]**

- **Proporciones correctas:** la portada de una colección se pinta ahora como la de una serie (`object-fit: cover` en la caja 2/3, con fundido y zoom al pasar el ratón), en vez de a tamaño natural recortada. El «Sin portada» y el esqueleto de carga también quedan bien.
- **Clic en la portada abre la colección:** pulsar la portada de un grupo abre el diálogo con sus series, igual que el título. La nota sobre la portada sigue editable sin abrir nada, y en modo agrupar/edición la portada no compite con esos modos.
- **[ext] Series dentro de una colección:** sus portadas ya se ven en la ventana pequeña del popup, sin maximizar. Las tarjetas del diálogo ya no quedan saltadas por `content-visibility` y sus portadas se cargan con un observador propio del diálogo al hacer scroll.
- Caché de la PWA `v67`. `WORKER_VERSION` sube a 1.35.4 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.3

### Botón ⏭ en páginas fuente SPA, segunda vuelta **[PWA + extensión]**

- **[ext]** Escaneo continuo de enlaces de capítulo ya dibujados con MutationObserver (hasta ~60 s o hasta capturar el siguiente), incluidos anterior/siguiente aunque el patrón falle por poco si encajan con la forma del capítulo actual. Los capítulos conocidos se fusionan por origen (tope 2000) y nunca se pierden por un escaneo temprano; un enlace siguiente visto en la página confirma el botón ⏭ al instante. Tras actualizar, recarga la extensión en `chrome://extensions` y la pestaña del capítulo.
- **Reintento rápido [PWA + extensión]:** la caché de comprobaciones pasa a `sigFuente5`; un «no se sabe/no existe» solo bloquea ~60 s y al abrir la app los ⏭ sin confirmar se reevalúan una vez. Sin bajar el listón ante un 404 disfrazado.
- **Diagnóstico [PWA + extensión]:** en Opciones > Otras páginas fuente, cada fuente muestra cuántos capítulos conocidos hay y cuándo fue el último escaneo/comprobación.
- Caché de la PWA `v66`. `WORKER_VERSION` sube a 1.35.3 solo como etiqueta de `/version`; no hace falta redesplegar el Worker.

## 1.35.2

### Botón ⏭ en manhwaweb (Overgeared) **[PWA + extensión]**

- **El número correcto de la dirección:** en URLs tipo `overgeared-_1741374576975-239_01` ya no se suma 1 al sufijo de parte `_01` ni se confunde el identificador largo de la serie con el capítulo: el siguiente es `240_01`. Las recetas ya guardadas que apuntaban al `_01` se corrigen solas, sin rehacerlas; el asistente preselecciona el número correcto.
- **Cáscaras SPA:** si la web dibuja la página con JavaScript («Cargando contenido...»), el capítulo siguiente también se confirma por los datos embebidos en el HTML (JSON con «Capitulo N», la URL del capítulo escapada e imágenes de lectura). Un 404 real o disfrazado sigue sin mostrar el botón.
- La caché de comprobaciones pasa a `sigFuente4` para reevaluar al actualizar. Caché de la PWA `v65`. `WORKER_VERSION` sube a 1.35.2 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.1

### Botón de siguiente capítulo en páginas fuente **[PWA + extensión]**

- **⏭ en manhwas y otras páginas de referencia:** si la web dibuja su lista de capítulos con JavaScript o la pagina, ya no hace falta que la ficha enlace el capítulo siguiente. Al comprobarlo se lee directamente ese capítulo y se confirma que existe por su dirección canónica, el título con el número de capítulo o señales de lectura (imágenes y enlaces anterior/siguiente).
- Prudencia ante páginas de error disfrazadas: un 200 con «404 / no encontrado», o una redirección a la ficha o a la portada de la web, sigue sin mostrar el botón; y sin señales claras tampoco se inventa.
- La caché de comprobaciones pasa a `sigFuente3` para reevaluar al actualizar. Caché de la PWA `v64`. `WORKER_VERSION` sube a 1.35.1 solo como etiqueta de `/version`; no hace falta redesplegar el Worker. Sin cambios de datos ni de protocolo.

## 1.35.0

### Bienvenida con inicio de sesión con Google **[PWA + extensión]**

- **Primera vez sin Sheet obligatorio:** la pantalla de bienvenida ofrece primero «Iniciar sesión con Google» para entrar directamente a tus listas en la nube, sin conectar ninguna hoja. Debajo quedan las alternativas de siempre: conectar una Google Sheet (plegado) y empezar con una lista local sin Google.
- Tras iniciar sesión, si ya tienes listas en la nube eliges una ahí mismo; si no tienes ninguna, creas la primera (nombre editable, precargado «Mi lista») y entras directamente. Si en el dispositivo ya había sesión de nube, la bienvenida lo detecta y no vuelve a pedir login.
- Errores con mensaje y botón «Reintentar» en cada paso, sin duplicar listas al reintentar. Con una lista ya configurada no se ve la bienvenida; cerrar sesión sigue en «Tus listas».
- Caché de la PWA `v63`. `WORKER_VERSION` sube a 1.35.0 solo como etiqueta de `/version`. Sin cambios de datos ni de protocolo: se reutilizan los mensajes de nube existentes.

## 1.34.0

### Indicador de sincronización, copia JSON, duplicados y deshacer **[PWA + extensión]**

- **Puntito de sincronización en la cabecera:** verde «Todo guardado», ámbar pulsante mientras se guarda algo y rojo si una escritura falló o no hay conexión (se limpia con la siguiente escritura que salga bien). Al pasar el ratón o con lector de pantalla dice el estado.
- **Exportar cualquier lista a .json:** también una hoja de Google que no esté en uso, sin cambiar de lista. **Importar en la lista actual fusionando** (Tus listas > «Importar en la lista actual…»): antes de escribir enseña cuántas series son nuevas, cuántas ya existen (se saltan) y cuántas no valen; nunca borra nada. Importar como lista local nueva sigue como antes.
- **Aviso de duplicados al añadir:** si el enlace o el título ya están en tu lista (o el título se parece mucho, sin confundir temporadas: «Frieren» y «Frieren 2» no cuentan como duplicado), pregunta antes de crear otra fila; puedes añadir igualmente o cancelar. Si es la misma serie por enlace, seguir la marca como «Viendo» como hasta ahora.
- **Deshacer:** tras eliminar una serie o moverla a otra lista, el aviso lleva botón «Deshacer» durante unos segundos. Mover varias a la vez no tiene deshacer.
- **Sin banner blanco al pasar el ratón:** las tarjetas ya no enseñan el tooltip nativo con el texto de la serie (título, portada, capas de edición/selección y géneros); se conservan las etiquetas para lector de pantalla y los tooltips de botones y controles.
- Caché de la PWA `v62`. `WORKER_VERSION` sube a 1.34.0 solo como etiqueta de `/version`. Sin cambios de datos; mensajes internos nuevos `EXPORT_LISTA` y `DELETE_SERIE` con `listaId` opcional.

## 1.33.0

### Fila de filtros única, portada clicable y edición en ventana **[PWA + extensión]**

- **Buscador, Géneros, ⏭ y orden en la misma fila siempre:** la fila de filtros ya no envuelve; el buscador se encoge (placeholder «Buscar»), «Géneros» y el orden se truncan si hace falta y el botón ⏭ de pendientes queda fijo en 32 px. Antes, en «Viendo» (con el ⏭ visible) el selector de orden caía a una segunda fila. Cabe a 320 px sin desbordar; las alturas compactas de la 1.32.1 no cambian.
- **Portada clicable:** en modo normal, tocar la portada de una serie abre su ficha en una pestaña nueva, igual que el título (solo enlaces `http:`/`https:`). La nota y los botones ▶/⏭ sobre la portada siguen funcionando sin navegar. En modo agrupar manda la selección y en modo edición, la ventana de edición.
- **Editar en ventana, ya no en la card:** con el modo edición activo (✏️ en cada serie), tocar una serie o su portada abre una ventana con todos sus datos: portada (imagen y URL), título, enlace, último capítulo, nota, estado, géneros, mover a otra lista (con «elegir para mover varias») y eliminar en listas sin Google Sheets. Se guarda solo al cambiar cada campo, como antes, y al cerrar se vuelcan los textos que quedaran pendientes. Las cards de grupo no cambian.
- Caché de la PWA `v61`. `WORKER_VERSION` sube a 1.33.0 solo como etiqueta de `/version` (sin cambio de comportamiento; hay que volver a desplegar el Worker para que lo reporte). Sin cambios de datos ni de protocolo.

## 1.32.1

### Aurora compacta **[PWA]**

- Misma interfaz Aurora, más densa: cabecera en una fila (logo 28 px, iconos 32 px, atajos 24 px), filtros de 32 px con chips de 24 px, menos padding/gap general y cards con estado/género de 28 px. Se recuperan unos 75 px verticales para el listado antes de la primera card. Sin cambios de lógica, datos ni protocolo; claro/oscuro, foco visible, `prefers-reduced-motion` y safe-area intactos.
- Caché de la PWA `v60`. `WORKER_VERSION` sube a 1.32.1 solo como etiqueta de `/version` (sin cambio de comportamiento; hay que volver a desplegar el Worker para que lo reporte).

## 1.32.0

### Interfaz Aurora y arreglo del arranque colgado **[PWA + extensión]**

- **Arreglo «Cargando tu lista…» eterno:** si la app se cerraba durante la sincronización del vínculo hoja↔nube, la clave `config` quedaba apuntando a la hoja mientras la lista activa era la de la nube; al abrir se intentaba cargar la hoja y el inicio de sesión silencioso de Google podía no responder nunca. Ahora al arrancar se reconcilia `config` con la lista activa, el token de Google tiene tiempo máximo (12 s en silencio, 90 s en el selector), la lista de Sheets ya no abre el selector de cuentas sin un toque (enseña el botón de iniciar sesión o la última lista guardada), las peticiones a Sheets tienen timeout de 20 s y un watchdog ofrece «Reintentar» si el arranque tarda más de 20 s. La lista de la nube se sigue mostrando al instante desde el dispositivo aunque el Worker no responda.
- **Sync sin bucles:** el envío a la nube para si una ronda no hace progreso o supera 50 rondas (`NUBE_SIN_PROGRESO`); los cambios quedan pendientes en el dispositivo. Un cambio sin ack del Worker ya no se marca como enviado.
- **Interfaz Aurora:** fondo con profundidad y resplandores carmesí/violeta (perla lavanda en claro, tinta azulada en oscuro), cabecera y filtros de cristal, cards con sombra, brillo y lift al pasar el ratón, portadas con zoom suave, chips/botones con degradado y micro-interacciones, diálogos y paneles con entrada animada, toast y spinner nuevos, scrollbar fina y foco con doble anillo. Entrada escalonada solo de las 18 primeras cards en el primer pintado. Todo respeta `prefers-reduced-motion` (sin animaciones decorativas) y los objetivos táctiles de la 1.31.
- Caché de la PWA `v59`. Sin cambios de datos ni de protocolo: se puede volver a la 1.31 republicando la carpeta anterior.

## 1.31.0

### Seguridad, sincronización sin pérdida silenciosa y PWA **[PWA]**

- **Configuración única:** la dirección del Worker vive en `workerUrl` de `config.js` y `mwProxy` (proxy de portadas) se deriva de él; antes estaba fija en el código y `mwProxy` no existía en `config.js`, así que ese camino nunca se activaba. Si despliegas tu copia, cambia `workerUrl`. Un `config.js` antiguo sin `workerUrl` sigue funcionando con el valor de siempre.
- **URLs seguras:** solo se enlaza/carga `http:`/`https:` (título, último capítulo, siguiente capítulo, portada, comparación, enlace público). Un `javascript:` u otro esquema venido de una lista compartida, un JSON importado o una hoja manipulada se muestra sin enlace activo, sin borrar el dato.
- **Confirmación al compartir/comparar:** Compartir desde Android y los enlaces `?comparar=` ya no registran ni descargan nada automáticamente: piden confirmación con el destino y la acción, y si cancelas se limpian los parámetros de la URL. La comparación limita la descarga a 2 MB y 5.000 series.
- **Nube con ack real:** se usan `resultados`/`conflictos` del Worker nuevo. Si tu edición pierde contra otro dispositivo, la versión perdedora se guarda en el dispositivo, se trae la ganadora, se te avisa y no se reintenta en bucle. Los cambios remotos saltados por un cambio local más reciente se conservan y se aplican si la lista pasa a solo lectura. Con el Worker viejo (sin ack) todo sigue como antes.
- **Push con secreto de dispositivo:** cada dispositivo genera un secreto aleatorio (solo en ese dispositivo) y lo envía al suscribirse, darse de baja y pedir la prueba.
- **Datos locales que no se pierden en silencio:** un JSON corrupto se conserva en una clave de respaldo y se avisa, en vez de convertirse en lista vacía sobrescribible; un guardado que falla por falta de espacio avisa y no se da por guardado.
- **Sheets:** antes de escribir por fila se comprueba que la fila sigue teniendo título (si la hoja se reordenó, avisa en vez de escribir en otra serie). Pendiente documentado: ID estable por serie en columna oculta. Todas las fórmulas `=IMAGE("…")` escapan las comillas igual.
- **PWA:** precache tolerante (un icono 404 ya no impide instalar), apertura sin conexión cae a `index.html`, no se cachean POST, aviso de versión nueva con comprobación de actualizaciones al volver a la app y cada hora, notificaciones que solo abren dentro de la app, manifest con `id`/`scope`, icono `maskable` (mismo `icon512.png` en entrada separada: conviene revisar que el dibujo tolera el recorte circular) y atajos «Pendientes»/«Añadir serie», `theme-color` claro/oscuro, `apple-touch-icon` y descripción. Caché de la PWA `v58`.
- **Rendimiento/UX:** buscador con debounce de 120 ms, `render()` preserva scroll y foco, el panel de géneros no se repinta oculto, `content-visibility` en cards, portadas con `decoding="async"` y «Sin portada» si fallan definitivamente, objetivos táctiles de 40 px en controles principales, foco visible en switches, `aria-controls` y Escape en paneles, `safe-area-inset` y `dvh` en diálogos/toast.
- **Privacidad veraz:** `privacy.html` ya cuenta la nube D1, el enlace público, el push y los proxies de portadas (antes decía que no había servidores ni bases de datos).
- **CSP pendiente a propósito:** propuesta exacta y cómo probarla en el README; no se aplica sin probarla en el despliegue real para no romper el login de Google ni las portadas.
- **Qué probar y vuelta atrás:** lista en el README («Qué probar tras actualizar» y «Vuelta atrás»). Los datos no cambian de formato (campos nuevos aditivos), así que se puede volver a la carpeta anterior republicándola.

## 1.30.3

### Portadas de AnimeFLV que no cargaban en la PWA **[PWA + Worker]**

- **Causa:** `animeflv.net/uploads/…` comprueba el `Referer`. La extensión lo pone con una regla; una PWA no puede.
- Se piden **sin `Referer`** y, si falla, se prueba por el **Worker** (que sí pone el `Referer` de AnimeFLV) y después por proxies de imágenes.
- **Worker (`worker-completo.js`):** la ruta de imágenes sirve también `animeflv.net/uploads/…`. El resto de `animeflv.net` (fichas) no cambia.
  Hay que volver a pegarlo y pulsar **Deploy**, y tener la URL del Worker en `mwProxy` de `config.js` (la misma que ya usas para Manwhaweb).
- Caché de la PWA `v55`.

## 1.30.2

### Portadas intermitentes en la PWA **[PWA]**

- Cada portada se pedía 3-4 veces a la vez (pintar, guardar, predecodificar, verificar) y el CDN rechazaba algunas, por eso
  unas veces salían y otras no. Ahora se descarga **una sola vez**, se guarda y se pinta desde la copia local; descargas simultáneas 4 (antes 6).
- Si una portada falla, se **reintenta hasta 3 veces** con espera creciente (1,5 s, 5 s, 12 s) antes de mostrar «Sin portada».
- Caché de la PWA `v54`.

## 1.30.1

### Portadas de animeAV1 que no cargaban en la PWA **[PWA]**

- **Causa:** la PWA guardaba las portadas como respuestas «opacas» y daba por buena cualquiera (`type === "opaque"`),
  también un error 403/429/5xx del CDN. Esa copia mala se guardaba para siempre y el Service Worker la servía en cada
  carga, así que esa portada ya no salía aunque el CDN respondiera bien después. La extensión no lo sufre porque
  tiene permiso para `cdn.animeav1.com` y solo guarda respuestas `ok`.
- Las copias guardadas se **comprueban**: tras guardar una portada se carga como imagen y, si no lo es, se borra.
- Si una portada falla al pintarla, se **borra su copia local y se pide de nuevo a la red** (una vez) en vez de quedarse en «Sin portada».
- Las imágenes de animeAV1 se piden **sin `Referer`** (como hace la extensión), también al guardarlas, para que el
  anti-hotlink del CDN no rechace algunas.
- `pwa-api.js` usaba la caché `anime-covers-v1` y `popup.js`/`sw.js` la `v2`. Ahora las tres usan **`anime-covers-v3`**; al
  actualizar, el Service Worker borra las antiguas (y con ellas las copias malas). Caché de la PWA `v53`.
- Tras subir la nueva versión hay que abrir la app con conexión una vez (se actualiza sola) y, si alguna sigue sin salir,
  cerrarla del todo y volver a abrirla.

## 1.30.0

### Notificaciones con la app cerrada: capítulos nuevos [PWA + Worker]

- **Qué hace:** el móvil recibe una notificación cuando sale un capítulo nuevo de una serie que tienes en «Viendo», aunque la
  app esté cerrada (antes el contador del icono solo se actualizaba al abrirla). Si salen varias a la vez llega una sola
  notificación; al pulsarla se abre la app. El contador del icono también se actualiza con cada aviso.
- **Cómo activarlo (una vez):**
  1. Vuelve a pegar `worker-completo.js` en el Worker y pulsa **Deploy**. No hace falta tocar D1: las tablas y las claves
     de las notificaciones (VAPID) se crean solas.
  2. **Añade la tarea programada:** en el Worker, Settings > Triggers > **Cron Triggers** > Add > `*/30 * * * *` (cada 30 minutos).
     Sin ella no se envía nada.
  3. En la PWA: Opciones > Series > **Notificaciones con la app cerrada**, acepta el permiso y pulsa
     **Enviar notificación de prueba** para comprobar que llega.
- **Qué series se vigilan:** las que tengas en «Viendo» de la lista que estaba activa al activarlo (el Worker no puede leer tu
  Google Sheet, así que la app le pasa esa lista y por qué capítulo vas). Si cambias de lista, no se mezcla: aparece
  **«Seguir la lista actual»** para cambiar el seguimiento. La lista se actualiza sola al abrir la app, al salir de ella y
  cuando hay cambios.
- **Cuándo avisa:** una vez por capítulo, cuando el último publicado es mayor que el que has visto y que el último avisado.
  Lo que ya estaba publicado al activarlo no genera aviso. Si ves un capítulo desde otro dispositivo (p. ej. con la extensión
  en el ordenador), la app no se entera hasta que la abras, y podría avisarte de un capítulo que ya has visto.
- **Límites:** hasta 200 series por dispositivo y 50 dispositivos por Worker (`PUSH_MAX_SUSCRIPCIONES`). Cada pasada
  comprueba como mucho 30 fichas (`PUSH_MAX_COMPROBACIONES`; el plan gratuito de Cloudflare permite 50 peticiones externas
  por ejecución) y reparte el resto entre las siguientes, así que con muchas series el retraso máximo crece. Una misma
  ficha no se vuelve a mirar hasta pasados 20 minutos. Los dispositivos que no abren la app en 90 días se eliminan.
- **Seguridad:** solo se aceptan suscripciones de los servicios de Chrome/Edge, Firefox y Safari, y solo desde los orígenes
  permitidos (la PWA y la extensión). Los mensajes van cifrados de extremo a extremo (RFC 8291) y firmados con la clave VAPID
  del Worker. El Worker guarda la dirección de notificación del dispositivo y la lista de series seguidas (título, enlace
  y capítulo visto); «Desactivar» lo borra.
- **Rutas nuevas del Worker:** `GET /push/clave`, `POST /push/suscribir`, `POST /push/baja` y `POST /push/prueba`, más la
  tarea programada (`scheduled`). En «Logs» del Worker se ve cada pasada: «Revisión de capítulos nuevos: {…}».
- **Notas:** funciona en Chrome para Android con la PWA instalada (en iPhone solo con la PWA añadida a la pantalla de inicio
  y iOS 16.4 o superior). El ahorro de batería de algunos móviles puede retrasar las notificaciones. La extensión de Chrome no
  cambia: ya tenía sus propios avisos cada 3 horas.
- Extensión `1.30.0` (solo cambia el Worker incluido); caché de la PWA `v52`.

## 1.29.0

### Comparar tu lista con la de un amigo [ext + PWA + Worker]

- **Qué hace:** pega el enlace público de la lista de un amigo y la app la compara con la lista que tienes abierta.
  Sale un diálogo con: series en común, diferencia media de nota, en cuántas coincidís (±1 punto) y cuatro listas:
  **Os gusta a los dos** (8 o más en ambas), **Opináis distinto** (1,5 puntos o más de diferencia),
  **Te recomienda** (series que tu amigo ha visto con 8 o más y que no tienes o tienes pendientes) y
  **Podrías recomendarle** (las tuyas con 8 o más que él no tiene). Cada lista enseña las 6 primeras y un botón
  «Ver las N» para el resto; cada serie abre su ficha.
- **Cómo se usa:**
  - Desde la app: «Tus listas» > **Comparar con un amigo** > pegar el enlace > **Comparar**. Se compara con la lista activa.
  - Desde la página pública: el botón **Comparar con mi lista** abre la PWA con el enlace ya puesto y lanza la comparación
    en cuanto carga tu lista. (Si tienes la PWA instalada, Android puede abrirla en el navegador en vez de en la app:
    en ese caso, copia el enlace y pégalo en la app.)
- **Cómo se emparejan las series:** por la dirección de la ficha (`/media/<serie>`, sin contar el capítulo) y, si no
  coincide, por el título sin tildes ni mayúsculas.
- **Privacidad:** tu amigo no ve nada de tu lista. La comparación se hace en tu dispositivo con lo que su enlace
  público ya muestra (título, portada, nota, estado, géneros y enlace). No se guarda nada.
- **Worker:** hay que volver a pegar `worker-completo.js` y pulsar Deploy. Ruta nueva y pública: `GET /v/<código>.json`
  (los mismos datos que la página, con CORS abierto; si el enlace se revoca, también deja de funcionar).
  Variable opcional **`PWA_URL`**: dirección de la PWA para el botón de la página pública (por defecto
  `https://umenendez.github.io/App-Android-Animeav1/`).
- Extensión `1.29.0`; caché de la PWA `v51`.

## 1.28.0

### Opciones reorganizadas: pestañas y buscador [ext + PWA]

- **Cuatro pestañas** en vez de una lista larga:
  - **Apariencia:** tema, vista, columnas, tamaño y separación de las cards, logo e icono, y «Restablecer apariencia».
  - **Series:** qué se muestra en las cards (nota, estado, género, botón «Siguiente capítulo») y, en «Capítulos y avisos»,
    los avisos de capítulos nuevos (y, en la extensión, cuándo se registra un capítulo).
  - **Datos:** cuenta y hoja de Google, portadas guardadas en el dispositivo y mantenimiento de la hoja
    (buscar portadas que faltan, migrar enlaces de AnimeFLV).
  - **Fuentes:** otras páginas fuente (beta).
- **Buscador de ajustes** arriba: escribe, por ejemplo, «oscuro», «portadas» o «sesión» y salen los ajustes de todas las
  pestañas que coinciden (también busca por sinónimos: «notificaciones», «zoom», «offline»…). Con la tecla Esc se borra.
  El buscador y las pestañas se quedan fijos arriba mientras te desplazas por el panel.
- Se recuerda la última pestaña abierta. El botón «Cambiar de hoja» abre Opciones directamente en **Datos**.
- Los avisos de capítulos ya no están mezclados con «Qué se muestra en las cards».
- El párrafo de ayuda de «Otras páginas fuente» tiene ahora el estilo de texto de ayuda (antes se veía como texto normal).
- No cambia ningún ajuste ni su comportamiento: solo dónde está cada uno. Los mensajes que citaban «Opciones > Otras páginas
  fuente» ahora dicen «Opciones > Fuentes».
- Extensión `1.28.0`; caché de la PWA `v50`.

## 1.27.1

### Página pública con el diseño de la app y listas en ventanas estrechas [ext + PWA + Worker]

- **Página pública del enlace:** ahora usa el mismo diseño que la app: cabecera con el logo, chips de estado con su punto de
  color y contador, tarjetas teñidas según el estado, portada con la franja de color, nota con el degradado rojo → verde,
  estado y géneros en cajitas como en la app, y la misma rejilla (3, 4, 5 o 6 columnas según el ancho). Sigue el modo
  claro/oscuro del dispositivo. Añade filtro por género y el orden por nota «mayor a menor» / «menor a mayor».
  Si una portada no carga, se muestra «Sin portada».
- **Panel «Tus listas» en ventanas estrechas:** cada fila se organiza ahora en dos bloques (nombre con sus etiquetas, y
  botones a la derecha) y se recoloca sola cuando falta sitio, en vez de dejar el engranaje o «Quitar» sueltos. Los nombres
  y los correos ya no se cortan con «…»: se parten en varias líneas. Los formularios de «Compartir» y «Enlace público»
  se adaptan al ancho. Se acabó el desbordamiento horizontal.
- **PWA:** la página ya no tiene un ancho mínimo de 320 px y la cabecera con los iconos baja a una segunda fila si no caben.
- **Worker:** hay que volver a pegar `worker-completo.js` y pulsar Deploy (solo cambia la página pública).
- Extensión `1.27.1`; caché de la PWA `v49`.

## 1.27.0

### Enlace público de solo lectura [ext + PWA + Worker]

- **Qué hace:** desde una lista de la nube tuya puedes generar un enlace que cualquiera abre en el navegador, **sin cuenta
  y sin instalar nada**, para enseñarle tu lista. El Worker sirve una página con las series (buscador, filtro por estado,
  orden por nombre o nota, y modo claro/oscuro según el dispositivo). Se puede revocar cuando quieras.
- **Cómo se usa:** «Tus listas» > ⚙ de la lista de la nube > **🌐 Enlace público** > **Crear enlace público**. Debajo salen
  el enlace y los botones **Copiar**, **Enviar…** (si el dispositivo lo admite), **Abrir**, **Renovar** y **Desactivar**.
  Solo el propietario de la lista ve este botón.
- **Revocar y renovar:** **Desactivar** borra el enlace y deja de funcionar al instante (la página no se guarda en caché).
  **Renovar** crea un código nuevo y el anterior deja de valer, útil si el enlace se ha compartido donde no debía.
  Una lista tiene como mucho un enlace. Al borrar la lista se borra también su enlace.
- **Qué se ve:** título, portada, nota, estado, géneros y enlace de cada serie. No se ve el último capítulo visto, ni con quién
  más compartes la lista, ni tu email. Las series borradas no salen. La página no se puede editar ni da acceso a la API.
- **Seguridad:** el código tiene 192 bits aleatorios (no se puede adivinar), la página lleva `noindex` (los buscadores no
  la indexan) y una política CSP estricta, y todo el texto de la lista se escapa antes de pintarse.
  Las portadas de Manwhaweb se sirven a través del proxy del propio Worker.
- **Worker:** hay que volver a pegar `worker-completo.js` y pulsar Deploy. **No hace falta ningún paso en D1**: la tabla
  `enlaces_publicos` se crea sola la primera vez que se usa. Rutas nuevas: `GET/POST/DELETE /api/listas/:id/enlace`
  (propietario) y `GET /v/<código>` (público). El `worker-completo.js` de la extensión se sincroniza con el de la PWA
  (incluye la consulta de menos de 1.25.0, que la copia de la extensión aún no tenía).
- Extensión `1.27.0`; caché de la PWA `v48`.

## 1.26.0

### Avisos de capítulos nuevos [ext + PWA]

- **Nuevo ajuste «Avisos de capítulos nuevos»** (Opciones, desactivado por defecto).
- **Extensión:** cada 3 horas (y al activarlo) se mira la ficha de cada serie en «Viendo». Si hay capítulos publicados
  que no has visto, sale **una notificación** (agrupada si son varias series; al pulsarla se abre el capítulo siguiente)
  y el icono muestra **el número de series pendientes**. El contador baja solo al registrar un capítulo y el «!» rojo de
  un registro fallido tiene prioridad sobre él. Solo se avisa una vez por capítulo nuevo; al activar el ajuste o cambiar
  de lista se rellena el contador sin notificar lo que ya estaba pendiente. Sin conexión no se toca nada.
- **PWA:** al abrir la app se actualiza el contador (en el icono de la app, donde Android lo admita, y sobre el botón ⏭).
  Avisos con la app cerrada exigirían notificaciones push y una tarea programada en el Worker: no incluido.
- «Restablecer apariencia» no desactiva los avisos.
- Extensión `1.26.0`; caché de la PWA `v47`.

## 1.25.0

### Sincronización más rápida [ext + PWA]

- **La lista de la nube se abre al instante.** Antes esperaba a que terminara la sincronización con la nube (hasta 8 s
  si la conexión era mala) antes de enseñar nada. Ahora se muestra enseguida lo guardado en el dispositivo, la
  sincronización corre en segundo plano y la lista solo se repinta si llegó algo nuevo.
- **Vínculo hoja ↔ nube: de decenas de peticiones a 4.** Los cambios se escribían en la hoja serie a serie (varias
  peticiones a Google por cada una; 33 cambios eran 40 peticiones, ~10-15 s). Ahora se envían en lote: 4 peticiones
  fijas sea cual sea el número de cambios. Además la nube y la hoja se leen a la vez, la nube no se vuelve a
  sincronizar si acaba de hacerse al abrir la lista, y tras sincronizar la pantalla se repinta sin volver a la red.
  Si a la pestaña le faltan filas para añadir series, se amplía sola.
- **Cambios de otros dispositivos sin recargar.** Con una lista de la nube abierta se comprueba al volver a la
  ventana y cada 30 s mientras está a la vista (no interrumpe si estás escribiendo o moviendo series).
- **Tus cambios salen antes:** se envían 0,5 s después de editar (antes 1,5 s) y, en la PWA, al salir o ocultar la app.
- **Tiempo máximo de 15 s por petición al Worker.** Una petición colgada ya no bloquea la sincronización de esa lista.
- **Worker:** una consulta menos a la base de datos en cada petición (comprobar el acceso a la lista). Opcional:
  para aprovecharlo, vuelve a pegar `worker-completo.js` y pulsa Deploy.
- Extensión `1.25.0`; caché de la PWA `v46`.

## 1.24.0

### Corrección: lista de la nube borrada desde otro dispositivo [ext + PWA]

- Si una lista de la nube estaba añadida en dos dispositivos y la borrabas desde uno, en el otro «Quitar» fallaba
  con «Lista no encontrada» y no había forma de quitarla. Ahora, si la lista ya no existe en la nube, el borrado
  se da por hecho y se quita del dispositivo; y al abrirla aparece el aviso «Esta lista ya no existe en la nube»
  con el botón «Quitar de este dispositivo». Ya no se reintenta enviar cambios de una lista que no existe.

### Vincular una hoja de Google con una lista de la nube [ext + PWA]

- **Qué hace:** mantiene iguales, en los dos sentidos, una hoja de Google Sheets y una lista de la nube. Así la
  lista de la nube se usa en cualquier dispositivo sin iniciar sesión en Google Sheets, y la hoja se puede seguir
  editando directamente en el documento: lo que cambies allí llega a la nube, y lo que cambies en la nube llega a la hoja.
- **Cómo se usa:** en «Tus listas», menú ⚙ de la hoja o de la lista de la nube > **🔗 Vincular…** y eliges la
  pareja. También al usar **«A la nube»** en una hoja se ofrece dejar la copia vinculada. Una vez vinculadas
  aparece la etiqueta 🔗 con el nombre de la otra, y en el ⚙ **🔗 Sincronizar** (ahora) y **Desvincular**.
- **Cuándo se sincroniza:** al abrir cualquiera de las dos listas en un dispositivo que tenga sesión de Google
  Sheets, en segundo plano y sin ventanas. En los dispositivos sin acceso a la hoja, la lista de la nube
  funciona igual y su contenido llega a la hoja la próxima vez que un dispositivo con acceso la sincronice.
  En la PWA, la sesión de la hoja se renueva sola mientras la usas, también con la lista de la nube abierta.
- **Reglas:** cada serie se identifica por su enlace (o por su título si no tiene). Si solo cambia un lado, el cambio
  pasa al otro; si cambian los dos a la vez, gana la hoja. Una serie que solo está en un lado se añade al otro; si
  la borras en un lado, se borra en el otro. La primera vez, las series que falten en una se añaden a la otra.
- **Seguros:** si una sincronización fuese a borrar de golpe una parte grande de la lista (por ejemplo, la hoja aparece
  vacía por un error), se detiene y avisa sin tocar nada. Si falla la escritura de alguna serie, se reintenta en la
  siguiente sincronización. Cada lista solo puede estar vinculada con otra; una lista de la nube de solo lectura no se
  puede vincular.
- Extensión `1.24.0`; caché de la PWA `v45`.

## 1.23.0

### Registrar al terminar de ver y proponer «Visto» al acabar una serie

- **Cuándo se registra un capítulo [ext]:** nuevo ajuste en Opciones > Registro de capítulos.
  «Al abrir el capítulo» (como hasta ahora) o «Al terminar de verlo»: se guarda como último visto cuando
  llegas al 80 % del vídeo. Si el reproductor está en otro dominio y la extensión no puede medirlo, cuenta tras
  15 minutos con la pestaña visible. Si cambias de capítulo o cierras antes de llegar, no se registra. Vale
  también para las otras páginas fuente (beta). Por defecto sigue siendo «al abrir».
- **Cambio de capítulo sin recargar [ext]:** animeav1.com es una web de una sola página; ahora la extensión detecta
  el paso de un capítulo al siguiente aunque no se recargue la página (antes solo registraba al cargarla).
- **Estado «Visto» automático (propuesta) [ext + PWA]:**
  - En animeav1.com, al terminar de ver el último capítulo publicado de una serie que la ficha marca como
    terminada y que está en «Viendo», aparece una tarjeta: «¿La marcas como Visto?» (Sí / Ahora no). «Ahora no»
    se recuerda para ese capítulo; la X o Esc lo vuelven a preguntar la próxima vez.
  - En las cards (extensión y PWA), las series en «Viendo» con el último capítulo publicado visto y la serie
    terminada muestran el botón «✔ Terminada: marcar como Visto».
  - Solo se propone si la ficha indica claramente que la serie ha terminado; si no se sabe, no se propone nada.
    El texto que se busca está en `estadoEmisionDeHtml` (`background.js` y `pwa-api.js`).
- Extensión `1.23.0`; caché de la PWA `v44`. Archivo nuevo en la extensión: `visto.js`.

## 1.22.0

### Listas en la nube en la extensión de Chrome **[ext]**

La extensión ya tiene el mismo tipo de lista que la PWA (1.21.0): se guarda en tu cuenta, se ve en
la extensión y en la PWA a la vez y se puede compartir con otras cuentas de Google.

- **Tus listas > Listas en la nube:** iniciar sesión, crear una lista vacía, ver tus listas de la
  nube y añadirlas a este dispositivo. En cada lista de Sheets o local aparece **«A la nube»** (sube
  una copia; la original no se toca) y en las tuyas de la nube **«Compartir»** por email (edición o
  solo lectura). «Quitar» la saca solo de este dispositivo; si eres el propietario puedes además
  borrarla de la nube. Una lista compartida como solo lectura no se puede editar.
- **Sincronización:** igual que en la PWA (mismo formato y mismas reglas: gana el cambio más reciente,
  los borrados llegan a los demás dispositivos). Cada cambio se envía a los ~1,5 s y al abrir la lista
  se descarga lo nuevo. Sin conexión todo se guarda en la extensión y se reintenta cada minuto
  (alarma de Chrome) y al arrancar el navegador. Las series que abres en animeav1.com se registran
  igual en una lista de la nube, y el símbolo «Viendo» de la portada sigue a esa lista.
- **Login:** botón «Continuar con Google» (ventana de Google, solo identificación: sin permisos
  sobre Drive ni Sheets). El Worker lo canjea por su propia sesión de 60 días. El Sheets sigue
  usando su inicio de sesión de siempre.
- **Menú de engranaje por lista** (también en la extensión): cada fila muestra nombre, etiquetas,
  «Usar», «Borrar/Quitar» y ⚙, que despliega Subir, Bajar, Nombre, Fijar, A la nube/Compartir y Exportar.
- **Puesta en marcha (una sola vez):**
  1. Vuelve a pegar `worker-completo.js` en el Worker y pulsa Deploy: ahora admite por defecto el
     origen de la extensión (`chrome-extension://cmlaaboekekgplbjbocbjmplnnmjjjpa`). Si usas la
     variable `ORIGENES_PERMITIDOS`, añádelo a la lista.
  2. En Google Cloud Console > Credenciales > tu cliente OAuth de tipo **Aplicación web** (el mismo
     que usa el Worker como `GOOGLE_CLIENT_ID`) > «URIs de redireccionamiento autorizados», añade
     `https://cmlaaboekekgplbjbocbjmplnnmjjjpa.chromiumapp.org/`. (La propia extensión muestra esta
     dirección en «¿Google da un error al iniciar sesión?».)
  3. Recarga la extensión en `chrome://extensions`: añade el permiso «alarms» y el acceso al Worker.
- Si cambias de Worker o de cliente OAuth, se editan las constantes `NUBE_WORKER_URL` y
  `NUBE_CLIENT_ID` al principio de `background.js`.
- Versión `1.22.0`.

## 1.21.1

### Tus listas: menú de engranaje y botón de Google integrado **[PWA]**

- **Engranaje por lista:** cada fila de «Tus listas» muestra ahora solo el nombre, las etiquetas,
  «Usar», «Borrar/Quitar» y un icono de engranaje ⚙. Al pulsarlo se despliegan Subir, Bajar,
  Nombre, Fijar, A la nube (o Compartir en tus listas de la nube) y Exportar. Ya no se salen
  botones por la derecha de la pantalla. El menú se queda abierto al subir/bajar una lista.
- **Botón de inicio de sesión de Google** (Listas en la nube): sustituye al botón blanco estándar
  por uno con el estilo de la app (tema claro/oscuro, mismos bordes y colores). Por debajo sigue
  siendo el inicio de sesión oficial de Google, así que no cambia nada en el Worker.
- Caché de la PWA `v43`.

## 1.21.0

### Listas en la nube (Cloudflare D1) **[PWA]**

Un tercer tipo de lista, además de Google Sheets y las locales (.json): se guarda en tu cuenta,
se ve en todos tus dispositivos y se puede compartir con otras cuentas de Google.

- **Cómo funciona:** es una lista local (funciona sin conexión) con una capa de sincronización.
  Cada cambio se envía al Worker a los ~1,5 s; al abrir la lista se descarga lo nuevo. Si dos
  dispositivos tocan la misma serie gana el cambio más reciente. Los borrados también llegan a
  los demás dispositivos. Sin conexión todo se guarda en el dispositivo y se envía al volver internet.
- **Login:** botón «Iniciar sesión con Google» (solo identificación, sin permisos sobre Drive ni
  Sheets). El Worker valida el token de Google y entrega su propia sesión, que dura 60 días, así
  que no hay que volver a entrar cada hora. El permiso de Sheets sigue siendo independiente.
- **Tus listas > Listas en la nube:** iniciar sesión, crear una lista vacía, ver tus listas de la
  nube y añadirlas a este dispositivo. En cada lista de Sheets o local aparece **«A la nube»**
  (sube una copia; la original no se toca). En las tuyas de la nube, **«Compartir»** por email con
  permiso de edición o solo lectura (quitar acceso cuando quieras).
- **Quitar una lista de la nube:** «Quitar» solo la saca de este dispositivo; si eres el
  propietario puedes además borrarla de la nube para todos (aviso aparte, no se puede deshacer).
- Una lista compartida contigo como **solo lectura** no se puede editar desde este dispositivo;
  si el propietario cambia tus permisos, se actualizan solos al abrir la lista.
- Exportar a .json funciona también con las listas de la nube (no se exportan los datos internos
  de sincronización).
- **Worker (`worker-completo.js`):** nuevas rutas `/api/...` con su propio CORS restringido
  (variable `ORIGENES_PERMITIDOS`; por defecto solo `https://umenendez.github.io`). Requiere un
  binding D1 llamado `DB` (esquema en `schema.sql`) y los secrets `GOOGLE_CLIENT_ID` y
  `SESSION_SECRET`. Lo anterior (proxy de scraping, portadas y login de Sheets) no cambia.
- **Portadas de Manwhaweb:** arreglado el bloqueo anti-hotlink (Cloudflare) pidiendo la imagen a
  través del Worker con el `Referer` correcto. Sustituye a la limitación indicada en 1.20.2:
  se configura con `mwProxy` en `config.js` (la URL base del Worker).
- Los géneros del catálogo siguen guardándose por dispositivo (se reconstruyen con las series).
- Caché de la PWA `v42`.

## 1.20.2

### Portadas de otras webs y pegado de páginas fuente en la PWA **[PWA]**

- Las portadas leídas de otras webs que vienen con `http://` se pasan a `https://`: la PWA
  (https) bloquea las imágenes `http` y salían sin portada. También se corrige al pintar las
  que ya estaban guardadas así en la lista.
- Nuevo botón **«Pegar del portapapeles»** en Opciones > Otras páginas fuente: lee lo copiado
  en la extensión («Copiar páginas fuente para la PWA») e importa de una vez. El cuadro de
  texto y «Pegar páginas fuente» siguen ahí por si el navegador no deja leer el portapapeles.
- Caché de la PWA `v37`. Si la app instalada no muestra la sección, hay que subir esta versión
  a GitHub Pages y abrir la app con conexión (el Service Worker se actualiza solo).
- **Limitación:** una PWA no puede poner el `Referer` a una imagen (no existe «Permitir
  imágenes» como en la extensión). Se piden sin `Referer`; si el servidor de portadas exige el
  de su web, esa portada no carga en la PWA (se puede pegar otra URL a mano en el modo edición).

## 1.6.2

### El separador de empates ya no se bloquea: se permiten notas repetidas

**El error.** Al separar las series que comparten nota, el reparto buscaba hueco
libre entre las series vecinas, dejando **fuera** la décima pegada a cada una. Si
el empate estaba encajonado entre dos vecinas contiguas, el hueco era de una sola
décima y no cabía nada: el separador terminaba siempre en «Sin cambios de nota —
Entre las notas vecinas no queda ninguna décima libre, así que no se puede
separar sin tocar otras series».

Con tus datos, por ejemplo, un grupo de 8.0 entre una serie de 7.9 y otra de 8.1:

| escalones | antes | ahora |
|---|---|---|
| 3 | 8.0, 8.0, 8.0 (sin cambios) | 8.1, 8.0, 7.9 |
| 5 | 8.0, 8.0, 8.0, 8.0, 8.0 (sin cambios) | 8.1, 8.1, 8.0, 8.0, 7.9 |
| 9 | 9 veces 8.0 (sin cambios) | 8.1 ×3, 8.0 ×3, 7.9 ×3 |

**La causa era una confusión entre repetir y cruzar.** El reparto trataba la nota
de la vecina como un muro que no se podía tocar. Pero compartir nota con una
serie vecina no contradice el orden que la hoja ya respeta: solo lo contradice
**pasarse**. Repetir es justo lo que hace este separador por definición (para eso
existe, para desempatar usando empates).

**El arreglo.** El hueco libre va ahora de la nota de la vecina inferior a la de
la superior, **ambas incluidas**. Cruzarlas sigue siendo imposible;encerlas no.
Como la nota original siempre queda dentro del hueco, con dos o más escalones
siempre hay algún cambio, así que la pantalla «Sin cambios de nota» ya no
significa «no se puede separar», sino solo «has dicho que todas te gustan igual».

**Lo que no cambia:** el orden interno de tus comparaciones se respeta siempre,
las notas siguen con una sola decimal dentro de 0.1-10, y ninguna serie de fuera
del grupo baja o sube de sitio.

Comprobado simulando 36 711 listas reales y repartos de 1 a 12 escalones: **cero
fallos** en los cuatro invariantes (orden interno, no cruzar a las vecinas,
escala 0.1-10, y cambio siempre presente con 2+ escalones). El caso «Sin cambios»
pasaba en 60 de 60 000 repartos sintéticos del código anterior y en **0** ahora.

Los textos de las pantallas se ajustan: el aviso de hueco comprimido explica que
compartir nota está permitido y cruzar no, y el resumen de éxito dice que las
notas pueden coincidir con las de otras series sin cruzarlas.

## 1.6.1

Cinco correcciones: cuatro de la lista, el buscador y las notas, más una fuga de
memoria que solo afectaba a la extensión. Ninguna cambia el funcionamiento del
posicionador ni el formato de los datos.

### Escribir en el buscador era lento (O(series × géneros))

`renderPanelGeneros()` contaba los géneros con un `filter` por género, es decir
O(series × géneros), y `render()` lo llama en cada tecla del buscador. Con 500
series y 40 géneros eran ~20 000 `parseGeneros` por pulsación.

Ahora hay `contarGeneros()`, que recorre la lista una sola vez y devuelve el
recuento de todos los géneros a la vez:

| series × géneros | antes | ahora | más rápido |
|---|---|---|---|
| 100 × 20 | 1,72 ms | 0,11 ms | 15,8× |
| 500 × 40 | 16,38 ms | 0,53 ms | 31,1× |
| 1000 × 60 | 52,79 ms | 1,07 ms | 49,5× |

Se comprobó que el recuento nuevo da **exactamente** el mismo número que el
antiguo, incluidos los géneros repetidos dentro de una misma serie y las series
sin género (0 discrepancias en 24 000 comparaciones).

Además `normalizar()` (el quitacentos y minúsculas de la búsqueda) ahora
memoiza su resultado por texto, así que escribir en el buscador no vuelve a
descomponer Unicode toda la lista en cada pulsación.

### Las series sin nota cambiaban de sitio según cómo ordenaras

Al ordenar por nota, una serie sin nota se leía como un **0**. Con «mayor a
menor» eso la dejaba al final, pero con «menor a mayor» la ponía **la primera**,
como si fuera la peor de todas, y además la mezclaba con una nota 0 real.

Una serie sin nota no está en la escala, así que ahora va **siempre al final** en
los dos sentidos, igual que ya hacía el selector del posicionador. De paso se
elimina una copia innecesaria de la lista (`lista.slice()` sobre un array que
acaba de crear `filter`).

### Las notas entre 0.1 y 0.4 desaparecían de las estadísticas

El gráfico de distribución de notas agrupaba por `Math.round(nota)`. Los valores
de 0.1 a 0.4 redondean a 0, y el cubo 0 no se pinta (porque 0 no es una nota
posible, desde 1.5.9), así que esas series desaparecían del gráfico. Con 10 series
valoradas por debajo de 0.5 el gráfico salía **vacío**, y el total pintado no
cuadraba nunca con «N valorados».

Esas notas ahora cuentan en el cubo 1, el más bajo que existe. El total pintado
vuelve a cuadrar siempre.

### `notaRedondeada()` podía devolver un 0 imposible

Su suelo era `Math.max(0, n)`, así que una nota de 0.04 (posible si la hoja trae
un valor raro) se redondeaba a 0, una nota que desde 1.5.9 significa «sin
valorar» y no debería escribirse nunca. El suelo ahora es 0.1.

Comprobado sobre 50 000 notas válidas: **cero diferencias** para cualquier valor
igual o mayor que 0.1. Solo cambian los valores por debajo de 0.05, que antes
producían un 0.

### Fuga de memoria en las portadas de la extensión **[ext]**

Cada portada de la lista se guarda como un `objectURL` en `portadaMem`. Esos
blobs nunca se revocaban, así que «Borrar portadas» liberaba la caché pero
dejaba todos los blobs retenidos, y una sesión larga (el posicionador va
precargando portadas) llegaba a acumular cientos.

Ahora `liberarPortadasMem()` revoca cada `objectURL` antes de vaciar el mapa, y
el mapa se acota a 200 entradas revocando las más antiguas. Las ya pintadas no se
rompen: una imagen `<img>` ya decodificada sigue funcionando aunque se revoque
su `objectURL`.

La PWA no tenía este problema: guarda URLs, no blobs, y delega los bytes en la
caché del navegador.

## 1.6.0

### El posicionador deja de saltarse al extremo de la escala

Este es el cambio de comportamiento más grande desde que existe el minijuego de
posicionamiento, así que conviene explicar bien qué pasaba.

**El problema.** Cuando la serie que estás posicionando quedaba **por encima de
todas** las ya valoradas (o por debajo de todas), el algoritmo no estimaba nada:
devolvía directamente un **10** o un **0.1**. Es decir, una sola comparación del
tipo «esta es mejor que la de 8.0» bastaba para decir que la serie era «la mejor
de todas». Con 100 series valoradas casi nunca se llegaba a ese caso, así que
pasaba desapercibido; pero con una lista corta, muy dispersa, o con muchas notas
iguales, era el resultado más frecuente.

**La solución.** Ahora se aplica en todos los casos la misma regla que ya se
usaba en el resto del posicionador: la serie se sitúa **en el centro del hueco
libre** que queda entre las dos notas vecinas. Si está por encima de todas, el
hueco va de la nota más alta a 10 y sale el punto medio de ese tramo; si está por
debajo de todas, el hueco va de 0.1 a la nota más baja. El extremo de la escala
solo se usa cuando de verdad no cabe nada más.

**Medido.** Simulé el algoritmo completo con las dos versiones, respondiendo en
cada partida como si el usuario acertara siempre, sobre listas sintéticas de
distintas formas (notas continuas, notas discretas, muy agrupadas, todas
iguales, todas altas, todas bajas):

| Tipo de lista | Error medio antes | Error medio ahora |
|---|---|---|
| 100 series, notas continuas | 0.01 | 0.01 |
| 20 series, notas continuas | 0.21 | 0.18 |
| 20 series, notas discretas | 0.40 | 0.38 |
| 20 series, agrupadas | 1.24 | 1.21 |
| Todas a 8.0 | 3.46 | 1.60 |
| Todas entre 8.5 y 10 | 3.33 | 1.77 |
| Todas entre 0.1 y 0.8 | 4.15 | 2.21 |

En los casos donde la búsqueda se queda sin referencias útiles (listas cortas o
muy concentradas) el error se reduce a menos de la mitad; en los casos densos no
cambia, porque ahí el hueco entre vecinas ya es de una décima y no había nada que
mejorar. Nunca empeora.

### Otros cambios en el posicionador

- **El resultado dice dónde encaja.** La pantalla final ahora muestra la vecina
  más próxima por encima y por debajo («Quedaría por encima de «Frieren» (8.0) y
  por debajo de «Vinland» (7.5)»). Antes solo decía el puesto, y para comprobar
  que el resultado era el esperado había que volver a comparar a mano.
- **La comparación recuerda la nota anterior.** Si la serie ya tenía nota, en la
  pantalla de comparación aparece junto a la estimación («Estimación: 7.8 ·
  antes 7.0»). Así se puede responder «igual que antes» sin tener que buscar una
  serie con la nota antigua.
- **El intervalo en vivo ya no enseña un 0.** La cabecera decía «Entre 0.0 y …»
  cuando no había ninguna serie por debajo, aunque desde la 1.5.9 el 0 está
  reservado para «sin valorar» y nunca puede ser el suelo de una nota.
- **Cuando no cabe ninguna décima, se repite la nota de abajo.** Antes se repetía
  la de la serie que el usuario acababa de decir que era *peor*, lo que
  contradecía la respuesta recién dada. Si ese lado no tiene ninguna serie
  valorada, se usa el extremo de la escala, que no genera ningún empate real.
- **Limpieza.** Se ha eliminado estado que se escribía y nunca se leía
  (`calcularPosicionFinal`, `gruposFinales`, `posicionFinal`,
  `finalizadoPorComparaciones`, `rated` y el `Map` `working`), y `elegirRivalPara`
  ya no copia el grupo entero en cada sondeo cuando no hay series saltadas.

## 1.5.9

### El 0 ya no es una nota: significa "sin valorar"

- **Una puntuación de 0 se muestra como «-».** Antes una serie con 0 en la hoja
  aparecía con un 0 rojo en la esquina de la portada, indistinguible de una
  valoración mínima real. Ahora el campo queda vacío y se ve el guion.
- **El 0 no cuenta como nota en ninguna estadística.** La nota media y la
  distribución lo trataban como si fuera una valoración, así que una hoja con
  muchas series sin valorar tenía la media arrastrada hacia cero. Ahora el
  «N valorados» de la media no las incluye y la casilla «0» de la distribución ya
  no se pinta, porque esa nota no existe.
- **Escribir un 0 a mano equivale a borrar la nota.** Si tecleas 0 en el campo de
  la tarjeta, se guarda como celda vacía en la hoja, que es lo que significa
  "sin valorar". El backend (`background.js` y `pwa-api.js`) también lo normaliza,
  así que un 0 enviado por cualquier otra vía no llega a escribirse en la hoja.
- **El mínimo de la escala es 0.1.** El posicionador, al decidir que una serie
  queda por debajo de todas las demás, laaba en 0 y se guardaba como si fuera
  "sin valorar" en lugar de como la peor nota posible. Ahora satura en 0.1, igual
  que ya hacía «Separar notas iguales» con su suelo.
- El campo pasa a `min="0.1"` y suayuda indica «Vacío o 0 = sin valorar».

Las notas que ya tuvieras a 0 en la hoja se muestran como «-» desde el primer
momento, sin necesidad de reescribirlas. Si quieres limpiarlas de la hoja,
edita la celda y déjala vacía una vez.

## 1.5.8

### Correcciones

- **"Separar notas iguales" ya no incluye series marcadas como "Sin ver".** La
  PWA heredaba la lista del posicionador, que no filtra por estado, así que una
  serie sin ver podía aparecer en un grupo de empates. Ahora ambas apps usan el
  mismo filtro (`seriesParaSeparar()`): se excluyen "Sin ver" y las que no tienen
  fila ni título. Siguen entrando el resto de estados (Visto, Viendo, Por ver,
  Dropeado…).
- **"Iniciar sesión con Google" funciona en la extensión.** El popup enviaba un
  mensaje `LOGIN` que `background.js` no atendía, así que el botón no hacía nada
  cuando la sesión había caducado. Ahora pide el token de forma interactiva, con
  el mismo contrato que el `case "LOGIN"` de la PWA.
- **El puesto final se cuenta sobre las notas ya redondeadas.** Antes se
  comparaba el valor sin redondear, así que con una nota como 8.04 la pantalla
  final podía indicar un puesto distinto del que corresponde a lo que se ve.
- **La nota estimada en vivo usa el mismo cálculo que la nota final.** Cuando no
  cabía ninguna décima entre las vecinas, se mostraba el punto medio redondeado y
  luego se guardaba otra cosa.

### Mantenimiento

- El repositorio incluye `check-paridad.py`, que compara los cuerpos de las
  funciones compartidas de los dos `popup.js` y avisa si divergen. Ejecuta
  `python3 check-paridad.py` antes de cerrar un cambio que toque la lógica del
  posicionador o del separador de empates.
- `sw.js` sube a `animeav1-pwa-v14` e incluye `register-sw.js` y `privacy.html`
  en la lista `CORE` para que también se puedan servir sin conexión.

## 1.5.7

### Posicionar serie y separar notas iguales (paridad con Android/PWA)

- **Nota estimada correcta al terminar:** si se salta todo y no hubo ninguna
  comparación, se conserva la nota actual de la serie (o 5.0 si no tenía). Antes
  acababa en 10.0.
- **Al guardar solo cambia la nota de esa serie.** Las notas de las referencias
  son anclas: ya no se reajustan para "fabricar" huecos en la escala. Si la nota
  nueva coincide con la de otras series, se avisa y se sugiere usar «Separar notas
  iguales».
- **Separar notas iguales ya no salta de escala:** el reparto de décimas se
  limita al hueco entre la nota vecina inferior y la superior. Antes buscaba un
  bloque libre global, así que una serie con 9.0 podía acabar con 2.x.
- **"Me gustan igual" se respeta:** las series marcadas como iguales comparten
  escalón y conservan la misma nota final.
- Si no caben todas las posiciones en el hueco, algunas series siguen empatadas
  (con aviso de cuántas décimas hay disponibles) en lugar de cancelar la
  operación.
- ~~Cuando no queda ninguna décima libre, se indica que no se puede separar sin
  tocar otras series.~~ **Corregido en 1.6.2**: ya no puede darse ese caso; el
  reparto puede compartir la nota de las vecinas.
- Los grupos se forman con la nota redondeada a una décima (antes una nota como
  8.04 se quedaba fuera del grupo).

## 1.5.6

- **Añadir por enlace reconoce serie y episodio:** vale tanto
  `https://animeav1.com/media/black-clover-2nd-season` como
  `https://animeav1.com/media/black-clover-2nd-season/1` (también con `www.`,
  sin `https://`, con `/` final, `?parámetros` o `#`). Siempre se guarda el
  enlace de la ficha de la serie y el título y la portada salen de ella. Si se
  pega un episodio, se guarda como último capítulo.
  - Si la serie ya está registrada: con un enlace de episodio se deja como
    "viendo" y se actualiza el último capítulo; con el enlace de la ficha avisa
    de que ya existe.
  - Si parece otra temporada de una registrada, pregunta "¿Es la misma serie?"
    (también en el popup de la extensión).
- **"¿Es la misma serie?"**: si el anime que pegas parece otra temporada/parte de
  uno ya registrado (2nd/3rd Season, Season 2, Temporada 2, Segunda Temporada,
  Part/Cour/Parte 2, Final Season, numerales romanos, subtítulos…), pregunta una
  sola vez mostrando la portada registrada. "Sí" marca la serie existente como
  viendo (y guarda el último capítulo si el enlace era de un episodio) y recuerda
  la respuesta; "No" la registra como serie aparte.

## 1.5.5

- **Lista principal con portadas rápidas:** usa el mismo sistema que el
  posicionador (caché local → memoria → imagen), sin la doble descarga de antes.
  Al volver a filtrar u ordenar, las portadas ya vistas aparecen al instante.
  En la PWA se predecodifican antes de pintarse.
- **El popup / la app se abren al instante:** muestran la última lista guardada
  mientras se actualiza desde Google Sheets en segundo plano (aviso
  "Actualizando…"). Si no hay conexión o la sesión caducó, sigue mostrando la
  lista guardada con un aviso y botón "Reintentar" (o "Iniciar sesión" si lo que
  caducó fue la sesión).
- Mientras se actualiza, los cambios por fila se pausan unos instantes para no
  escribir en una fila equivocada si la hoja había cambiado.
- La precarga de portadas guarda copias legibles (no opacas) cuando el dominio
  lo permite.

## 1.5.4

### Posicionar serie y separar notas iguales

- **Portadas mucho más rápidas:** se leen de la caché local (antes solo servía de
  marcador y cada portada se pedía a la red dos veces), con esqueleto animado
  mientras llegan y fundido al aparecer. Las portadas de las siguientes
  comparaciones se precargan mientras decides la actual.
- La cuadrícula de series solo carga las portadas que están a la vista, con un
  máximo de descargas simultáneas.
- **Nota estimada en vivo:** antes se quedaba fija; ahora se actualiza con cada
  respuesta, muestra el rango ("entre 8.0 y 9.0"), las comparaciones que quedan
  aproximadamente y una barra de progreso.
- **Comparación más clara:** las portadas son clicables, los botones dicen
  "Prefiero «serie»" en lugar de un ambiguo "Me gusta más", y hay atajos de
  teclado (← → elegir, = igual, Z deshacer, S saltar).
- **Deshacer** la última respuesta (también tras saltar una serie) y "Corregir
  última respuesta" desde la pantalla final; también en "Separar notas iguales".
- Se prefiere comparar contra series que tienen portada.
- Pantalla final con el puesto resultante ("puesto 12 de 87") y botón "Guardar y
  posicionar otra".
- Selector: Enter en el buscador abre la primera serie, el buscador tiene un
  pequeño retardo para no repintar en cada tecla, contador de series,
  transiciones suaves entre pantallas y un único scroll (el de la cuadrícula).

## 1.5.3

- Al abrir un episodio de una serie relacionada con otra ya registrada (otra
  temporada, parte, arco…), la extensión pregunta una sola vez, dentro de la
  propia página, si es la misma serie.
  - "Sí": marca la serie existente como viendo, actualiza el último capítulo y
    recuerda la respuesta para esa temporada (no vuelve a preguntar).
  - "No": registra la temporada como una serie nueva.
- Reconoce más nomenclaturas: 2nd/3rd Season, Season 2, Temporada 2, Segunda
  Temporada, Part/Cour/Parte 2, Final Season, numerales romanos (II, III, IV…),
  números finales, subtítulos tras ":" o " - " y arcos ("… New World", "…-hen").
- El aviso "¿Es la misma serie?" muestra en grande la portada registrada de cada
  serie candidata (la original, no la de la temporada nueva).
- Corregido: abrir un episodio nunca llegaba a la comprobación de series
  relacionadas (el aviso se confundía con "añadir por enlace" del popup).
- Corregido: el aviso ya no depende de las notificaciones del sistema ni de que
  el service worker siga activo.

## 1.4.4

- Menú de Opciones renovado, con diseño más visual e intuitivo.
- El guardado local de portadas ahora es opcional y configurable.
- Añadida opción para borrar las copias locales de las portadas.
- **[ext]** Menú de Opciones dentro del popup de 480×680.

## 1.4.2

- Tarjetas de anime con tamaño adaptable entre 120 y 155 px según el ancho
  disponible.
- La cuadrícula se reajusta al cambiar el tamaño de la ventana sin permitir
  portadas excesivamente grandes.

## 1.4.0

### Funcionalidades incorporadas desde la versión Android

- **Géneros múltiples por anime**: un anime puede tener varios géneros.
- **Filtro múltiple de géneros** y preferencias persistentes.
- **Gestor de géneros**: añadir, renombrar y eliminar géneros del catálogo.
- **Añadir anime por enlace** desde el popup: obtiene título y portada
  automáticamente.
- **Varias listas de Google Sheets**: guardar varias hojas, cambiar entre ellas y
  quitarlas del selector.
- **Cambio de cuenta de Google** desde Herramientas.
- **Carga/precarga de portadas mejorada**, con varios trabajadores simultáneos.
- Mensajes de error y flujo de inicio de sesión mejorados.

### Compatibilidad con Chrome [ext]

La integración conserva el sistema OAuth de la extensión mediante
`chrome.identity` y el Client ID definido en `manifest.json`. No se utiliza el
OAuth de Aplicación web de la PWA.

La detección automática de episodios mediante `content.js` se mantiene.

### Actualización

- **[ext]** Recarga la extensión desde `chrome://extensions` y vuelve a abrir el
  popup.
- **[PWA]** Vuelve a cargar la app. Si cambiaron los archivos de `CORE`, sube la
  versión `animeav1-pwa-vNN` en `sw.js` para que el service worker purgue la
  caché antigua.
- La hoja configurada anteriormente se conserva. Al abrir el gestor de listas
  por primera vez, la hoja existente se convierte automáticamente en **Mi lista**.