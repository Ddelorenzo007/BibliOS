// ============================================================================
// Migraciones idempotentes de esquema (PostgreSQL).
// Se ejecutan al arrancar el servidor (server/index.js). Usan
// IF NOT EXISTS / DROP NOT NULL para no perder datos existentes ni fallar
// en bases que ya fueron actualizadas antes.
// ============================================================================
const pool = require('./pool');

const MIGRACIONES = [
    // Obras: el ISBN pasa a ser opcional (NULL permitido; la restricción
    // UNIQUE de Postgres sigue permitiendo múltiples filas con NULL).
    `ALTER TABLE obras ALTER COLUMN isbn DROP NOT NULL`,
    // Obras: motivo obligatorio al dar de baja.
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS motivoBaja TEXT`,
    // Reservas: límite de retiro (5 días) cuando el ejemplar ya está
    // apartado. NULL = reserva en espera, que no vence.
    `ALTER TABLE reservas ADD COLUMN IF NOT EXISTS fechaLimiteRetiro TIMESTAMPTZ`,
    // Ejemplares: motivo obligatorio al pasar el ejemplar a estado 'baja'.
    `ALTER TABLE ejemplares ADD COLUMN IF NOT EXISTS motivoBaja TEXT`,
    // Obras (Bloque 2): ampliación catalográfica para las fichas
    // bibliotecarias UTN-FRLP. ADD COLUMN IF NOT EXISTS no pierde datos.
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS numeroClasificacion VARCHAR(100)`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS anchoCm VARCHAR(50)`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS paginacion VARCHAR(100)`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS serie VARCHAR(255)`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS temaPrincipal VARCHAR(150)`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS palabrasClave TEXT`,
    `ALTER TABLE obras ADD COLUMN IF NOT EXISTS ubicacionEstanteria VARCHAR(100)`,
    `CREATE INDEX IF NOT EXISTS idx_obras_numero_clasificacion ON obras(numeroClasificacion)`,
    // Ingresos a Sala (Bloque 3): visitas de no socios (socioId pasa a ser
    // nullable), tipo de sala, hora de salida, condición y especialidad del
    // visitante. ADD COLUMN IF NOT EXISTS / DROP NOT NULL no pierden datos.
    `ALTER TABLE ingresos ALTER COLUMN socioId DROP NOT NULL`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS tipoSala VARCHAR(20) NOT NULL DEFAULT 'silenciosa'`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS fechaHoraSalida TIMESTAMPTZ`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS esSocio BOOLEAN NOT NULL DEFAULT TRUE`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS nombreVisitante VARCHAR(150)`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS dniVisitante VARCHAR(20)`,
    `ALTER TABLE ingresos ADD COLUMN IF NOT EXISTS especialidad VARCHAR(100)`,
    // Donaciones (Bloque 4): módulo aparte con flujo de aprobación hacia el
    // catálogo. CREATE TABLE IF NOT EXISTS no toca una tabla ya existente.
    `CREATE TABLE IF NOT EXISTS donaciones (
        id                  SERIAL PRIMARY KEY,
        titulo              VARCHAR(255) NOT NULL,
        autores             TEXT NOT NULL,
        editorial           VARCHAR(150),
        tomo                VARCHAR(50) DEFAULT 'Único',
        valorLibro          NUMERIC(12, 2),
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
    )`,
    `CREATE INDEX IF NOT EXISTS idx_donaciones_estado ON donaciones(estado)`,
    `CREATE INDEX IF NOT EXISTS idx_donaciones_fechadonacion ON donaciones(fechadonacion)`,
];

async function ejecutarMigraciones() {
    for (const sql of MIGRACIONES) {
        try {
            await pool.query(sql);
        } catch (error) {
            // No bloqueante: si la tabla aún no existe (base recién creada),
            // init.sql ya dejó el esquema al día.
            console.error('Error aplicando migración (no bloqueante):', sql, '|', error.message);
        }
    }
}

module.exports = { ejecutarMigraciones };