# AnimeAV1 Tracker — PWA

Esta carpeta es la versión PWA de tu extensión de Chrome. Conserva la interfaz de `popup.html` y la gestión de la lista mediante Google Sheets, pero sustituye las APIs de Chrome por APIs web.

## Importante: Google OAuth

Una extensión de Chrome puede usar un OAuth Client ID de tipo Chrome Extension. Una PWA publicada en una web necesita un **OAuth 2.0 Client ID de tipo Aplicación web**.

1. En Google Cloud Console crea/selecciona un proyecto.
2. Activa **Google Sheets API**.
3. En **APIs y servicios → Credenciales**, crea un **ID de cliente OAuth 2.0 → Aplicación web**.
4. Añade como origen autorizado la URL exacta donde vas a publicar esta PWA, por ejemplo `https://usuario.github.io`.
5. Publica esta carpeta en GitHub Pages, Netlify, Cloudflare Pages o tu propio HTTPS.
6. Abre la URL: la primera vez puedes iniciar sesión con Google y usar tus listas en la nube sin hoja, o desplegar la opción de Google Sheet y pegar el enlace de tu hoja (ya no hace falta editar `config.js`). Se guarda en este dispositivo (localStorage).
7. Desde Android, con Chrome, usa **⋮ → Añadir a pantalla de inicio** para instalarla y poder abrirla como una app.

No publiques un `client_secret`: para esta aplicación web solo necesitas el Client ID.

### Inicio de sesión automático

La app intenta iniciar sesión en Google en silencio (sin ventanas ni clics) cada vez que se abre, usando la sesión que ya tengas en el navegador. Si Google no puede confirmarlo en silencio (primera vez, sesión caducada más allá de una hora o permiso revocado), pedirá el consentimiento una vez. Esto es una limitación del propio sistema de login de Google en apps instaladas, no algo que se pueda eliminar del todo.

## Qué funciona

- Interfaz y tema claro/oscuro/automático.
- Lista y filtros.
- Edición de nota, estado, género, portada, título, enlace y último capítulo.
- Google Sheets mediante OAuth.
- Caché de portadas en el dispositivo.
- Buscar portadas que faltan.
- Migrar enlaces AnimeFLV → AnimeAV1.
- Instalable como PWA desde Android.
- Se abre al instante con la última lista guardada y se actualiza en segundo plano.
- Listas locales sin Google Sheets: se guardan en el dispositivo, se pueden crear vacías o importar desde un `.json`, exportar a `.json` (mismo formato que la extensión), añadir series a mano y eliminarlas. No necesitan Client ID ni sesión de Google.
- Cada lista tiene su propio catálogo de géneros.
- Panel de Opciones personalizable: tema, número de columnas, tamaño y separación de las cards, y qué se muestra en ellas (nota, estado, género y el botón ⏭ «Siguiente capítulo»). Se guarda en el dispositivo.
- Vista en lista (Opciones > Apariencia > Vista) y filtro «Pendientes» (series en «Viendo» con capítulos publicados que aún no has visto).
- Logo de la cabecera personalizable (Opciones > Apariencia > Logo e icono) importando una imagen. El icono de la pantalla de inicio lo fija Android al instalar y no se puede cambiar desde la app.
- Compartir desde Android: en un capítulo de animeav1.com, Compartir → AnimeAV1 Tracker pide confirmación y, si aceptas, lo registra (serie nueva o «Viendo» + último capítulo). Requiere la PWA instalada; si no aparece en la lista de Compartir, desinstálala y vuelve a instalarla.
- Atajos de la app instalada (mantener pulsado el icono): «Pendientes» y «Añadir serie».
- Otras páginas fuente (beta): las recetas se crean en la extensión («Copiar páginas fuente para la PWA») y se pegan en Opciones > Fuentes. Luego Compartir o el «+» registran series de esas webs en la lista asignada. Solo webs cuyo título sale en el HTML (no las que se dibujan con JavaScript), y el Worker debe poder leerlas.
- Botón ⏭ «Siguiente capítulo» en las series en «Viendo»: abre el capítulo siguiente y lo guarda como último visto.
- Avisos de capítulos nuevos (Opciones > Series, desactivado por defecto): al abrir la app, contador de series en «Viendo» con capítulos sin ver en el icono (si Android lo admite) y sobre el botón ⏭. No avisa con la app cerrada.
- Añadir anime por enlace, con aviso "¿Es la misma serie?" si parece otra temporada de una ya registrada.

