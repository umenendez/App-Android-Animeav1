# Política de privacidad de AnimeAV1 Biblioteca

Última actualización: diciembre de 2026 (versión 1.1.2).

AnimeAV1 Biblioteca es una aplicación web personal con tres paneles:
Descubrir y calendario, AnimeAV1 Tracker y Biblioteca (lector de PDFs).
No hay analíticas ni publicidad, y no se venden datos. Cada servicio
externo solo se usa si tú lo activas, como se detalla abajo.

## Datos en tu dispositivo

En el almacenamiento local del navegador (localStorage, IndexedDB y
cachés del service worker) se guardan, según lo que uses:

- Tus listas locales de AnimeAV1 y la copia de trabajo de las listas de
  la nube, el enlace de tu hoja de Google Sheets, el identificador de
  cliente de Google, tu correo (para recordar qué cuenta usaste), las
  sesiones, tus ajustes y un secreto aleatorio que identifica este
  dispositivo para las notificaciones.
- Tu biblioteca: obras y volúmenes conocidos, progreso de lectura,
  favoritos, portadas manuales, PDFs locales o descargados para leer sin
  conexión y las rutas de carpetas de Drive que configures.
- Tu personalización (tema, acento, orden de paneles, acciones, menús y
  atajos) en la clave `animeBibliotecaPrefsV1`. Es solo aspecto y
  comportamiento de la interfaz: no contiene tu lista ni tu biblioteca,
  y exportarla en JSON solo comparte esos ajustes.
- Cachés de portadas y de datos públicos de AniList (temporada,
  tendencias y calendario) para abrir más rápido y sin conexión.

Si borras los datos del sitio o desinstalas la app, todo esto se pierde;
exporta tus listas y tu biblioteca a JSON si quieres una copia.

## Servicios externos

- **AniList** (panel Descubrir): consultas públicas a su API GraphQL
  (temporada, tendencias, búsqueda y próximos capítulos). No se usa
  ninguna cuenta de AniList. Para el calendario y las recomendaciones,
  la app puede enviar los identificadores de AniList de las series que
  sigues para pedir sus próximos capítulos; tus notas y géneros se usan
  en tu dispositivo para ordenar las recomendaciones.
- **Google Sheets** (AnimeAV1, si conectas una hoja): con tu permiso, la
  app lee y escribe únicamente en la hoja cuyo enlace le indicas.
- **Google Drive** (Biblioteca, si lo conectas): con tu permiso, la app
  lista y descarga los PDFs de las carpetas raíz que configures y guarda
  en tu Drive el progreso de lectura para sincronizarlo entre
  dispositivos. Los PDFs locales que añadas desde el dispositivo no se
  suben a Drive salvo que tú los pongas allí.
- **Nube de la app** (un Worker de Cloudflare con base de datos D1, solo
  si creas o añades una lista en la nube o activas las notificaciones):
  tu cuenta (correo y nombre de Google, para identificarte), tus listas
  y series de la nube, con quién las compartes y con qué permiso, el
  enlace público de solo lectura si lo generas y tu suscripción de
  notificaciones push (la dirección de envío que crea tu navegador, sus
  claves y qué series sigues). Si compartes una lista, las personas que
  invites ven (y según el permiso, editan) esa lista. Si generas un
  enlace público, cualquiera que tenga el enlace puede ver esa lista
  (título, portada, nota, estado y géneros) hasta que lo desactives o lo
  renueves.
- **Worker intermediario** (Cloudflare): para leer la ficha pública de un
  anime a partir de un enlace y servir algunas portadas que el navegador
  no puede cargar directamente, la app le envía ese enlace público. No
  se le envía tu cuenta de Google ni el contenido de tu hoja o tu Drive.
- **Proxies públicos de imágenes**: algunas portadas se piden a través
  de servicios intermediarios de imágenes, que reciben la dirección de
  la portada y tu dirección IP, como cualquier web que visites.
- **Servicio de notificaciones de tu navegador** (p. ej. el de Google en
  Chrome/Android): entrega los avisos de capítulos nuevos a tu
  dispositivo, solo si activas las notificaciones.

El uso de la información recibida de las API de Google se ajusta a la
[Política de datos de usuario de los servicios de API de Google](https://developers.google.com/terms/api-services-user-data-policy),
incluidos los requisitos de uso limitado.

## Cómo borrar tus datos

- **Dispositivo:** borra los datos del sitio en tu navegador o
  desinstala la app. Restablecer la personalización solo borra el
  aspecto, no tus datos.
- **Google Sheets / Drive:** la hoja y los archivos son tuyos; puedes
  borrarlos en Google Drive y revocar el acceso de la app en
  [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- **Nube:** borra la lista desde la app (si eres el propietario, se
  elimina también para las personas con las que la compartas), desactiva
  el enlace público y apaga las notificaciones en Opciones para dar de
  baja tu suscripción. Para borrar tu cuenta de la nube, escribe al
  contacto de abajo.

## Contacto

unaxmenendez@gmail.com
