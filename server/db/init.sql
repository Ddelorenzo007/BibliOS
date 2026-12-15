-- ============================================================================
-- BibliOS - Esquema de base de datos (PostgreSQL)
-- UTN FRLP - Biblioteca central
--
-- Sincronizado con el esquema real de src/main/database/database.js
-- (SQLite, entorno de desarrollo) al momento de la migración a Postgres.
-- Cualquier cambio de esquema futuro debe aplicarse en los DOS lugares:
-- acá (Postgres, producción) y en createTables()/las migraciones de
-- database.js (SQLite, si se lo sigue usando localmente).
-- ============================================================================


-- ============================================================================
-- USUARIOS (autenticación: administradores y bibliotecarios)
-- ============================================================================
CREATE TABLE usuarios (
    id              SERIAL PRIMARY KEY,
    usuario         VARCHAR(50) NOT NULL UNIQUE,
    passwordHash    VARCHAR(255) NOT NULL,
    salt            VARCHAR(64) NOT NULL,
    nombre          VARCHAR(150),
    rol             VARCHAR(30) NOT NULL DEFAULT 'bibliotecario'
                        CHECK (rol IN ('administrador', 'bibliotecario')),
    estado          VARCHAR(20) NOT NULL DEFAULT 'activo'
                        CHECK (estado IN ('activo', 'inactivo')),
    fechaCreacion   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_usuarios_usuario ON usuarios(usuario);


-- ============================================================================
-- SOCIOS
-- ============================================================================
CREATE TABLE socios (
    id              SERIAL PRIMARY KEY,
    nombre          VARCHAR(100) NOT NULL,
    apellido        VARCHAR(100) NOT NULL,
    dni             VARCHAR(15) NOT NULL UNIQUE,
    legajo          VARCHAR(30) UNIQUE,
    tipoSocio       VARCHAR(20) NOT NULL
                        CHECK (tipoSocio IN ('alumno', 'graduado', 'docente', 'no_docente')),
    email           VARCHAR(150) NOT NULL UNIQUE,
    telefono        VARCHAR(30),
    direccion       VARCHAR(200),
    estado          VARCHAR(20) NOT NULL DEFAULT 'activo'
                        CHECK (estado IN ('activo', 'inactivo', 'sancionado')),
    observaciones   TEXT,
    fechaRegistro   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_socios_dni ON socios(dni);
CREATE INDEX idx_socios_legajo ON socios(legajo);
CREATE INDEX idx_socios_estado ON socios(estado);
CREATE INDEX idx_socios_nombre_apellido ON socios(nombre, apellido);


-- ============================================================================
-- GESTIÓN BIBLIOGRÁFICA: personas, obras, tomos, ejemplares
-- ============================================================================

CREATE TABLE personas (
    id              SERIAL PRIMARY KEY,
    nombre          VARCHAR(100) NOT NULL,
    apellido        VARCHAR(100),
    fechaCreacion   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_personas_apellido ON personas(apellido);

CREATE TABLE obras (
    id                  SERIAL PRIMARY KEY,
    isbn                VARCHAR(20) UNIQUE, -- opcional: Postgres permite múltiples NULL en una columna UNIQUE
    titulo              VARCHAR(300) NOT NULL,
    subtitulo           VARCHAR(300),
    categoria           VARCHAR(100),
    editorial           VARCHAR(150),
    lugarPublicacion    VARCHAR(150),
    anioPublicacion     INTEGER,
    edicion             VARCHAR(50),
    idioma              VARCHAR(50),
    descripcion         TEXT,
    cabecera            VARCHAR(50),
    -- Ampliación catalográfica (Bloque 2): datos para fichas UTN-FRLP
    numeroClasificacion VARCHAR(100),  -- ej. 621.317-111
    anchoCm             VARCHAR(50),   -- ej. 25 cm
    paginacion          VARCHAR(100),  -- ej. pag. varia / 320 p.
    serie               VARCHAR(255),  -- ej. Principles and applications in engineering
    temaPrincipal       VARCHAR(150),  -- ej. ELECTRICIDAD
    palabrasClave       TEXT,          -- ej. MEDICIONES, INSTRUMENTACIÓN
    ubicacionEstanteria VARCHAR(100),  -- clasificación alfanumérica de estantería (ej. ETRICA h-4)
    motivoBaja          TEXT, -- motivo obligatorio al dar de baja la obra
    estado              VARCHAR(20) NOT NULL DEFAULT 'activo'
                            CHECK (estado IN ('activo', 'inactivo')),
    fechaCreacion       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_obras_titulo ON obras(titulo);
CREATE INDEX idx_obras_estado ON obras(estado);
CREATE INDEX idx_obras_isbn ON obras(isbn);
CREATE INDEX idx_obras_categoria ON obras(categoria);
CREATE INDEX idx_obras_numero_clasificacion ON obras(numeroClasificacion);

CREATE TABLE obra_personas (
    id          SERIAL PRIMARY KEY,
    obraId      INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
    personaId   INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    rol         VARCHAR(30) NOT NULL DEFAULT 'autor'
                    CHECK (rol IN ('autor', 'compilador', 'traductor', 'director', 'coordinador', 'otro')),
    orden       INTEGER NOT NULL DEFAULT 1,
    UNIQUE (obraId, personaId, rol)
);

CREATE INDEX idx_obra_personas_obra ON obra_personas(obraId);
CREATE INDEX idx_obra_personas_persona ON obra_personas(personaId);

CREATE TABLE tomos (
    id              SERIAL PRIMARY KEY,
    obraId          INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
    numero          VARCHAR(30) NOT NULL DEFAULT 'Único',
    paginas         VARCHAR(20),
    anioPublicacion INTEGER,
    descripcion     TEXT,
    UNIQUE (obraId, numero)
);

CREATE INDEX idx_tomos_obra ON tomos(obraId);

CREATE TABLE ejemplares (
    id                  SERIAL PRIMARY KEY,
    tomoId              INTEGER NOT NULL REFERENCES tomos(id) ON DELETE RESTRICT,
    numeroControl       VARCHAR(30) NOT NULL UNIQUE,
    numeroInventario    VARCHAR(30) NOT NULL UNIQUE,
    ubicacion           VARCHAR(100), -- Para el texto libre (ej. "Estante 5")
    tipoUbicacion       VARCHAR(50) DEFAULT 'deposito' CHECK (tipoUbicacion IN ('deposito', 'sala')), -- NUEVA COLUMNA
    estado              VARCHAR(20) NOT NULL DEFAULT 'disponible' CHECK (estado IN ('disponible', 'prestado', 'reservado', 'en_reparacion', 'extraviado', 'baja')),
    motivoBaja          TEXT, -- motivo obligatorio al pasar el ejemplar a estado 'baja'
    fechaAlta           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ejemplares_tomo ON ejemplares(tomoId);
CREATE INDEX idx_ejemplares_estado ON ejemplares(estado);
CREATE INDEX idx_ejemplares_tipoUbicacion ON ejemplares(tipoUbicacion);

-- ============================================================================
-- CIRCULACIÓN: préstamos, renovaciones, reservas, sanciones
-- ============================================================================

CREATE TABLE prestamos (
    id                          SERIAL PRIMARY KEY,
    ejemplarId                  INTEGER REFERENCES ejemplares(id) ON DELETE SET NULL,
    socioId                     INTEGER REFERENCES socios(id) ON DELETE SET NULL,
    usuarioId                   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    fechaPrestamo               TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechaDevolucionPrevista     TIMESTAMPTZ NOT NULL,
    fechaDevolucionReal         TIMESTAMPTZ,
    estado                      VARCHAR(20) NOT NULL DEFAULT 'activo'
                                    CHECK (estado IN ('activo', 'devuelto', 'vencido')),
    observaciones               TEXT
);

CREATE INDEX idx_prestamos_ejemplar ON prestamos(ejemplarId);
CREATE INDEX idx_prestamos_socio ON prestamos(socioId);
CREATE INDEX idx_prestamos_estado ON prestamos(estado);
CREATE INDEX idx_prestamos_fechaDevolucionPrevista ON prestamos(fechaDevolucionPrevista);

CREATE TABLE renovaciones (
    id                          SERIAL PRIMARY KEY,
    prestamoId                  INTEGER NOT NULL REFERENCES prestamos(id) ON DELETE CASCADE,
    usuarioId                   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    fechaRenovacion              TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechaDevolucionAnterior      TIMESTAMPTZ NOT NULL,
    nuevaFechaDevolucion         TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_renovaciones_prestamo ON renovaciones(prestamoId);

CREATE TABLE reservas (
    id                  SERIAL PRIMARY KEY,
    obraId              INTEGER NOT NULL REFERENCES obras(id) ON DELETE CASCADE,
    socioId             INTEGER NOT NULL REFERENCES socios(id) ON DELETE CASCADE,
    ejemplarAsignadoId  INTEGER REFERENCES ejemplares(id) ON DELETE SET NULL,
    prioridad           INTEGER NOT NULL,
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                            CHECK (estado IN ('pendiente', 'atendida', 'cancelada', 'vencida')),
    fechaReserva        TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechaAtencion       TIMESTAMPTZ,
    fechaLimiteRetiro   TIMESTAMPTZ, -- 5 días desde que el ejemplar quedó apartado; NULL = reserva en espera (no vence)
    observaciones       TEXT
);

CREATE INDEX idx_reservas_obra ON reservas(obraId);
CREATE INDEX idx_reservas_socio ON reservas(socioId);
CREATE INDEX idx_reservas_estado ON reservas(estado);

CREATE TABLE sanciones (
    id              SERIAL PRIMARY KEY,
    socioId         INTEGER NOT NULL REFERENCES socios(id) ON DELETE CASCADE,
    usuarioId       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    motivo          VARCHAR(300) NOT NULL,
    fechaInicio     TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechaFin        TIMESTAMPTZ NOT NULL,
    estado          VARCHAR(20) NOT NULL DEFAULT 'vigente'
                        CHECK (estado IN ('vigente', 'finalizada')),
    observaciones   TEXT,
    CONSTRAINT chk_sancion_fechas CHECK (fechaFin > fechaInicio)
);

CREATE INDEX idx_sanciones_socio ON sanciones(socioId);
CREATE INDEX idx_sanciones_estado ON sanciones(estado);


-- ============================================================================
-- AUDITORÍA
-- ============================================================================
CREATE TABLE auditoria (
    id              SERIAL PRIMARY KEY,
    usuarioId       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    accion          VARCHAR(50) NOT NULL,
    modulo          VARCHAR(50) NOT NULL,
    entidadId       INTEGER,
    detalle         TEXT,
    resultado       VARCHAR(10) NOT NULL DEFAULT 'exito' CHECK (resultado IN ('exito', 'fallo')),
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_auditoria_modulo ON auditoria(modulo);
CREATE INDEX idx_auditoria_fecha ON auditoria(fecha);


-- ============================================================================
-- INGRESOS A SALA
-- ============================================================================
CREATE TABLE ingresos (
    id              SERIAL PRIMARY KEY,
    socioId         INTEGER REFERENCES socios(id) ON DELETE CASCADE, -- NULL para no socios (visitantes externos)
    fechaHora       TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechaHoraSalida TIMESTAMPTZ, -- NULL mientras la persona siga en la biblioteca
    tipoSala        VARCHAR(20) NOT NULL DEFAULT 'silenciosa'
                        CHECK (tipoSala IN ('parlante', 'silenciosa')),
    esSocio         BOOLEAN NOT NULL DEFAULT TRUE,
    nombreVisitante VARCHAR(150),
    dniVisitante    VARCHAR(20),
    especialidad    VARCHAR(100),
    observaciones   TEXT
);

CREATE INDEX idx_ingresos_socio ON ingresos(socioId);
CREATE INDEX idx_ingresos_fechaHora ON ingresos(fechaHora);


-- ============================================================================
-- DOCUMENTACIÓN INSTITUCIONAL
-- ============================================================================
CREATE TABLE documentos_institucionales (
    id              SERIAL PRIMARY KEY,
    nombre          VARCHAR(200) NOT NULL,
    categoria       VARCHAR(50) NOT NULL,
    rutaArchivo     VARCHAR(500) NOT NULL,
    tipo            VARCHAR(10) NOT NULL CHECK (tipo IN ('pdf', 'doc', 'docx')),
    descripcion     TEXT,
    estado          VARCHAR(20) NOT NULL DEFAULT 'activo'
                        CHECK (estado IN ('activo', 'inactivo')),
    usuarioId       INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    fechaSubida     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_documentos_categoria ON documentos_institucionales(categoria);
CREATE INDEX idx_documentos_estado ON documentos_institucionales(estado);


-- ============================================================================
-- MIGRACIONES IDÉMPOTENTES (para bases ya creadas antes de estos cambios)
-- Se ejecutan también al arrancar el servidor vía server/db/migrate.js.
-- ADD COLUMN IF NOT EXISTS / DROP NOT NULL no pierden datos existentes.
-- ============================================================================
ALTER TABLE obras ALTER COLUMN isbn DROP NOT NULL;
ALTER TABLE obras ADD COLUMN IF NOT EXISTS motivoBaja TEXT;
ALTER TABLE reservas ADD COLUMN IF NOT EXISTS fechaLimiteRetiro TIMESTAMPTZ;
ALTER TABLE ejemplares ADD COLUMN IF NOT EXISTS motivoBaja TEXT;

-- Ampliación catalográfica (Bloque 2): campos para las fichas bibliotecarias.
-- ADD COLUMN IF NOT EXISTS no pierde datos existentes.
ALTER TABLE obras ADD COLUMN IF NOT EXISTS numeroClasificacion VARCHAR(100);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS anchoCm VARCHAR(50);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS paginacion VARCHAR(100);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS serie VARCHAR(255);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS temaPrincipal VARCHAR(150);
ALTER TABLE obras ADD COLUMN IF NOT EXISTS palabrasClave TEXT;
ALTER TABLE obras ADD COLUMN IF NOT EXISTS ubicacionEstanteria VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_obras_numero_clasificacion ON obras(numeroClasificacion);

-- Ampliación de Ingresos a Sala (Bloque 3): registro de visitas de no socios,
-- tipo de sala, hora de salida y especialidad del visitante.
-- ADD COLUMN IF NOT EXISTS / DROP NOT NULL no pierden datos existentes.
ALTER TABLE ingresos ALTER COLUMN socioId DROP NOT NULL;
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS tipoSala VARCHAR(20) NOT NULL DEFAULT 'silenciosa';
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS fechaHoraSalida TIMESTAMPTZ;
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS esSocio BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS nombreVisitante VARCHAR(150);
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS dniVisitante VARCHAR(20);
ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS especialidad VARCHAR(100);

-- ============================================================================
-- DONACIONES (Bloque 4)
-- Módulo aparte con flujo de aprobación: una donación 'pendiente' puede
-- aprobarse para incorporar sus ejemplares al catálogo (obras/tomos/ejemplares)
-- o rechazarse. Las columnas camelCase se declaran sin comillas (Postgres las
-- pliega a minúsculas); queries.js las remapea vía CAMEL_MAP.
-- Se crea también al arrancar el servidor vía server/db/migrate.js para que
-- no se pierda el volumen de Docker existente.
-- ============================================================================
CREATE TABLE IF NOT EXISTS donaciones (
    id                  SERIAL PRIMARY KEY,
    titulo              VARCHAR(255) NOT NULL,
    autores             TEXT NOT NULL, -- uno o varios autores separados por coma o punto y coma
    editorial           VARCHAR(150),
    tomo                VARCHAR(50) DEFAULT 'Único',
    valorLibro          NUMERIC(12, 2), -- valor estimado/declarado del libro
    cantidad            INTEGER NOT NULL DEFAULT 1 CHECK (cantidad >= 1),
    donanteNombre       VARCHAR(150) NOT NULL,
    donanteDni          VARCHAR(20),
    donanteContacto     VARCHAR(150),
    fechaDonacion       TIMESTAMPTZ NOT NULL DEFAULT now(),
    estado              VARCHAR(20) NOT NULL DEFAULT 'pendiente'
                            CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
    obraIdCreada        INTEGER REFERENCES obras(id) ON DELETE SET NULL,
    observaciones       TEXT,
    usuarioId           INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
    fechaAprobacion     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_donaciones_estado ON donaciones(estado);
CREATE INDEX IF NOT EXISTS idx_donaciones_fechadonacion ON donaciones(fechadonacion);