## Listas en la nube (Cloudflare D1)

Además de Google Sheets y las listas locales, puedes guardar una lista en tu propia base de datos
de Cloudflare: se sincroniza entre dispositivos, funciona sin conexión y se puede compartir.

**Puesta en marcha (una vez):**
1. Cloudflare > Storage & Databases > D1 > crear una base y ejecutar el `schema.sql` que acompaña al Worker en su consola.
2. En el Worker: Settings > Bindings > añadir la base D1 con el nombre de variable **`DB`**.
3. En el Worker: secrets `GOOGLE_CLIENT_ID` (el mismo de la PWA) y `SESSION_SECRET` (una cadena larga
   y aleatoria inventada por ti). Pega `worker-completo.js` y pulsa Deploy.
4. Opcional: variable `ORIGENES_PERMITIDOS` con los orígenes que pueden usar la API, separados por
   comas (**sustituye** al valor por defecto, que es solo `https://umenendez.github.io`).
5. Para que cualquier cuenta de Google pueda entrar, el proyecto de Google Cloud debe estar en
   «In production» (para este login solo se piden los permisos básicos; no requiere verificación).
6. Comprobación: `https://TU-WORKER.workers.dev/api/yo` debe responder «Sesión no válida o caducada».

**Uso:** Tus listas > Listas en la nube > iniciar sesión. Para subir una lista que ya tienes, usa
**«A la nube»** (copia). Para usarla en otro dispositivo, inicia sesión allí y pulsa «Añadir a este dispositivo».

## Enlace público de solo lectura

Para enseñar una lista de la nube a alguien **sin que tenga cuenta ni instale nada**: genera un enlace y el Worker sirve
una página con tus series (con buscador, filtro por estado y orden). Se puede revocar cuando quieras.

**Uso:** Tus listas > ⚙ de la lista de la nube > **🌐 Enlace público** > **Crear enlace público** > Copiar / Enviar.
**Desactivar** lo borra al instante; **Renovar** crea un código nuevo e invalida el anterior.

**Puesta en marcha:** vuelve a pegar `worker-completo.js` en el Worker y pulsa Deploy. No requiere cambios en D1 (la tabla
`enlaces_publicos` se crea sola). Se ve título, portada, nota, estado, géneros y enlace de cada serie; nada más. Detalles en
`CAMBIOS.md` (1.27.0).

## Notificaciones con la app cerrada (capítulos nuevos)

El móvil te avisa cuando sale un capítulo nuevo de una serie en «Viendo», aunque la app esté cerrada. Pasos, una sola vez:
1) vuelve a pegar `worker-completo.js` en el Worker y pulsa Deploy; 2) añade un **Cron Trigger** `*/30 * * * *`
(Worker > Settings > Triggers > Cron Triggers); 3) en la PWA, Opciones > Series > **Notificaciones con la app cerrada**
y **Enviar notificación de prueba**. No requiere cambios en D1 (las tablas y las claves se crean solas). Se vigilan las series
en «Viendo» de la lista activa al activarlo. Límites, privacidad y detalles en `CAMBIOS.md` (1.30.0).

## Comparar tu lista con la de un amigo

