// theme.js — núcleo compartido de personalización (se carga en <head>, sin
// defer, para aplicar tema/acento antes de pintar y evitar parpadeos).
//
// Esquema único en localStorage["animeBibliotecaPrefsV1"], validado siempre
// contra los valores por defecto de AnimeAV1 (lo inválido o desconocido se
// descarta/repara, nunca rompe la app ni toca datos de series/biblioteca).
// Difusión entre documentos del mismo origen: evento "storage" +
// BroadcastChannel; la carcasa además reenvía {type:"personalizacion",prefs}
// por postMessage a cada iframe. Compatibilidad: la clave antigua "tema"
// (auto/light/dark, la que usa Anime) se mantiene sincronizada con
// prefs.tema (auto/claro/oscuro) en ambos sentidos.
//
// Campos por panel en prefs.paneles.{anime,biblioteca} (layout, columnas,
// acciones rápidas y menús propios, atajos extra): validar() también los
// conserva y migra las formas antiguas (accionesRapidas.anime,
// menus.biblioteca, layout/columnas sueltos, biblioteca.{...}, atajos
// extra en la raíz) a esa rama, para que guardar desde la carcasa nunca
// los descarte. Anime layout/columnas valen null = «como en Opciones del
// panel» (no pisan el ajuste local hasta que el usuario los fija aquí).
//
// API: window.AnimeBibliotecaPrefs = { CLAVE, defaults, validar, leer,
//   guardar(prefs), aplicar(prefs), suscribir(fn) -> cancelar, ACENTOS,
//   normalizarAtajo, atajoDeEvento, varsDePrefs, PANELES_PREFS }
// Aplicar pone en <html>: data-tema (auto/light/dark), data-ab-tema,
// data-ab-acento, data-ab-densidad, data-ab-animacion y variables --ab-*
// que cualquier panel puede consumir en su CSS (ver varsDePrefs).
(function () {
  /*__PURE_START__*/
  var CLAVE = 'animeBibliotecaPrefsV1';
  var PANELES = ['descubrir', 'anime', 'biblioteca'];
  var FUENTES = ['animeav1', 'manhwaweb'];
  var ACCIONES = ['actualizar', 'personalizar', 'anime', 'biblioteca'];
  // Ids conocidos de cada panel (los mismos que consumen popup.js y
  // utils.js/biblioteca.js): todo lo demás se descarta al validar.
  var PANELES_PREFS = {
    anime: {
      acciones: ['agregar', 'listas', 'edicion', 'posicionar', 'agrupar',
        'estadisticas', 'opciones', 'personalizar'],
      accionesActivas: ['agregar', 'listas', 'edicion', 'posicionar',
        'agrupar', 'estadisticas', 'opciones'],
      menus: {
        serie: ['abrir', 'siguiente', 'ultimo', 'editar', 'generos',
          'estado', 'mover', 'agrupar', 'copiar-enlace', 'eliminar'],
        coleccion: ['abrir', 'editar-contenido', 'copiar-nombre', 'desagrupar'],
      },
      // Abrir/Editar no se pueden quitar del menú (alternativa siempre).
      menusCriticos: { serie: ['abrir', 'editar'], coleccion: ['abrir'] },
      atajos: ['buscar', 'agregar', 'listas', 'edicion', 'agrupar',
        'posicionar', 'estadisticas', 'opciones', 'pendientes', 'vista'],
    },
    biblioteca: {
      acciones: ['buscar', 'sincronizar', 'anadir-archivos', 'anadir-carpeta',
        'favoritos', 'vista', 'personalizar', 'ajustes'],
      accionesActivas: ['buscar', 'sincronizar', 'anadir-archivos',
        'anadir-carpeta', 'personalizar', 'ajustes'],
      menus: {
        obras: ['abrir', 'ficha', 'favorito', 'portada', 'buscar-portada',
          'portada-original', 'quitar-dispositivo', 'eliminar'],
        volumenes: ['abrir', 'leido', 'portada', 'descargar',
          'quitar-dispositivo', 'eliminar'],
      },
      menusCriticos: { obras: ['abrir', 'ficha'], volumenes: ['abrir', 'leido'] },
      atajos: ['buscar', 'sincronizar', 'anadirArchivos', 'anadirCarpeta',
        'favoritos', 'vista', 'ajustes'],
    },
  };
  // Acentos con contraste AA (>=4.5:1) verificado: claro sobre #f4f5f8/#fff,
  // oscuro sobre #0e131b/#171d29 y relleno con texto blanco.
  var ACENTOS = {
    rojo: { claro: '#b91c1c', oscuro: '#ff8a8a', relleno: '#b91c1c' },
    azul: { claro: '#1d4ed8', oscuro: '#93c5fd', relleno: '#1d4ed8' },
    verde: { claro: '#15803d', oscuro: '#6ee7a0', relleno: '#15803d' },
    morado: { claro: '#7e22ce', oscuro: '#d8b4fe', relleno: '#7e22ce' },
    naranja: { claro: '#c2410c', oscuro: '#fdba74', relleno: '#c2410c' },
  };
  function defaults() {
    return {
      orden: PANELES.slice(),
      inicio: 'anime',
      pestanas: 'indicador',
      pestanasElegidas: false,
      gestos: { borde: true, cabecera: true, completo: false, botones: false, teclado: true, recargar: true },
      sensibilidad: 1,
      animacion: 'deslizamiento',
      densidad: 'compacta',
      portadas: { descubrir: 1, anime: 1, biblioteca: 1 },
      tema: 'auto',
      acento: 'rojo',
      tarjetas: { radio: 12, sombra: true, borde: true },
      descubrir: { fuente: 'animeav1', avisosNuevos: true },
      accionesRapidas: ACCIONES.map(function (id) {
        return { id: id, activa: id === 'actualizar' || id === 'personalizar' };
      }),
      menus: { contextual: true, anadir: true, fuente: true, copiar: true },
      atajos: { anterior: 'Control+ArrowLeft', siguiente: 'Control+ArrowRight', personalizacion: 'Control+,' },
      paneles: panelesPorDefecto(),
    };
  }
  function listaPanelDefecto(panel) {
    var def = PANELES_PREFS[panel];
    return def.acciones.map(function (id) {
      return { id: id, activa: def.accionesActivas.indexOf(id) >= 0 };
    });
  }
  function menusPanelDefecto(panel) {
    var def = PANELES_PREFS[panel], out = { contextual: true };
    Object.keys(def.menus).forEach(function (lado) {
      out[lado] = {};
      def.menus[lado].forEach(function (id) { out[lado][id] = true; });
    });
    return out;
  }
  function atajosPanelDefecto(panel) {
    var out = {};
    PANELES_PREFS[panel].atajos.forEach(function (k) { out[k] = ''; });
    return out;
  }
  function panelesPorDefecto() {
    return {
      anime: {
        layout: null, // null = manda el ajuste local de vista de Anime
        columnas: null, // null = local; 'auto' o 1-8 lo fijan aquí
        accionesRapidas: listaPanelDefecto('anime'),
        menus: menusPanelDefecto('anime'),
        atajos: atajosPanelDefecto('anime'),
      },
      biblioteca: {
        layoutObras: 'rejilla',
        layoutVolumenes: 'lista',
        columnas: 'auto',
        columnasVolumenes: 'auto',
        accionesRapidas: listaPanelDefecto('biblioteca'),
        menus: menusPanelDefecto('biblioteca'),
        atajos: atajosPanelDefecto('biblioteca'),
      },
    };
  }
  var esObj = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v); };
  var unoDe = function (v, lista, defecto) { return lista.indexOf(v) >= 0 ? v : defecto; };
  var bool = function (v, defecto) { return typeof v === 'boolean' ? v : defecto; };
  var num = function (v, min, max, defecto) {
    return typeof v === 'number' && Number.isFinite(v)
      ? Math.round(Math.max(min, Math.min(max, v)) * 100) / 100 : defecto;
  };
  // Lista ordenable reparada: ids válidos sin repetir en el orden dado y los
  // que falten al final en su orden por defecto. Nunca pierde elementos.
  function listaOrdenable(entrada, ids, activasPorDefecto) {
    var vistos = {}, out = [];
    if (Array.isArray(entrada)) {
      entrada.slice(0, 50).forEach(function (item) {
        var id = esObj(item) ? item.id : item;
        if (ids.indexOf(id) >= 0 && !vistos[id]) {
          vistos[id] = 1;
          out.push({ id: id, activa: bool(esObj(item) ? item.activa : undefined, activasPorDefecto(id)) });
        }
      });
    }
    ids.forEach(function (id) {
      if (!vistos[id]) out.push({ id: id, activa: activasPorDefecto(id) });
    });
    return out;
  }

  // Acciones rápidas de un panel: forma canónica [{id,activa}] con todos
  // los ids conocidos. Acepta también la forma antigua (lista de ids
  // activos en orden, [{id,visible}] o mapa id->bool con orden opcional).
  function listaAccionesPanel(entrada, panel) {
    var def = PANELES_PREFS[panel];
    var activaDefecto = function (id) { return def.accionesActivas.indexOf(id) >= 0; };
    if (Array.isArray(entrada)) {
      var conInterruptor = entrada.some(function (x) {
        return esObj(x) && (typeof x.activa === 'boolean'
          || typeof x.visible === 'boolean' || typeof x.activo === 'boolean');
      });
      if (conInterruptor) {
        // Lista con interruptores = especificación completa: lo que no
        // viene queda inactivo al final (no revive por defecto).
        var vistosC = {}, outC = [];
        entrada.slice(0, 50).forEach(function (x) {
          var id = esObj(x) ? x.id : x;
          if (def.acciones.indexOf(id) >= 0 && !vistosC[id]) {
            vistosC[id] = 1;
            outC.push({ id: id, activa: esObj(x)
              ? bool(x.activa, bool(x.visible, bool(x.activo, true))) : true });
          }
        });
        if (!outC.length) return listaPanelDefecto(panel);
        def.acciones.forEach(function (id) {
          if (!vistosC[id]) outC.push({ id: id, activa: false });
        });
        return outC;
      }
      var vistos = {}, out = [];
      entrada.slice(0, 50).forEach(function (x) {
        var id = esObj(x) ? x.id : x;
        if (def.acciones.indexOf(id) >= 0 && !vistos[id]) {
          vistos[id] = 1;
          out.push({ id: id, activa: true });
        }
      });
      if (!out.length && entrada.length) return listaPanelDefecto(panel); // corrupto
      def.acciones.forEach(function (id) {
        if (!vistos[id]) out.push({ id: id, activa: false });
      });
      return out;
    }
    if (esObj(entrada)) {
      var orden = Array.isArray(entrada.orden) ? entrada.orden : def.acciones;
      var vistos2 = {}, out2 = [];
      orden.concat(def.acciones).slice(0, 50).forEach(function (id) {
        if (def.acciones.indexOf(id) >= 0 && !vistos2[id]) {
          vistos2[id] = 1;
          out2.push({ id: id, activa: bool(entrada[id], activaDefecto(id)) });
        }
      });
      return out2;
    }
    return listaPanelDefecto(panel);
  }
  // Menús de un panel: {contextual, <lado>:{id:bool}} con las acciones
  // críticas siempre activas. Acepta array de ids activos o mapa plano.
  function menusPanel(entrada, panel) {
    var def = PANELES_PREFS[panel];
    var out = menusPanelDefecto(panel);
    if (entrada === false) { out.contextual = false; return out; }
    var aplicar = function (lado, fuente) {
      if (Array.isArray(fuente)) {
        def.menus[lado].forEach(function (id) { out[lado][id] = false; });
        fuente.slice(0, 50).forEach(function (x) {
          var id = esObj(x) ? x.id : x;
          if (def.menus[lado].indexOf(id) >= 0) {
            out[lado][id] = !(esObj(x) && (x.activa === false || x.visible === false));
          }
        });
      } else if (esObj(fuente)) {
        def.menus[lado].forEach(function (id) {
          if (typeof fuente[id] === 'boolean') out[lado][id] = fuente[id];
        });
      }
      (def.menusCriticos[lado] || []).forEach(function (id) { out[lado][id] = true; });
    };
    if (Array.isArray(entrada)) {
      Object.keys(def.menus).forEach(function (lado) { aplicar(lado, entrada); });
      return out;
    }
    if (!esObj(entrada)) return out;
    out.contextual = bool(entrada.contextual,
      bool(entrada.activado, out.contextual));
    var lados = Object.keys(def.menus);
    var hayLados = lados.some(function (lado) { return entrada[lado] !== undefined; });
    lados.forEach(function (lado) {
      aplicar(lado, hayLados ? entrada[lado] : entrada);
    });
    return out;
  }
  function layoutPanel(v, defecto) {
    var mapa = { rejilla: 'rejilla', cuadricula: 'rejilla', grid: 'rejilla',
      mosaico: 'rejilla', lista: 'lista', list: 'lista', filas: 'lista' };
    return (typeof v === 'string' && mapa[v.toLowerCase()]) || defecto;
  }
  // Columnas: 'auto' o entero 1-8 (0 antiguo = auto). defecto puede ser
  // null en Anime («como en el panel»).
  function columnasPanel(v, defecto) {
    if (v === 'auto' || v === 0) return 'auto';
    var n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
    if (typeof n === 'number' && Number.isFinite(n) && n >= 1) {
      return Math.max(1, Math.min(8, Math.round(n)));
    }
    return defecto;
  }
  var ALIAS_ATAJO_PANEL = {
    anadirArchivos: ['anadirArchivos', 'anadir-archivos'],
    anadirCarpeta: ['anadirCarpeta', 'anadir-carpeta'],
  };
  // Atajos extra de un panel: normalizados, sin reservados y sin chocar
  // con los globales ni entre ellos (Anime y Biblioteca sí pueden
  // compartir combinación: viven en documentos distintos). Lo inválido
  // o en conflicto queda sin atajo ('').
  function atajosPanel(fuente, panel, usadosGlobales) {
    var out = atajosPanelDefecto(panel);
    var usados = {};
    Object.keys(usadosGlobales || {}).forEach(function (k) { usados[k] = 1; });
    if (!esObj(fuente)) return out;
    PANELES_PREFS[panel].atajos.forEach(function (k) {
      var crudo = fuente[k];
      (ALIAS_ATAJO_PANEL[k] || []).forEach(function (alias) {
        if (crudo === undefined) crudo = fuente[alias];
      });
      var v = normalizarAtajo(crudo);
      if (!v || RESERVADOS.indexOf(v) >= 0 || usados[v]) { out[k] = ''; return; }
      usados[v] = 1;
      out[k] = v;
    });
    return out;
  }
  // Rama paneles completa, migrando por campo las formas antiguas que
  // los paneles ya leían (para que guardar desde la carcasa no las pierda).
  function validarPaneles(entrada, usadosGlobales) {
    var paneles = esObj(entrada.paneles) ? entrada.paneles : {};
    var animeIn = esObj(paneles.anime) ? paneles.anime : {};
    var bibIn = esObj(paneles.biblioteca) ? paneles.biblioteca : {};
    var animeSec = esObj(entrada.anime) ? entrada.anime : {};
    var bibSec = esObj(entrada.biblioteca) ? entrada.biblioteca : {};
    var deRama = function (campo) {
      return esObj(entrada[campo]) ? entrada[campo] : {};
    };
    var primero = function () {
      for (var i = 0; i < arguments.length; i++) {
        if (arguments[i] !== undefined) return arguments[i];
      }
      return undefined;
    };
    var layoutLegado = primero(animeSec.layout, entrada.layoutAnime,
      esObj(entrada.layouts) ? entrada.layouts.anime : undefined,
      esObj(entrada.layout) ? entrada.layout.anime : entrada.layout);
    var columnasLegado = primero(animeSec.columnas, entrada.columnasAnime,
      esObj(entrada.columnas) ? entrada.columnas.anime : entrada.columnas);
    var atajosRaiz = deRama('atajos');
    var fuenteAtajos = function (panel, seccion, dentro) {
      var fuente = {};
      PANELES_PREFS[panel].atajos.forEach(function (k) {
        if (atajosRaiz[k] !== undefined) fuente[k] = atajosRaiz[k];
      });
      [seccion, dentro].forEach(function (extra) {
        if (esObj(extra)) {
          Object.keys(extra).forEach(function (k) { fuente[k] = extra[k]; });
        }
      });
      return fuente;
    };
    return {
      anime: {
        layout: layoutPanel(primero(animeIn.layout, layoutLegado), null),
        columnas: columnasPanel(primero(animeIn.columnas, columnasLegado), null),
        accionesRapidas: listaAccionesPanel(
          primero(animeIn.accionesRapidas, deRama('accionesRapidas').anime,
            animeSec.accionesRapidas), 'anime'),
        menus: menusPanel(
          primero(animeIn.menus, deRama('menus').anime, animeSec.menus), 'anime'),
        atajos: atajosPanel(
          fuenteAtajos('anime', animeSec.atajos, animeIn.atajos),
          'anime', usadosGlobales),
      },
      biblioteca: {
        layoutObras: layoutPanel(
          primero(bibIn.layoutObras, bibSec.layoutObras, entrada.layoutObras),
          'rejilla'),
        layoutVolumenes: layoutPanel(
          primero(bibIn.layoutVolumenes, bibSec.layoutVolumenes,
            entrada.layoutVolumenes), 'lista'),
        columnas: columnasPanel(
          primero(bibIn.columnas, bibSec.columnas, entrada.columnasBiblioteca),
          'auto'),
        columnasVolumenes: columnasPanel(
          primero(bibIn.columnasVolumenes, bibSec.columnasVolumenes,
            entrada.columnasVolumenes), 'auto'),
        accionesRapidas: listaAccionesPanel(
          primero(bibIn.accionesRapidas, deRama('accionesRapidas').biblioteca,
            bibSec.accionesRapidas), 'biblioteca'),
        menus: menusPanel(
          primero(bibIn.menus, deRama('menus').biblioteca, bibSec.menus),
          'biblioteca'),
        atajos: atajosPanel(
          fuenteAtajos('biblioteca', bibSec.atajos, bibIn.atajos),
          'biblioteca', usadosGlobales),
      },
    };
  }
  var TECLAS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End',
    'PageUp', 'PageDown', 'Enter', 'Escape', 'Tab', 'Space', ',', '.', '/', ';', "'",
    '[', ']', '-', '=', '`', '\\'];
  // Atajo canónico "Control+Alt+Shift+Meta+Tecla" o '' (sin atajo). Exige al
  // menos un modificador para no secuestrar la escritura normal.
  function normalizarAtajo(v) {
    if (v === '' || v === null || v === undefined) return '';
    if (typeof v !== 'string' || v.length > 40) return null;
    var partes = v.split('+').map(function (p) { return p.trim(); }).filter(Boolean);
    if (partes.length < 2) return null;
    var mods = { Control: 0, Alt: 0, Shift: 0, Meta: 0 };
    var tecla = partes[partes.length - 1];
    for (var i = 0; i < partes.length - 1; i++) {
      var crudo = partes[i].toLowerCase();
      var m = { ctrl: 'Control', control: 'Control', alt: 'Alt', shift: 'Shift', meta: 'Meta' }[crudo];
      if (!(m in mods) || mods[m]) return null;
      mods[m] = 1;
    }
    if (!mods.Control && !mods.Alt && !mods.Meta) return null; // Shift solo no basta
    if (/^[a-z0-9]$/i.test(tecla)) tecla = tecla.toUpperCase();
    else if (tecla === ' ') tecla = 'Space';
    else if (TECLAS.indexOf(tecla) < 0) return null;
    return ['Control', 'Alt', 'Shift', 'Meta'].filter(function (m) { return mods[m]; })
      .concat(tecla).join('+');
  }
  // Combinaciones que el navegador/SO se reserva: no se aceptan como atajo.
  var RESERVADOS = ['Control+W', 'Control+T', 'Control+N', 'Control+R', 'Control+L',
    'Control+Q', 'Control+Shift+T', 'Control+Shift+N', 'Control+Shift+W',
    'Alt+F4', 'Meta+Q', 'Meta+W', 'Control+Tab', 'Control+Shift+Tab'];
  function atajoDeEvento(e) {
    if (!e || typeof e.key !== 'string') return null;
    if (['Control', 'Alt', 'Shift', 'Meta'].indexOf(e.key) >= 0) return null;
    var tecla = e.key === ' ' ? 'Space' : e.key;
    return normalizarAtajo([e.ctrlKey && 'Control', e.altKey && 'Alt',
      e.shiftKey && 'Shift', e.metaKey && 'Meta', tecla].filter(Boolean).join('+'));
  }
  function validar(entrada) {
    var d = defaults();
    if (!esObj(entrada)) return d;
    var orden = listaOrdenable(entrada.orden, PANELES, function () { return true; })
      .map(function (x) { return x.id; });
    var g = esObj(entrada.gestos) ? entrada.gestos : {};
    var p = esObj(entrada.portadas) ? entrada.portadas : {};
    var t = esObj(entrada.tarjetas) ? entrada.tarjetas : {};
    var desc = esObj(entrada.descubrir) ? entrada.descubrir : {};
    var menus = esObj(entrada.menus) ? entrada.menus : {};
    var at = esObj(entrada.atajos) ? entrada.atajos : {};
    var atajos = {}, usados = {};
    ['anterior', 'siguiente', 'personalizacion'].forEach(function (k) {
      // Ausente = valor por defecto; '' explícito = sin atajo.
      var v = at[k] === undefined ? d.atajos[k] : normalizarAtajo(at[k]);
      if (v === null || RESERVADOS.indexOf(v) >= 0 || (v && usados[v])) v = d.atajos[k];
      if (v && usados[v]) v = ''; // el defecto también chocaba: sin atajo
      if (v) usados[v] = 1;
      atajos[k] = v;
    });
    return {
      orden: orden,
      inicio: unoDe(entrada.inicio, PANELES, d.inicio),
      // Migración v1.1.1: sin marca de elección expresa, el antiguo
      // defecto 'arriba' pasa al indicador inferior; 'abajo'/'ocultas'
      // solo podían venir de una elección y se respetan.
      pestanas: (function () {
        var v = unoDe(entrada.pestanas,
          ['indicador', 'arriba', 'abajo', 'ocultas'], d.pestanas);
        if (v === 'arriba' && entrada.pestanasElegidas !== true) return 'indicador';
        return v;
      })(),
      pestanasElegidas: bool(entrada.pestanasElegidas, false),
      gestos: {
        borde: bool(g.borde, d.gestos.borde),
        cabecera: bool(g.cabecera, d.gestos.cabecera),
        completo: bool(g.completo, d.gestos.completo),
        botones: bool(g.botones, d.gestos.botones),
        teclado: bool(g.teclado, d.gestos.teclado),
        recargar: bool(g.recargar, d.gestos.recargar),
      },
      sensibilidad: num(entrada.sensibilidad, 0.5, 2, d.sensibilidad),
      animacion: unoDe(entrada.animacion, ['deslizamiento', 'fundido', 'ninguna'], d.animacion),
      densidad: unoDe(entrada.densidad, ['compacta', 'comoda'], d.densidad),
      portadas: {
        descubrir: num(p.descubrir, 0.7, 1.5, 1),
        anime: num(p.anime, 0.7, 1.5, 1),
        biblioteca: num(p.biblioteca, 0.7, 1.5, 1),
      },
      tema: unoDe(entrada.tema, ['auto', 'claro', 'oscuro'], d.tema),
      acento: unoDe(entrada.acento, Object.keys(ACENTOS), d.acento),
      tarjetas: {
        radio: Math.round(num(t.radio, 0, 24, d.tarjetas.radio)),
        sombra: bool(t.sombra, d.tarjetas.sombra),
        borde: bool(t.borde, d.tarjetas.borde),
      },
      descubrir: {
        // Fuente inicial de novedades. Las preferencias antiguas de
        // calendario/temporada se descartan sin perder el resto; una
        // fuente manual guardada también es válida como inicial.
        fuente: (typeof desc.fuente === 'string'
          && /^[a-z0-9-]{1,40}$/i.test(desc.fuente)) ? desc.fuente : d.descubrir.fuente,
        // v1.9.0: marcas «Nuevo» y contador por fuente en Descubrir.
        avisosNuevos: bool(desc.avisosNuevos, d.descubrir.avisosNuevos),
      },
      accionesRapidas: listaOrdenable(entrada.accionesRapidas, ACCIONES,
        function (id) { return id === 'actualizar' || id === 'personalizar'; }),
      menus: {
        contextual: bool(menus.contextual, d.menus.contextual),
        anadir: bool(menus.anadir, d.menus.anadir),
        fuente: bool(menus.fuente, bool(menus.anilist, d.menus.fuente)),
        copiar: bool(menus.copiar, d.menus.copiar),
      },
      atajos: atajos,
      paneles: validarPaneles(entrada, usados),
    };
  }
  // Variables CSS --ab-* que consume cualquier panel. Densidad compacta =
  // aspecto AnimeAV1 actual; cómoda = más aire y texto algo mayor.
  function varsDePrefs(prefs) {
    var p = validar(prefs);
    var a = ACENTOS[p.acento];
    var comoda = p.densidad === 'comoda';
    return {
      '--ab-acento': 'light-dark(' + a.claro + ',' + a.oscuro + ')',
      '--ab-acento-claro': a.claro,
      '--ab-acento-oscuro': a.oscuro,
      '--ab-acento-relleno': a.relleno,
      '--ab-acento-sobre-relleno': '#ffffff',
      '--ab-radio-tarjeta': p.tarjetas.radio + 'px',
      '--ab-borde-tarjeta': p.tarjetas.borde ? '1px' : '0px',
      '--ab-sombra-tarjeta': p.tarjetas.sombra
        ? 'light-dark(0 1px 4px rgba(20,24,36,.10),0 1px 4px rgba(0,0,0,.45))' : 'none',
      '--ab-gap': comoda ? '12px' : '8px',
      '--ab-pad': comoda ? '16px' : '12px',
      '--ab-pad-tarjeta': comoda ? '10px' : '7px',
      '--ab-fuente': comoda ? '14px' : '13px',
      '--ab-portada-descubrir': String(p.portadas.descubrir),
      '--ab-portada-anime': String(p.portadas.anime),
      '--ab-portada-biblioteca': String(p.portadas.biblioteca),
      '--ab-sensibilidad': String(p.sensibilidad),
    };
  }
  var TEMA_A_LEGADO = { auto: 'auto', claro: 'light', oscuro: 'dark' };
  var LEGADO_A_TEMA = { auto: 'auto', light: 'claro', dark: 'oscuro' };
  /*__PURE_END__*/

  var suscriptores = [];
  var actuales = defaults();
  var canal = null;
  try {
    if (typeof BroadcastChannel === 'function') canal = new BroadcastChannel(CLAVE);
  } catch (e) { canal = null; }

  function leerGuardadas() {
    var d = defaults();
    try {
      var crudo = localStorage.getItem(CLAVE);
      if (crudo) d = validar(JSON.parse(crudo));
    } catch (e) {}
    // Si la clave antigua difiere, la escribió el control de tema de Anime
    // (guardar() siempre escribe ambas a la vez): manda ella y se adopta.
    try {
      var legado = localStorage.getItem('tema');
      if (LEGADO_A_TEMA[legado]) d.tema = LEGADO_A_TEMA[legado];
    } catch (e) {}
    return d;
  }
  function notificar(origen) {
    suscriptores.slice().forEach(function (fn) {
      try { fn(actuales, origen); } catch (e) {}
    });
  }
  function aplicar(entrada, origen) {
    actuales = validar(entrada);
    var raiz = document.documentElement;
    raiz.dataset.tema = TEMA_A_LEGADO[actuales.tema];
    raiz.dataset.abTema = actuales.tema;
    raiz.dataset.abAcento = actuales.acento;
    raiz.dataset.abDensidad = actuales.densidad;
    raiz.dataset.abAnimacion = actuales.animacion;
    var vars = varsDePrefs(actuales);
    Object.keys(vars).forEach(function (k) { raiz.style.setProperty(k, vars[k]); });
    notificar(origen || 'aplicar');
    return actuales;
  }
  function guardar(entrada) {
    var prefs = validar(entrada);
    var persistido = true;
    try { localStorage.setItem(CLAVE, JSON.stringify(prefs)); } catch (e) { persistido = false; }
    try { localStorage.setItem('tema', TEMA_A_LEGADO[prefs.tema]); } catch (e) {}
    prefs._persistido = persistido;
    aplicar(prefs, 'guardar');
    if (canal) {
      try { canal.postMessage({ type: 'personalizacion', prefs: prefs }); } catch (e) {}
    }
    return prefs;
  }
  aplicar(leerGuardadas(), 'inicial');
  // Converger la clave antigua sin pisar un tema que Anime acabe de poner:
  // solo se escribe si difiere de lo que dicen las preferencias guardadas.
  try {
    if (localStorage.getItem('tema') !== TEMA_A_LEGADO[actuales.tema]) {
      localStorage.setItem('tema', TEMA_A_LEGADO[actuales.tema]);
    }
  } catch (e) {}

  window.addEventListener('storage', function (e) {
    if (e.key === CLAVE) {
      try { aplicar(e.newValue ? JSON.parse(e.newValue) : defaults(), 'storage'); } catch (err) {}
    } else if (e.key === 'tema' && LEGADO_A_TEMA[e.newValue]
      && LEGADO_A_TEMA[e.newValue] !== actuales.tema) {
      // Anime cambió el tema con su control antiguo: se adopta y persiste.
      var prefs = validar(actuales);
      prefs.tema = LEGADO_A_TEMA[e.newValue];
      guardar(prefs);
    } else if (e.key === null) {
      aplicar(leerGuardadas(), 'storage');
    }
  });
  if (canal) {
    canal.onmessage = function (e) {
      var m = e && e.data;
      if (m && m.type === 'personalizacion' && esObj(m.prefs)) aplicar(m.prefs, 'canal');
    };
  }
  // Compatibilidad con el código antiguo que cambiaba el tema.
  window.__aplicarTema = function (modo) {
    if (!LEGADO_A_TEMA[modo]) return;
    var prefs = validar(actuales);
    prefs.tema = LEGADO_A_TEMA[modo];
    guardar(prefs);
  };
  window.AnimeBibliotecaPrefs = {
    CLAVE: CLAVE,
    PANELES: PANELES.slice(),
    FUENTES: FUENTES.slice(),
    ACCIONES: ACCIONES.slice(),
    ACENTOS: ACENTOS,
    RESERVADOS: RESERVADOS.slice(),
    PANELES_PREFS: PANELES_PREFS,
    defaults: defaults,
    validar: validar,
    leer: function () { return validar(actuales); },
    guardar: guardar,
    aplicar: function (prefs) { return aplicar(prefs, 'manual'); },
    suscribir: function (fn) {
      if (typeof fn !== 'function') return function () {};
      suscriptores.push(fn);
      return function () {
        var i = suscriptores.indexOf(fn);
        if (i >= 0) suscriptores.splice(i, 1);
      };
    },
    normalizarAtajo: normalizarAtajo,
    atajoDeEvento: atajoDeEvento,
    varsDePrefs: varsDePrefs,
  };
})();
