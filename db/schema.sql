-- =====================================================================
-- VozTec (versión Node.js) - Estructura de la base de datos
-- Se ejecuta con:  npm run init-db
-- Es seguro ejecutarlo varias veces: no borra datos.
-- =====================================================================

-- Áreas que reciben quejas (RF-06). Plazos y palabras clave se cambian
-- desde el panel de Configuración, sin tocar el código (RNF-08).
CREATE TABLE IF NOT EXISTS areas (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre         VARCHAR(100) NOT NULL UNIQUE,
    correo         VARCHAR(120) NOT NULL,
    plazo_dias     SMALLINT     NOT NULL DEFAULT 5 CHECK (plazo_dias BETWEEN 1 AND 30),
    palabras_clave TEXT[]       NOT NULL DEFAULT '{}',
    -- TRUE = recibe los casos delicados (acoso o riesgo, RF-12)
    es_autoridad   BOOLEAN      NOT NULL DEFAULT FALSE,
    activa         BOOLEAN      NOT NULL DEFAULT TRUE
);

-- Temas que elige el usuario en el formulario (RF-01, RF-05).
-- area_id NULL = "Otro": se clasifica por palabras clave.
CREATE TABLE IF NOT EXISTS temas (
    id       INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    nombre   VARCHAR(80) NOT NULL UNIQUE,
    area_id  INTEGER REFERENCES areas(id),
    orden    SMALLINT NOT NULL DEFAULT 0
);

-- Ajustes generales (palabras urgentes, correo de la Coordinación...).
CREATE TABLE IF NOT EXISTS configuracion (
    clave  VARCHAR(50) PRIMARY KEY,
    valor  TEXT NOT NULL
);

-- Personal que entra al panel, con su rol (RF-15, RN-06).
CREATE TABLE IF NOT EXISTS usuarios (
    id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    usuario        VARCHAR(50)  NOT NULL UNIQUE,
    nombre         VARCHAR(100) NOT NULL,
    password_hash  VARCHAR(100) NOT NULL,           -- bcrypt, nunca texto plano
    rol            VARCHAR(20)  NOT NULL CHECK (rol IN ('coordinacion', 'area', 'direccion')),
    area_id        INTEGER REFERENCES areas(id),
    activo         BOOLEAN      NOT NULL DEFAULT TRUE,
    creado         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    ultimo_acceso  TIMESTAMPTZ,
    CONSTRAINT usuario_area_requerida CHECK (rol <> 'area' OR area_id IS NOT NULL)
);

-- Contador de folios por año: VT-2026-00001, VT-2026-00002...
-- La actualización bloquea la fila, así dos registros simultáneos
-- nunca reciben el mismo número (RF-03).
CREATE TABLE IF NOT EXISTS folio_contador (
    anio    SMALLINT PRIMARY KEY,
    ultimo  INTEGER  NOT NULL
);

CREATE TABLE IF NOT EXISTS solicitudes (
    id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    folio               VARCHAR(20)  NOT NULL UNIQUE,
    fecha               TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    canal               VARCHAR(20)  NOT NULL DEFAULT 'Web' CHECK (canal IN ('QR', 'Web')),
    tipo                VARCHAR(20)  NOT NULL CHECK (tipo IN ('Queja', 'Sugerencia')),
    tema_id             INTEGER      REFERENCES temas(id),
    area_id             INTEGER      REFERENCES areas(id),
    clasificacion       VARCHAR(20)  NOT NULL
                        CHECK (clasificacion IN ('tema', 'palabras', 'urgente', 'manual', 'sin clasificar')),
    descripcion         TEXT         NOT NULL CHECK (char_length(descripcion) BETWEEN 10 AND 1000),
    -- Anónima: no se guarda nombre ni correo (RF-02, RNF-06). No se guarda IP.
    anonima             BOOLEAN      NOT NULL DEFAULT TRUE,
    nombre              VARCHAR(100),
    correo              VARCHAR(120),
    foto                VARCHAR(60),
    urgente             BOOLEAN      NOT NULL DEFAULT FALSE,
    estado              VARCHAR(20)  NOT NULL
                        CHECK (estado IN ('Sin turnar', 'Turnada', 'En proceso', 'Atendida')),
    fecha_limite        DATE,
    recordatorio_enviado BOOLEAN     NOT NULL DEFAULT FALSE,
    escalada            BOOLEAN      NOT NULL DEFAULT FALSE,
    respuesta           TEXT         CHECK (respuesta IS NULL OR char_length(respuesta) <= 2000),
    respondido_por      INTEGER      REFERENCES usuarios(id),
    fecha_respuesta     TIMESTAMPTZ,
    calificacion        SMALLINT     CHECK (calificacion BETWEEN 1 AND 5),
    fecha_calificacion  TIMESTAMPTZ,
    CONSTRAINT anonima_sin_datos CHECK (NOT anonima OR (nombre IS NULL AND correo IS NULL)),
    CONSTRAINT turnada_con_area  CHECK (estado = 'Sin turnar' OR area_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_sol_area_estado ON solicitudes (area_id, estado);
CREATE INDEX IF NOT EXISTS idx_sol_fecha       ON solicitudes (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_sol_limite      ON solicitudes (fecha_limite) WHERE estado <> 'Atendida';

-- Bitácora: cada cambio queda registrado con fecha y rol (RF-16, RNF-09).
CREATE TABLE IF NOT EXISTS historial (
    id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    solicitud_id  INTEGER     NOT NULL REFERENCES solicitudes(id),
    fecha         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accion        VARCHAR(40) NOT NULL,
    detalle       TEXT,
    rol           VARCHAR(20) NOT NULL,      -- 'sistema', 'usuario', 'area', 'coordinacion'
    usuario_id    INTEGER REFERENCES usuarios(id)
);
CREATE INDEX IF NOT EXISTS idx_historial_sol ON historial (solicitud_id, fecha);

-- Bandeja de avisos por correo (RF-07, RF-08). Si no hay servidor de
-- correo configurado, quedan aquí como "simulados" y se ven en el panel.
CREATE TABLE IF NOT EXISTS avisos (
    id            INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    tipo          VARCHAR(20) NOT NULL
                  CHECK (tipo IN ('turno', 'recordatorio', 'escalamiento', 'urgente', 'respuesta')),
    solicitud_id  INTEGER     REFERENCES solicitudes(id),
    destinatario  VARCHAR(120) NOT NULL,
    asunto        VARCHAR(200) NOT NULL,
    cuerpo        TEXT        NOT NULL,
    estado        VARCHAR(20) NOT NULL DEFAULT 'simulado' CHECK (estado IN ('simulado', 'enviado', 'error'))
);
