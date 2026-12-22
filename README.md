# AnimeAV1 Biblioteca 1.3.1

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
   avisa de que el Worker no está actualizado. Con «＋ Fuente» puedes añadir tus
   propias fuentes con nombre, URL de novedades, tipo y una receta de
   selectores CSS (cada novedad, título, enlace, portada, capítulo y
   cuándo) con prueba previa; se guardan en este dispositivo, se pueden
   editar, borrar y reordenar (≣) y viajan con el JSON de ajustes.
   Cada tarjeta lleva portada, título, episodio/capítulo y «hace X» si la
   fuente lo da; lo que ya tienes sale con ✓ y tu nombre de la lista,
   las temporadas con «Ya tienes…» y el botón «+» deja elegir a qué
   lista añadirlo. Sin conexión se ve lo último guardado con su hora.
2. **AnimeAV1 Tracker** (panel de inicio, el que se abre por defecto) —
   tu lista de siempre: Google Sheets, listas locales, nube D1, enlaces
   públicos y avisos push.
3. **Biblioteca** (Pdf Reader) — tu lector de PDFs de manga/manhwa/novelas
   desde Google Drive o del dispositivo, con progreso sincronizado.

Cambia de panel deslizando desde el borde de la pantalla o con
Ctrl+flechas. Al abrir la app y al cambiar de menú aparece abajo, solo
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
pestañas, gestos, tema, acento, densidad, portadas, tarjetas, fuente inicial y menús de Descubrir, y por panel:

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

Los datos viven en el navegador por origen (dominio + ruta) y en tus
cuentas (Sheets, D1, Drive), no en los archivos de la app:

1. **Antes de actualizar** (recomendado): exporta tu lista de AnimeAV1 a
   JSON, la copia JSON de Biblioteca (Ajustes) y la personalización
   (diálogo ⚙ → Exportar JSON). Guarda también una copia de los archivos
   de la versión anterior si quieres poder volver atrás.
2. Sube los archivos nuevos **al mismo sitio** (mismo repositorio/ruta).
   No borres los datos del sitio en el navegador.
3. Abre la app: el service worker detecta la versión nueva y ofrece
   «Recargar». La caché de la app pasa a `anime-biblioteca-v9`; las
   cachés de portadas y tus datos locales no se tocan.
4. Comprueba lista, biblioteca y personalización. Si algo se ve raro,
   recarga una vez más (puede quedar un panel con la versión anterior
   hasta recargar).

**Si lo publicas en un repositorio nuevo** es un origen distinto y ambas
apps empiezan vacías en ese sitio; no hay migración automática entre
orígenes. Para llevarte los datos: importa en AnimeAV1 el JSON exportado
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
- `sw.js`, `manifest.webmanifest` — una sola PWA instalable (caché v9).
- `worker-completo.js`, `schema.sql` — Worker de AnimeAV1. En la
  v1.3.1 **sí hay que redesplegarlo** (pegar `worker-completo.js` en tu
  Worker de Cloudflare y Deploy) para que la pestaña Manhwaweb
  funcione; tus secrets, D1 y Cron no se tocan. Orden recomendado:
  primero redespliega el Worker y después sube los archivos de la PWA
  al mismo repositorio (al revés también vale: hasta redesplegar,
  Manhwaweb solo mostrará el aviso de Worker sin actualizar).
- `tests/` — tests con Node: `node --test tests/anime-datos.test.mjs
  tests/biblioteca-datos.test.mjs tests/shell-descubrir.test.mjs`.
