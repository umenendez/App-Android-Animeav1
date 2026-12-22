# Cambios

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