Pega el enlace público de la lista de un amigo en «Tus listas» > **Comparar con un amigo** (o pulsa **Comparar con mi lista**
en su página pública) y verás las series en común, en qué opináis distinto y qué te recomienda. Se compara con tu lista
activa y no se guarda nada. Requiere el `worker-completo.js` actualizado (ruta pública `/v/<código>.json`); la variable
opcional `PWA_URL` del Worker indica la dirección de la PWA para el botón de la página pública. Detalles en `CAMBIOS.md` (1.29.0).

## Vincular una hoja de Google con una lista de la nube

Una hoja y una lista de la nube se pueden **vincular**: se mantienen iguales en los dos sentidos. Así usas la lista
de la nube en cualquier dispositivo sin iniciar sesión en Google Sheets y sigues pudiendo editar la hoja directamente.

**Uso:** Tus listas > ⚙ de la hoja (o de la lista de la nube) > **🔗 Vincular…** > elegir la pareja. O con **«A la nube»**
en una hoja y aceptar «Dejar la copia vinculada». La sincronización ocurre al abrir cualquiera de las dos listas en un
dispositivo con sesión de Google Sheets; si cambian los dos lados a la vez, gana la hoja. Detalles en `CAMBIOS.md` (1.24.0).

## Configuración única (`config.js`)

La dirección del Worker vive en **un solo sitio**: `workerUrl` en `config.js`. De ahí salen la nube, el push, la lectura de fichas y el proxy de portadas (`mwProxy` se deriva de `workerUrl` porque es el mismo Worker; solo cambia `mwProxy` si tu proxy vive en otra dirección). **Si despliegas tu propia copia, cambia `workerUrl` por tu Worker**: si no, tu copia seguiría hablando con el Worker original. Las instalaciones con un `config.js` antiguo sin `workerUrl` siguen funcionando con el valor de siempre como respaldo.

## Portadas de miembros de colección (1.35.7)

- Las portadas dentro de una colección mantienen la proporción **2/3 vertical** a cualquier tamaño de ventana (sin aplastarse en horizontal en ventana pequeña); misma protección en el posicionador.
- Caché de la PWA `v70`; sin cambios de datos.

## Portadas de miembros de colección (1.35.6)

- Al abrir una colección, las portadas de sus series se cargan **de inmediato** (primeras 24; el resto de un grupo enorme, al hacer scroll dentro del diálogo), sin depender de un observador de visibilidad: se ven también en ventana pequeña, sin maximizar.
- La zona de series del diálogo reserva altura para una fila completa y en ventanas bajas los campos del grupo se compactan. Si una portada ya está en caché, se muestra aunque no llegue el evento de carga.
- Caché de la PWA `v69`; sin cambios de datos.

## Conteo de colecciones (1.35.5)

- Una colección cuenta como **una serie** en los chips de estado, las estadísticas, el panel de géneros, el posicionador (casilla «Tratar grupos como un solo elemento», marcada por defecto) y los totales de lista. Por estado suma una vez si algún miembro está en ese estado; su nota y géneros son los propios del grupo.
- Caché de la PWA `v68`; sin cambios de datos.

## Portadas de colecciones (1.35.4)

- La portada de una colección/grupo se pinta con las **mismas proporciones que una serie** y **pulsarla abre el diálogo del grupo** con sus series (la nota de encima sigue editable).
- Caché de la PWA `v67`; sin cambios de datos.

## Siguiente capítulo en páginas fuente (1.35.3)

- En manhwas y otras páginas de referencia, el botón **⏭** ya aparece aunque la web dibuje su lista de capítulos con JavaScript: se confirma el capítulo siguiente leyéndolo directamente, sin inventarlo si la página es un error disfrazado.
- En URLs con id largo y sufijo de parte (p. ej. manhwaweb `…-239_01`) el siguiente se calcula sobre el capítulo (`240_01`), y las cáscaras SPA se confirman por su JSON embebido.
- Los ⏭ sin confirmar se reevalúan al abrir la app y un «no se sabe» solo bloquea ~60 s (`sigFuente5`). En Opciones > Otras páginas fuente se ve el diagnóstico por web.
- Caché de la PWA `v66`; sin cambios de datos.

