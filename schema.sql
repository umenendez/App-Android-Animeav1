-- Esquema D1 de AnimeAV1 Tracker (Worker 1.31.0).
--
-- Idempotente: se puede ejecutar varias veces sin romper nada
-- (CREATE TABLE / CREATE INDEX IF NOT EXISTS).
--
--   wrangler d1 execute <nombre-de-tu-d1> --file schema.sql
--
-- Notas:
-- · En una base ya existente, estas sentencias no alteran las tablas que ya
--   están. Las columnas nuevas de push_subs (secreto_hash, ip_hash,
--   actualizado) las añade el propio Worker al arrancar con una migración
--   aditiva (PRAGMA table_info + ALTER TABLE), porque SQLite no tiene
--   «ADD COLUMN IF NOT EXISTS».
-- · Las tablas enlaces_publicos y push_* también las crea el Worker solo la
--   primera vez que se usan; están aquí para que el esquema completo quede
--   documentado y se pueda crear de una vez.
-- · Sin claves foráneas, como en el esquema histórico: la integridad la
--   mantiene el Worker (autorización por lista y borrados en orden).
-- · Los tiempos son milisegundos desde epoch (INTEGER), como usa el Worker.

-- Usuarios que han iniciado sesión con Google (sub = identificador de Google)
CREATE TABLE IF NOT EXISTS usuarios (
  sub           TEXT PRIMARY KEY,
  email         TEXT NOT NULL,
  nombre        TEXT NOT NULL DEFAULT '',
  creado        INTEGER NOT NULL,
  ultimo_acceso INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios (email);

-- Listas en la nube
CREATE TABLE IF NOT EXISTS listas (
  id          TEXT PRIMARY KEY,
  propietario TEXT NOT NULL,               -- usuarios.sub
  nombre      TEXT NOT NULL,
  generos     TEXT NOT NULL DEFAULT '[]',  -- JSON: lista de géneros
  creado      INTEGER NOT NULL,
  actualizado INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listas_propietario ON listas (propietario);

-- Miembros con los que se comparte una lista (rol: 'lectura' | 'edicion')
CREATE TABLE IF NOT EXISTS miembros (
  lista_id TEXT NOT NULL,
  email    TEXT NOT NULL,
  rol      TEXT NOT NULL DEFAULT 'lectura',
  PRIMARY KEY (lista_id, email)
);
CREATE INDEX IF NOT EXISTS idx_miembros_email ON miembros (email);

-- Series de cada lista. «actualizado» es la hora del cambio en el cliente
-- (last-write-wins) y «servidor» la hora en que lo guardó el Worker
-- (cursor de sincronización: GET series?since=<servidor>).
-- Las borradas se quedan como tombstone (borrada = 1) para propagar el borrado.
CREATE TABLE IF NOT EXISTS series (
  lista_id       TEXT NOT NULL,
  id             TEXT NOT NULL,
  titulo         TEXT NOT NULL DEFAULT '',
  url            TEXT NOT NULL DEFAULT '',
  nota           REAL,                      -- 0..10, NULL = sin valorar
  estado         TEXT NOT NULL DEFAULT '',
  genero         TEXT NOT NULL DEFAULT '',
  portada        TEXT NOT NULL DEFAULT '',
  ultimo_cap_url TEXT NOT NULL DEFAULT '',
  extra          TEXT NOT NULL DEFAULT '{}', -- JSON con campos extra del cliente
  actualizado    INTEGER NOT NULL,
  servidor       INTEGER NOT NULL,
  borrada        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lista_id, id)
);
CREATE INDEX IF NOT EXISTS idx_series_lista_servidor ON series (lista_id, servidor);

-- Enlace público de solo lectura de una lista (como mucho uno por lista)
CREATE TABLE IF NOT EXISTS enlaces_publicos (
  token    TEXT PRIMARY KEY,
  lista_id TEXT NOT NULL UNIQUE,
  creado   INTEGER NOT NULL
);

-- Notificaciones push -------------------------------------------------------

-- Configuración push: 'vapid' (par de claves histórico, si no se usan los
-- secrets VAPID_PUBLIC_JWK / VAPID_PRIVATE_JWK) y 'origen' (URL del Worker).
CREATE TABLE IF NOT EXISTS push_config (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- Suscripciones push por dispositivo. secreto_hash = SHA-256 del secreto de
-- dispositivo del cliente (NULL en suscripciones legacy); ip_hash = SHA-256
-- con sal de la IP de alta/actualización, para el cupo por IP.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint     TEXT PRIMARY KEY,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  series       TEXT NOT NULL DEFAULT '[]', -- JSON: [{s: slug, t: título, v: visto, a: avisado}]
  creado       INTEGER NOT NULL,
  sincronizado INTEGER NOT NULL,
  ultimo_aviso INTEGER,
  fallos       INTEGER NOT NULL DEFAULT 0,
  secreto_hash TEXT,
  ip_hash      TEXT,
  actualizado  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_push_subs_ip_hash ON push_subs (ip_hash);
CREATE INDEX IF NOT EXISTS idx_push_subs_sincronizado ON push_subs (sincronizado);

-- Último capítulo publicado conocido por serie (slug de animeav1.com)
CREATE TABLE IF NOT EXISTS push_caps (
  slug       TEXT PRIMARY KEY,
  maximo     INTEGER,
  comprobado INTEGER NOT NULL
);