## Entrar con Google sin Sheet (1.35.0)

- La primera vez, la bienvenida ofrece primero **iniciar sesión con Google** y entrar a tus **listas en la nube**, sin conectar ninguna hoja. Si ya tienes listas en la nube eliges una; si no, creas la primera y entras.
- Conectar una **Google Sheet** y empezar con una **lista local** siguen disponibles debajo, como antes.
- Caché de la PWA `v63`; sin cambios de datos.

## Sincronización visible, copia JSON, duplicados y deshacer (1.34.0)

- **Puntito en la cabecera**: verde si todo está guardado, ámbar mientras se guarda y rojo si algo falló o no hay conexión.
- **Exportar .json** cualquier lista guardada, también una hoja que no esté en uso. **Importar en la lista actual** fusionando, con vista previa de nuevas / ya existentes / no válidas y sin borrar nada; importar como lista local nueva sigue disponible.
- Al añadir por enlace o a mano, si la serie **ya existe o se parece mucho** (sin confundir temporadas) pregunta antes de duplicarla.
- Tras **eliminar o mover** una serie, el aviso ofrece **Deshacer** unos segundos.
- Al pasar el ratón sobre una tarjeta ya **no sale el banner blanco** con el texto de la serie.
- Caché de la PWA `v62`; sin cambios de datos.

## Filtros en una fila, portada clicable y edición en ventana (1.33.0)

- El buscador, el botón «Géneros», el botón ⏭ de pendientes (en «Viendo») y el selector de orden van **siempre en la misma fila**, también en pantallas estrechas: el buscador se encoge y los textos largos se truncan en vez de saltar a otra fila.
- En modo normal, **tocar la portada abre la ficha de la serie** en una pestaña nueva (como el título). La nota y los botones ▶/⏭ de la portada no navegan.
- Con el **modo edición** activo, tocar una serie (se marca con ✏️) abre una **ventana con sus datos** para modificarlos: portada, título, enlace, último capítulo, nota, estado, géneros, mover a otra lista y eliminar (listas sin Google Sheets). Ya no hay campos de edición dentro de la card. Se guarda al cambiar cada campo y, al cerrar la ventana, también lo que quedara sin guardar.
- Caché de la PWA `v61`; sin cambios de datos ni de protocolo.

## Interfaz y arranque (1.32.1)

- Interfaz **Aurora compacta** (1.32.1, solo PWA): la Aurora de la 1.32 con cabecera en una fila, controles y chips más pequeños y menos aire general, para dar unos 75 px más al listado. Caché `v60`; sin cambios de datos ni de protocolo.
- Interfaz **Aurora**: cristal, degradados carmesí/violeta, cards con lift/brillo, animaciones de paneles/diálogos y entrada escalonada de las primeras cards, en claro y oscuro. Con «reducir movimiento» del sistema no hay animaciones decorativas.
- Arranque sin cuelgues: si la lista activa es de la nube se muestra al instante lo guardado en el dispositivo aunque el Worker tarde o falle; la sesión de Google tiene tiempo máximo y, si caducó, se enseña el botón de iniciar sesión en vez de quedarse en «Cargando tu lista…». Si algo tarda más de 20 s, aparece «Reintentar».

## Seguridad y sincronización (1.31.0)

- Solo se enlazan/cargan URLs `http:`/`https:` (título, último capítulo, portada, comparación). Lo demás se muestra sin enlace activo, sin borrar el dato guardado.
- Compartir desde Android y los enlaces `?comparar=` piden confirmación antes de registrar o descargar nada; si cancelas, los parámetros se limpian de la URL. La comparación tiene límites de tamaño (2 MB) y de series (5.000).
- Nube: el cliente usa el ack por cambio del Worker (`resultados`/`conflictos`). Si tu edición pierde contra otro dispositivo, la versión perdedora se guarda en el dispositivo (`nube.conflictos`), se trae la ganadora y se te avisa; no se reintenta en bucle. Los cambios remotos saltados por un cambio local más reciente se conservan (`nube.remotosSaltados`) y se aplican si la lista pasa a solo lectura. Con un Worker viejo (sin ack) se sigue funcionando como antes.
- Push: cada dispositivo genera un secreto aleatorio (solo en ese dispositivo) y lo envía al suscribirse, darse de baja y pedir la prueba.
- Datos locales: si un JSON guardado está corrupto, se conserva una copia de respaldo en el dispositivo y se avisa en vez de sobrescribirlo en silencio; si un guardado falla por falta de espacio, se avisa y el cambio no se da por guardado.
- Sheets: antes de escribir por número de fila se comprueba que la fila sigue teniendo título. **Pendiente:** identidad fuerte con un ID estable por serie en una columna oculta (hoy el protocolo interno solo trae la fila, sin título/URL esperados contra los que comparar).

### CSP pendiente (no aplicada a propósito)

No se ha añadido Content-Security-Policy en `index.html`: una CSP mal ajustada puede romper el login de Google (GIS), las portadas externas o el Worker, y eso hay que probarlo en el despliegue real antes de endurecerla. Propuesta exacta para probar primero en modo *report-only* como cabecera HTTP del hosting (en `<meta>` no existe report-only):

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; frame-src https://accounts.google.com; worker-src 'self'; manifest-src 'self'; base-uri 'self'; form-action 'self'
```

`'unsafe-inline'` en estilos es por el CSS inline de `index.html` y los estilos que inyecta GIS; `img-src https:` y `connect-src https:` son por las portadas y proxies de dominios arbitrarios. Si en report-only no salta nada legítimo (login, portadas de Manwhaweb/AnimeFLV, nube, push), se puede pasar a aplicar y luego estrechar `connect-src` a los orígenes concretos (Worker, Sheets, GIS).

## Qué probar tras actualizar (1.31.0)

1. Abrir la app con conexión una vez (se actualiza sola; debe avisar de la versión nueva) y luego sin conexión: la lista abre igual.
2. Buscar escribiendo rápido (debounce), bajar en una lista larga y editar nota/estado: no se pierde el scroll ni el foco.
3. Compartir un capítulo desde Android: pide confirmación; cancelar no registra nada y aceptar sí. Igual con un enlace «Comparar con mi lista».
4. Una serie con enlace/portada raros (p. ej. `javascript:…` editado a mano en modo edición): se ve sin enlace activo y sin portada, y el dato sigue ahí al editar.
5. Nube en dos dispositivos: editar la misma serie en los dos casi a la vez; el que pierda debe avisar del conflicto y quedarse con la versión ganadora.
6. Push: activar, enviar prueba y desactivar.
7. Atajos del icono (Pendientes / Añadir) y paneles con Escape.
8. Lista de Google Sheets: cambiar nota/estado/género y comprobar que se escribe en la serie correcta.

## Vuelta atrás

La PWA es estática: para volver atrás, republica la carpeta anterior y sube el número de caché de `sw.js` (o borra los datos del sitio en el dispositivo) para que no se mezcle con la nueva. Los datos locales y de la nube no cambian de formato en esta versión (los campos nuevos de sincronización son aditivos), así que la versión anterior puede seguir abriéndolos. El Worker nuevo sigue aceptando el cliente anterior, y este cliente sigue funcionando con el Worker anterior.

## Qué no puede hacer una PWA

El `content.js` de la extensión detectaba automáticamente cuando abrías un episodio de `animeav1.com`. Una PWA normal no puede inyectarse en otras páginas de Chrome, por lo que esa detección automática no está incluida en la versión PWA.

La extensión original puede seguir instalada en el PC para conservar esa función.
