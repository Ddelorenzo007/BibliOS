const crypto = require('crypto');
const pool = require('./pool');

// ============================================================================
// Traducción de la lógica de negocio de src/main/database/database.js
// (SQLite/better-sqlite3, síncrono) a PostgreSQL (pg, asíncrono).
// Los nombres de método y el comportamiento se mantienen 1:1 respecto de
// la versión SQLite, ya validada con tests. Cambia la capa de acceso a
// datos (placeholders $1/$2, async/await, transacciones explícitas), no
// las reglas de negocio.
// ============================================================================

class Validators {
    static validateEmail(email) {
        if (!email) return true;
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }
    static validatePhone(phone) {
        if (!phone) return true;
        return phone.replace(/\D/g, '').length >= 10;
    }
    static validateDNI(dni) {
        if (!dni) return false;
        const cleaned = String(dni).replace(/\D/g, '');
        return cleaned.length >= 7 && cleaned.length <= 9;
    }
    static validateISBN(isbn) {
        if (!isbn) return true;
        const cleanISBN = isbn.replace(/[-\s]/g, '');
        if (cleanISBN.length === 10) return /^\d{9}[\dX]$/.test(cleanISBN);
        if (cleanISBN.length === 13) return /^\d{13}$/.test(cleanISBN);
        return false;
    }
    static validateYear(year) {
        if (!year) return true;
        const currentYear = new Date().getFullYear();
        return year >= 0 && year <= currentYear + 1;
    }
    static validateRequired(value, fieldName) {
        const stringValue = String(value || '');
        if (!value || stringValue.trim() === '') {
            throw new Error(`El campo "${fieldName}" es requerido`);
        }
        return true;
    }
    static validateTipoSocio(tipo) {
        return ['alumno', 'graduado', 'docente', 'no_docente'].includes(tipo);
    }
}

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString('hex');
}
function generateSalt() {
    return crypto.randomBytes(16).toString('hex');
}

// ============================================================================
// Postgres pliega a minúsculas cualquier identificador sin comillas (una
// columna creada como "fechaCreacion" queda literalmente guardada como
// "fechacreacion"). Para no depender de acordarse de aliasear a mano CADA
// columna camelCase en CADA query (ya me olvidé dos veces escribiendo este
// archivo), se arma acá un diccionario único con todas las columnas
// camelCase del esquema, y una función que las remapea automáticamente en
// cualquier fila devuelta por "SELECT *". Es idempotente: si una columna
// ya viene con alias correcto de la query, no la toca.
// ============================================================================
const CAMEL_MAP = {
    passwordhash: 'passwordHash', fechacreacion: 'fechaCreacion',
    lugarpublicacion: 'lugarPublicacion', aniopublicacion: 'anioPublicacion',
    tiposocio: 'tipoSocio', fecharegistro: 'fechaRegistro',
    obraid: 'obraId', personaid: 'personaId', tomoid: 'tomoId',
    numerocontrol: 'numeroControl', numeroinventario: 'numeroInventario',
    fechaalta: 'fechaAlta', ejemplarid: 'ejemplarId', socioid: 'socioId',
    usuarioid: 'usuarioId', fechaprestamo: 'fechaPrestamo',
    fechadevolucionprevista: 'fechaDevolucionPrevista', fechadevolucionreal: 'fechaDevolucionReal',
    prestamoid: 'prestamoId', fecharenovacion: 'fechaRenovacion',
    fechadevolucionanterior: 'fechaDevolucionAnterior', nuevafechadevolucion: 'nuevaFechaDevolucion',
    ejemplarasignadoid: 'ejemplarAsignadoId', fechareserva: 'fechaReserva', fechaatencion: 'fechaAtencion',
    fechainicio: 'fechaInicio', fechafin: 'fechaFin', entidadid: 'entidadId',
    fechahora: 'fechaHora', rutaarchivo: 'rutaArchivo', fechasubida: 'fechaSubida',
    cantidadtomos: 'cantidadTomos', cantidadejemplares: 'cantidadEjemplares',
    ejemplaresdisponibles: 'ejemplaresDisponibles', autorestexto: 'autoresTexto',
    tomonumero: 'tomoNumero', obratitulo: 'obraTitulo', socionombre: 'socioNombre',
    socioapellido: 'socioApellido', sociodni: 'socioDni', usuarionombre: 'usuarioNombre',
    tipoUbicacion: 'tipoUbicacion',
    tipoubicacion: 'tipoUbicacion',
    fechalimiteretiro: 'fechaLimiteRetiro',
    motivobaja: 'motivoBaja',
    // Ampliación catalográfica (Bloque 2): columnas camelCase de obras
    numeroclasificacion: 'numeroClasificacion',
    anchocm: 'anchoCm',
    paginacion: 'paginacion',
    serie: 'serie',
    temasprincipal: 'temaPrincipal',
    palabrasclave: 'palabrasClave',
    ubicacionestanteria: 'ubicacionEstanteria',
    // Ampliación de Ingresos a Sala (Bloque 3): columnas camelCase de ingresos
    tiposala: 'tipoSala',
    fechahorasalida: 'fechaHoraSalida',
    essocio: 'esSocio',
    nombrevisitante: 'nombreVisitante',
    dnivisitante: 'dniVisitante',
    especialidad: 'especialidad',
    // Donaciones (Bloque 4): columnas camelCase de donaciones
    valorlibro: 'valorLibro',
    donantenombre: 'donanteNombre',
    donantedni: 'donanteDni',
    donantecontacto: 'donanteContacto',
    fechadonacion: 'fechaDonacion',
    obraidcreada: 'obraIdCreada',
    fechaaprobacion: 'fechaAprobacion',
};

function camelizeRow(row) {
    if (!row) return row;
    const out = {};
    for (const key of Object.keys(row)) {
        out[CAMEL_MAP[key] || key] = row[key];
    }
    return out;
}
function camelizeRows(rows) {
    return rows.map(camelizeRow);
}

// Ejecuta `fn(client)` dentro de una transacción real (BEGIN/COMMIT/ROLLBACK).
// Equivalente asíncrono de this.db.transaction() de better-sqlite3.
async function withTransaction(fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

// registrarAuditoria no usa transacción propia: si el llamador ya está
// dentro de una (le pasamos el `client`), se inserta con esa conexión;
// si no, usa el pool directo. Un fallo acá nunca debe frenar la operación
// principal, solo se loguea.
async function registrarAuditoria(executor, usuarioId, accion, modulo, entidadId = null, detalle = null, resultado = 'exito') {
    try {
        await executor.query(
            `INSERT INTO auditoria (usuarioId, accion, modulo, entidadId, detalle, resultado)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [usuarioId || null, accion, modulo, entidadId, detalle, resultado]
        );
    } catch (error) {
        console.error('Error al registrar auditoría (no bloqueante):', error);
    }
}

function parseDateFilterBound(value, endOfDay = false) {
    if (!value) return null;
    const str = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const d = new Date(`${str}T${endOfDay ? '23:59:59.999' : '00:00:00'}`);
        return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

async function getAuditoria(filters = {}) {
    let query = `
        SELECT a.*, u.usuario as "usuarioNombre"
        FROM auditoria a
        LEFT JOIN usuarios u ON a.usuarioId = u.id
        WHERE 1=1
    `;
    const params = [];
    if (filters.modulo) { params.push(filters.modulo); query += ` AND a.modulo = $${params.length}`; }
    if (filters.usuarioId) { params.push(filters.usuarioId); query += ` AND a.usuarioId = $${params.length}`; }
    const fechaDesde = parseDateFilterBound(filters.fechaDesde, false);
    const fechaHasta = parseDateFilterBound(filters.fechaHasta, true);
    if (fechaDesde) { params.push(fechaDesde); query += ` AND a.fecha >= $${params.length}`; }
    if (fechaHasta) { params.push(fechaHasta); query += ` AND a.fecha <= $${params.length}`; }
    query += ' ORDER BY a.fecha DESC, a.id DESC';
    if (filters.limit) { params.push(filters.limit); query += ` LIMIT $${params.length}`; }
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

// ===== USUARIOS / AUTENTICACIÓN =====

async function seedDefaultUsuario() {
    try {
        const { rows } = await pool.query('SELECT COUNT(*) as count FROM usuarios');
        if (parseInt(rows[0].count) === 0) {
            await createUsuarioSync(pool, { usuario: 'admin', password: 'biblios2026', nombre: 'Administrador BibliOS (ficticio)', rol: 'administrador' });
            console.log('Usuario ficticio creado -> usuario: "admin" / contraseña: "biblios2026"');
        }
    } catch (error) {
        console.error('Error al crear usuario ficticio por defecto:', error);
    }
}

async function createUsuarioSync(executor, usuarioData) {
    Validators.validateRequired(usuarioData.usuario, 'usuario');
    Validators.validateRequired(usuarioData.password, 'password');
    if (usuarioData.rol && !['administrador', 'bibliotecario'].includes(usuarioData.rol)) {
        throw new Error('El rol debe ser "administrador" o "bibliotecario"');
    }
    const existente = await executor.query('SELECT id FROM usuarios WHERE usuario = $1', [usuarioData.usuario]);
    if (existente.rows.length > 0) throw new Error(`Ya existe un usuario con el nombre "${usuarioData.usuario}".`);
    const salt = generateSalt();
    const passwordHash = hashPassword(usuarioData.password, salt);
    const { rows } = await executor.query(
        `INSERT INTO usuarios (usuario, passwordHash, salt, nombre, rol) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [usuarioData.usuario, passwordHash, salt, usuarioData.nombre || null, usuarioData.rol || 'bibliotecario']
    );
    return getUsuarioById(rows[0].id);
}

async function createUsuario(usuarioData) {
    try {
        const nuevo = await createUsuarioSync(pool, usuarioData);
        await registrarAuditoria(pool, usuarioData.usuarioCreadorId, 'crear', 'usuarios', nuevo.id, `Usuario "${nuevo.usuario}" creado con rol ${nuevo.rol}`);
        return nuevo;
    } catch (error) {
        await registrarAuditoria(pool, usuarioData.usuarioCreadorId, 'crear', 'usuarios', null, error.message, 'fallo');
        console.error('Error al crear usuario:', error);
        throw error;
    }
}

async function getUsuarioById(id) {
    const { rows } = await pool.query(
        `SELECT id, usuario, nombre, rol, estado, fechaCreacion AS "fechaCreacion" FROM usuarios WHERE id = $1`,
        [id]
    );
    return rows[0] || null;
}

async function login(usuario, password) {
    Validators.validateRequired(usuario, 'usuario');
    Validators.validateRequired(password, 'password');
    const { rows } = await pool.query('SELECT * FROM usuarios WHERE usuario = $1', [usuario]);
    const row = rows[0];
    if (!row) return { success: false, message: 'Usuario o contraseña incorrectos' };
    const hashedInput = hashPassword(password, row.salt);
    if (hashedInput !== row.passwordhash) return { success: false, message: 'Usuario o contraseña incorrectos' };
    if (row.estado !== 'activo') return { success: false, message: 'Este usuario está inactivo. Contactá al administrador del sistema.' };
    return { success: true, usuario: { id: row.id, usuario: row.usuario, nombre: row.nombre, rol: row.rol } };
}

async function getUsuarios(filters = {}) {
    let query = `SELECT id, usuario, nombre, rol, estado, fechaCreacion AS "fechaCreacion" FROM usuarios WHERE 1=1`;
    const params = [];
    if (filters.rol) { params.push(filters.rol); query += ` AND rol = $${params.length}`; }
    if (filters.estado) { params.push(filters.estado); query += ` AND estado = $${params.length}`; }
    query += ' ORDER BY usuario ASC';
    const { rows } = await pool.query(query, params);
    return rows;
}

async function toggleEstadoUsuario(id, nuevoEstado, usuarioQueLoHace) {
    const parsedId = Number(id);
    try {
        if (!Number.isInteger(parsedId) || parsedId <= 0) throw new Error('ID de usuario inválido');
        if (!['activo', 'inactivo'].includes(nuevoEstado)) throw new Error('Estado inválido');
        const { rows } = await pool.query('SELECT * FROM usuarios WHERE id = $1', [parsedId]);
        const usuario = rows[0];
        if (!usuario) throw new Error('Usuario no encontrado');

        if (parsedId === Number(usuarioQueLoHace) && nuevoEstado === 'inactivo') {
            throw new Error('No podés desactivar tu propia cuenta mientras estás logueado con ella');
        }
        if (usuario.rol === 'administrador' && nuevoEstado === 'inactivo') {
            const otros = await pool.query(
                "SELECT COUNT(*) as count FROM usuarios WHERE rol = 'administrador' AND estado = 'activo' AND id != $1",
                [parsedId]
            );
            if (parseInt(otros.rows[0].count) === 0) {
                throw new Error('No se puede desactivar: es el único administrador activo del sistema');
            }
        }
        await pool.query('UPDATE usuarios SET estado = $1 WHERE id = $2', [nuevoEstado, parsedId]);
        await registrarAuditoria(pool, usuarioQueLoHace, nuevoEstado === 'activo' ? 'activar' : 'desactivar', 'usuarios', parsedId, `Usuario "${usuario.usuario}" -> ${nuevoEstado}`);
        return true;
    } catch (error) {
        await registrarAuditoria(pool, usuarioQueLoHace, 'cambiar_estado', 'usuarios', Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null, error.message, 'fallo');
        console.error('Error al cambiar estado de usuario:', error);
        throw error;
    }
}

// ===== PERSONAS (autores / responsables) =====

async function getPersonas(filters = {}) {
    let query = 'SELECT * FROM personas WHERE 1=1';
    const params = [];
    if (filters.search) {
        params.push(`%${filters.search}%`, `%${filters.search}%`);
        query += ` AND (nombre ILIKE $${params.length - 1} OR apellido ILIKE $${params.length})`;
    }
    query += ' ORDER BY apellido ASC, nombre ASC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

// ===== OBRAS =====

async function createObra(obraData) {
    return withTransaction(async (client) => {
        Validators.validateRequired(obraData.titulo, 'titulo');
        // El ISBN es opcional: si viene vacío o null se guarda como NULL
        // (sin validar formato ni duplicados). Si se ingresa, se valida igual.
        const isbn = String(obraData.isbn || '').trim() || null;
        if (isbn !== null) {
            if (!Validators.validateISBN(isbn)) {
                throw new Error('El ISBN proporcionado no es válido (debe ser ISBN-10 o ISBN-13)');
            }
            const isbnDuplicado = await client.query('SELECT id FROM obras WHERE isbn = $1', [isbn]);
            if (isbnDuplicado.rows.length > 0) throw new Error(`Ya existe una obra registrada con el ISBN "${isbn}".`);
        }
        if (obraData.anioPublicacion && !Validators.validateYear(obraData.anioPublicacion)) {
            throw new Error('El año de publicación no es válido');
        }

        const result = await client.query(
            `INSERT INTO obras (isbn, titulo, subtitulo, categoria, editorial, lugarPublicacion, anioPublicacion, edicion, idioma, descripcion, cabecera,
                                numeroClasificacion, anchoCm, paginacion, serie, temaPrincipal, palabrasClave, ubicacionEstanteria)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
            [
                isbn, obraData.titulo, obraData.subtitulo || null, obraData.categoria || null, obraData.editorial || null,
                obraData.lugarPublicacion || null, obraData.anioPublicacion || null, obraData.edicion || null,
                obraData.idioma || null, obraData.descripcion || null, obraData.cabecera || null,
                obraData.numeroClasificacion || null, obraData.anchoCm || null, obraData.paginacion || null,
                obraData.serie || null, obraData.temaPrincipal || null, obraData.palabrasClave || null,
                obraData.ubicacionEstanteria || null
            ]
        );
        const obraId = result.rows[0].id;

        const personas = obraData.personas || [];
        for (let idx = 0; idx < personas.length; idx++) {
            const p = personas[idx];
            let personaId = p.personaId;
            if (!personaId) {
                Validators.validateRequired(p.nombre, 'nombre de la persona responsable');
                const existente = await client.query(
                    `SELECT id FROM personas WHERE nombre = $1 AND COALESCE(apellido,'') = COALESCE($2,'')`,
                    [p.nombre, p.apellido || null]
                );
                if (existente.rows.length > 0) {
                    personaId = existente.rows[0].id;
                } else {
                    const nuevaPersona = await client.query(
                        'INSERT INTO personas (nombre, apellido) VALUES ($1, $2) RETURNING id',
                        [p.nombre, p.apellido || null]
                    );
                    personaId = nuevaPersona.rows[0].id;
                }
            }
            await client.query(
                'INSERT INTO obra_personas (obraId, personaId, rol, orden) VALUES ($1, $2, $3, $4)',
                [obraId, personaId, p.rol || 'autor', idx + 1]
            );
        }

        const tomo = obraData.tomo || {};
        await client.query(
            `INSERT INTO tomos (obraId, numero, paginas, anioPublicacion, descripcion) VALUES ($1, $2, $3, $4, $5)`,
            [obraId, tomo.numero || 'Único', tomo.paginas || null, tomo.anioPublicacion || obraData.anioPublicacion || null, tomo.descripcion || null]
        );

        return obraId;
    }).then(async (obraId) => {
        await registrarAuditoria(pool, obraData.usuarioId, 'crear', 'obras', obraId, `Obra creada: ${obraData.titulo}`);
        return getObraById(obraId);
    }).catch(async (error) => {
        await registrarAuditoria(pool, obraData.usuarioId, 'crear', 'obras', null, error.message, 'fallo');
        console.error('Error al crear obra:', error);
        throw error;
    });
}

async function getObras(filters = {}) {
    let query = `
        SELECT o.*,
               (SELECT COUNT(*) FROM tomos t WHERE t.obraId = o.id) as "cantidadTomos",
               (SELECT COUNT(*) FROM ejemplares e JOIN tomos t2 ON e.tomoId = t2.id WHERE t2.obraId = o.id) as "cantidadEjemplares",
               (SELECT COUNT(*) FROM ejemplares e JOIN tomos t3 ON e.tomoId = t3.id WHERE t3.obraId = o.id AND e.estado = 'disponible') as "ejemplaresDisponibles",
               (SELECT string_agg(TRIM(p.nombre || ' ' || COALESCE(p.apellido, '')), ', ')
                  FROM obra_personas op JOIN personas p ON op.personaId = p.id
                  WHERE op.obraId = o.id) as "autoresTexto"
        FROM obras o
        WHERE 1=1
    `;
    const params = [];
    if (filters.search) {
        params.push(`%${filters.search}%`);
        const i = params.length;
        query += ` AND (
            o.titulo ILIKE $${i} OR o.subtitulo ILIKE $${i} OR o.isbn ILIKE $${i} OR
            o.numeroClasificacion ILIKE $${i} OR o.temaPrincipal ILIKE $${i} OR o.palabrasClave ILIKE $${i} OR
            o.id IN (
                SELECT op.obraId FROM obra_personas op JOIN personas p ON op.personaId = p.id
                WHERE p.nombre ILIKE $${i} OR p.apellido ILIKE $${i}
            )
        )`;
    }
    if (filters.isbn) { params.push(filters.isbn); query += ` AND o.isbn = $${params.length}`; }
    if (filters.categoria) { params.push(filters.categoria); query += ` AND o.categoria = $${params.length}`; }
    // Filtro específico por número de clasificación (búsqueda parcial,
    // insensible a mayúsculas: ej. "621.317" encuentra "621.317-111").
    if (filters.numeroClasificacion) {
        params.push(`%${filters.numeroClasificacion}%`);
        query += ` AND o.numeroClasificacion ILIKE $${params.length}`;
    }
    if (filters.estado) { params.push(filters.estado); query += ` AND o.estado = $${params.length}`; }
    else { query += " AND o.estado != 'inactivo'"; }
    query += ' ORDER BY o.titulo ASC';
    if (filters.limit) { params.push(filters.limit); query += ` LIMIT $${params.length}`; }
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

async function getObraById(id) {
    // Columnas explícitas: garantiza que la ampliación catalográfica (Bloque 2)
    // se devuelva completa para armar las fichas de impresión.
    const { rows } = await pool.query(`
        SELECT o.id, o.isbn, o.titulo, o.subtitulo, o.categoria, o.editorial,
               o.lugarPublicacion, o.anioPublicacion, o.edicion, o.idioma,
               o.descripcion, o.cabecera, o.estado, o.motivoBaja, o.fechaCreacion,
               o.numeroClasificacion, o.anchoCm, o.paginacion, o.serie,
               o.temaPrincipal, o.palabrasClave, o.ubicacionEstanteria
        FROM obras o WHERE o.id = $1
    `, [id]);
    const obra = camelizeRow(rows[0]);
    if (!obra) return null;

    // Personas responsables (autores, compiladores, etc.) en orden de mención.
    const personasRes = await pool.query(`
        SELECT p.id, p.nombre, p.apellido, op.rol, op.orden
        FROM obra_personas op JOIN personas p ON op.personaId = p.id
        WHERE op.obraId = $1 ORDER BY op.orden ASC
    `, [id]);
    obra.personas = personasRes.rows;

    // Tomos con sus ejemplares (incluye numeroInventario, tipoUbicacion y ubicacion
    // físicos, necesarios para la línea de inventario de las fichas).
    const tomosRes = await pool.query('SELECT * FROM tomos WHERE obraId = $1 ORDER BY numero ASC', [id]);
    obra.tomos = camelizeRows(tomosRes.rows);
    for (const tomo of obra.tomos) {
        const ejemplaresRes = await pool.query(`
            SELECT e.id, e.tomoId, e.numeroControl, e.numeroInventario, e.ubicacion,
                   e.tipoUbicacion, e.estado, e.motivoBaja, e.fechaAlta
            FROM ejemplares e WHERE e.tomoId = $1 ORDER BY e.numeroInventario ASC
        `, [tomo.id]);
        tomo.ejemplares = camelizeRows(ejemplaresRes.rows);
    }

    return obra;
}

async function updateObra(id, updates) {
    try {
        if (updates.titulo !== undefined) {
            Validators.validateRequired(updates.titulo, 'titulo');
        }
        const normalizedUpdates = { ...updates };
        if (normalizedUpdates.isbn !== undefined) {
            // El ISBN es opcional: vacío/null se guarda como NULL; si viene
            // con valor se valida el formato y que no pertenezca a otra obra.
            const isbnStr = String(normalizedUpdates.isbn || '').trim();
            normalizedUpdates.isbn = isbnStr === '' ? null : isbnStr;
            if (normalizedUpdates.isbn !== null) {
                if (!Validators.validateISBN(normalizedUpdates.isbn)) {
                    throw new Error('El ISBN proporcionado no es válido (debe ser ISBN-10 o ISBN-13)');
                }
                const isbnDuplicado = await pool.query('SELECT id FROM obras WHERE isbn = $1 AND id != $2', [normalizedUpdates.isbn, id]);
                if (isbnDuplicado.rows.length > 0) throw new Error(`Ya existe una obra registrada con el ISBN "${normalizedUpdates.isbn}".`);
            }
        }
        if (normalizedUpdates.anioPublicacion === '') {
            normalizedUpdates.anioPublicacion = null;
        }
        if (normalizedUpdates.anioPublicacion !== undefined && normalizedUpdates.anioPublicacion !== null) {
            if (!Validators.validateYear(normalizedUpdates.anioPublicacion)) {
                throw new Error('El año de publicación no es válido');
            }
        }

        const camposDirectos = ['isbn', 'titulo', 'subtitulo', 'categoria', 'editorial', 'lugarPublicacion', 'anioPublicacion', 'edicion', 'idioma', 'descripcion', 'cabecera',
            // Ampliación catalográfica (Bloque 2)
            'numeroClasificacion', 'anchoCm', 'paginacion', 'serie', 'temaPrincipal', 'palabrasClave', 'ubicacionEstanteria'];
        const fields = [];
        const values = [];
        camposDirectos.forEach(key => {
            if (normalizedUpdates[key] !== undefined) {
                values.push(normalizedUpdates[key]);
                fields.push(`${key} = $${values.length}`);
            }
        });

        await withTransaction(async (client) => {
            if (fields.length > 0) {
                const params = [...values, id];
                await client.query(`UPDATE obras SET ${fields.join(', ')} WHERE id = $${params.length}`, params);
            }

            if (normalizedUpdates.personas) {
                await client.query('DELETE FROM obra_personas WHERE obraId = $1', [id]);
                for (let idx = 0; idx < normalizedUpdates.personas.length; idx++) {
                    const p = normalizedUpdates.personas[idx];
                    let personaId = p.personaId;
                    if (!personaId) {
                        Validators.validateRequired(p.nombre, 'nombre de la persona responsable');
                        const existente = await client.query(
                            `SELECT id FROM personas WHERE nombre = $1 AND COALESCE(apellido,'') = COALESCE($2,'')`,
                            [p.nombre, p.apellido || null]
                        );
                        if (existente.rows.length > 0) {
                            personaId = existente.rows[0].id;
                        } else {
                            const nueva = await client.query('INSERT INTO personas (nombre, apellido) VALUES ($1, $2) RETURNING id', [p.nombre, p.apellido || null]);
                            personaId = nueva.rows[0].id;
                        }
                    }
                    await client.query('INSERT INTO obra_personas (obraId, personaId, rol, orden) VALUES ($1, $2, $3, $4)', [id, personaId, p.rol || 'autor', idx + 1]);
                }
            }
        });

        await registrarAuditoria(pool, updates.usuarioId, 'modificar', 'obras', id, 'Obra modificada');
        return true;
    } catch (error) {
        await registrarAuditoria(pool, updates.usuarioId, 'modificar', 'obras', id, error.message, 'fallo');
        console.error('Error al actualizar obra:', error);
        throw error;
    }
}

async function darDeBajaObra(id, usuarioId, motivoBaja) {
    try {
        // El motivo de baja es obligatorio
        const motivo = String(motivoBaja || '').trim();
        if (!motivo) {
            throw new Error('Debe indicar el motivo de la baja de la obra');
        }
        const ok = await withTransaction(async (client) => {
            const prestamosActivos = await client.query(`
                SELECT COUNT(*) as count FROM prestamos p
                JOIN ejemplares e ON p.ejemplarId = e.id
                JOIN tomos t ON e.tomoId = t.id
                WHERE t.obraId = $1 AND p.estado = 'activo'
            `, [id]);
            if (parseInt(prestamosActivos.rows[0].count) > 0) {
                throw new Error(`No se puede dar de baja la obra: tiene ${prestamosActivos.rows[0].count} préstamo(s) activo(s).`);
            }
            const ejemplaresEnUso = await client.query(`
                SELECT COUNT(*) as count FROM ejemplares e
                JOIN tomos t ON e.tomoId = t.id
                WHERE t.obraId = $1 AND e.estado IN ('prestado', 'reservado')
            `, [id]);
            if (parseInt(ejemplaresEnUso.rows[0].count) > 0) {
                throw new Error(`No se puede dar de baja la obra: tiene ${ejemplaresEnUso.rows[0].count} ejemplar(es) prestado(s) o reservado(s).`);
            }
            const reservasPendientes = await client.query(
                `SELECT COUNT(*) as count FROM reservas WHERE obraId = $1 AND estado = 'pendiente'`, [id]
            );
            if (parseInt(reservasPendientes.rows[0].count) > 0) {
                throw new Error(`No se puede dar de baja la obra: tiene ${reservasPendientes.rows[0].count} reserva(s) pendiente(s).`);
            }
            const result = await client.query(`UPDATE obras SET estado = 'inactivo', motivoBaja = $2 WHERE id = $1`, [id, motivo]);
            if (result.rowCount > 0) {
                await client.query(`
                    UPDATE ejemplares SET estado = 'baja'
                    WHERE tomoId IN (SELECT id FROM tomos WHERE obraId = $1)
                      AND estado = 'disponible'
                `, [id]);
            }
            return result.rowCount > 0;
        });
        await registrarAuditoria(pool, usuarioId, 'baja', 'obras', id, `Obra dada de baja. Motivo: ${motivo}`);
        return ok;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'baja', 'obras', id, error.message, 'fallo');
        console.error('Error al dar de baja obra:', error);
        throw error;
    }
}

// ===== TOMOS =====

async function createTomo(tomoData) {
    try {
        Validators.validateRequired(tomoData.obraId, 'obraId');
        const { rows } = await pool.query(
            `INSERT INTO tomos (obraId, numero, paginas, anioPublicacion, descripcion) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [tomoData.obraId, tomoData.numero || 'Único', tomoData.paginas || null, tomoData.anioPublicacion || null, tomoData.descripcion || null]
        );
        return camelizeRow(rows[0]);
    } catch (error) {
        console.error('Error al crear tomo:', error);
        throw error;
    }
}

async function getTomosByObra(obraId) {
    const { rows } = await pool.query('SELECT * FROM tomos WHERE obraId = $1 ORDER BY numero ASC', [obraId]);
    return camelizeRows(rows);
}

// ===== EJEMPLARES =====

async function createEjemplar(ejemplarData) {
    try {
        console.log("Datos recibidos para CREAR ejemplar:", ejemplarData); // <-- AGREGA ESTO
        const id = await withTransaction(async (client) => {
            Validators.validateRequired(ejemplarData.tomoId, 'tomoId');
            Validators.validateRequired(ejemplarData.numeroInventario, 'numeroInventario');
            
            // Aceptamos cualquier variante que envíe el frontend
            const tipoUbicacion = ejemplarData.tipoUbicacion || ejemplarData.tipo_ubicacion || ejemplarData.tipoUbicacion || 'deposito';
            console.log("Tipo de ubicación detectado para inserción:", tipoUbicacion); // <-- Y ESTO
            if (!['deposito', 'sala'].includes(tipoUbicacion)) {
                throw new Error('El tipo de ubicación debe ser "deposito" o "sala"');
            }

            const tomo = await client.query('SELECT * FROM tomos WHERE id = $1', [ejemplarData.tomoId]);
            if (tomo.rows.length === 0) throw new Error('El tomo especificado no existe');

            const duplicado = await client.query('SELECT id FROM ejemplares WHERE numeroInventario = $1', [ejemplarData.numeroInventario]);
            if (duplicado.rows.length > 0) throw new Error(`El número de inventario manual "${ejemplarData.numeroInventario}" ya existe.`);

            const result = await client.query(
                `INSERT INTO ejemplares (tomoId, numeroControl, numeroInventario, ubicacion, estado, tipoUbicacion)
                 VALUES ($1, 'TEMP', $2, $3, $4, $5) RETURNING id`,
                [ejemplarData.tomoId, ejemplarData.numeroInventario, ejemplarData.ubicacion || null, ejemplarData.estado || 'disponible', tipoUbicacion]
            );
            const nuevoId = result.rows[0].id;
            const numeroControl = `C-${String(nuevoId).padStart(6, '0')}`;
            await client.query('UPDATE ejemplares SET numeroControl = $1 WHERE id = $2', [numeroControl, nuevoId]);
            return nuevoId;
        });

        await registrarAuditoria(pool, ejemplarData.usuarioId, 'crear', 'ejemplares', id, `Ejemplar creado (inventario: ${ejemplarData.numeroInventario})`);
        return getEjemplarById(id);
    } catch (error) {
        console.error('Error al crear ejemplar:', error);
        throw error;
    }
}

async function getEjemplares(filters = {}) {
    let query = `
        SELECT ej.*, ej.tipoUbicacion AS "tipoUbicacion", t.numero as "tomoNumero", o.isbn, o.id as "obraId", o.titulo as "obraTitulo",
               (SELECT string_agg(TRIM(p.nombre || ' ' || COALESCE(p.apellido, '')), ', ')
                FROM obra_personas op JOIN personas p ON op.personaId = p.id
                WHERE op.obraId = o.id) as "autoresTexto"
        FROM ejemplares ej
        JOIN tomos t ON ej.tomoId = t.id
        JOIN obras o ON t.obraId = o.id
        WHERE 1=1
    `;
    const params = [];
    if (filters.tomoId) { params.push(filters.tomoId); query += ` AND ej.tomoId = $${params.length}`; }
    if (filters.obraId) { params.push(filters.obraId); query += ` AND o.id = $${params.length}`; }
    if (filters.estado) { params.push(filters.estado); query += ` AND ej.estado = $${params.length}`; }
    if (filters.search) {
        params.push(`%${filters.search}%`);
        const i = params.length;
        query += ` AND (
            ej.numeroInventario ILIKE $${i} OR ej.numeroControl ILIKE $${i} OR o.titulo ILIKE $${i} OR
            o.id IN (
                SELECT op.obraId FROM obra_personas op JOIN personas p ON op.personaId = p.id
                WHERE p.nombre ILIKE $${i} OR p.apellido ILIKE $${i}
            )
        )`;
    }
    query += ' ORDER BY o.titulo ASC, t.numero ASC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}


async function getEjemplarById(id) {
    const { rows } = await pool.query(`
        SELECT ej.*, ej.tipoUbicacion AS "tipoUbicacion", ej.tipoUbicacion AS "tipoUbicacion", t.numero as "tomoNumero", o.isbn, o.id as "obraId", o.titulo as "obraTitulo"
        FROM ejemplares ej
        JOIN tomos t ON ej.tomoId = t.id
        JOIN obras o ON t.obraId = o.id
        WHERE ej.id = $1
    `, [id]);
    return camelizeRow(rows[0]) || null;
}

async function updateEjemplar(id, updates) {
    try {
        const fields = [];
        const values = [];

        if (updates.ubicacion !== undefined) {
            values.push(updates.ubicacion);
            fields.push(`ubicacion = $${values.length}`);
        }

        if (updates.estado !== undefined) {
            values.push(updates.estado);
            fields.push(`estado = $${values.length}`);

            if (updates.estado === 'baja') {
                // El motivo de baja del ejemplar es obligatorio
                const motivo = String(updates.motivoBaja || '').trim();
                if (!motivo) {
                    throw new Error('Debe indicar el motivo de la baja del ejemplar');
                }
                values.push(motivo);
                fields.push(`motivoBaja = $${values.length}`);
            } else {
                // Al volver a otro estado se limpia el motivo de baja anterior
                values.push(null);
                fields.push(`motivoBaja = $${values.length}`);
            }
        } else if (updates.motivoBaja !== undefined) {
            // Motivo aislado (sin cambio de estado): se normaliza a NULL si vacío
            values.push(String(updates.motivoBaja || '').trim() || null);
            fields.push(`motivoBaja = $${values.length}`);
        }

        // Capturamos cualquier variante enviada al actualizar
        const tipoUb = updates.tipoUbicacion !== undefined ? updates.tipoUbicacion : (updates.tipo_ubicacion !== undefined ? updates.tipo_ubicacion : updates.tipoUbicacion);
        
        if (tipoUb !== undefined) {
            if (!['deposito', 'sala'].includes(tipoUb)) {
                throw new Error('El tipo de ubicación debe ser "deposito" o "sala"');
            }
            values.push(tipoUb);
            fields.push(`tipoUbicacion = $${values.length}`);
        }

        if (fields.length === 0) return false;

        values.push(id);
        const queryText = `UPDATE ejemplares SET ${fields.join(', ')} WHERE id = $${values.length}`;
        const result = await pool.query(queryText, values);
        
        if (updates.estado === 'baja') {
            await registrarAuditoria(pool, updates.usuarioId, 'baja', 'ejemplares', id, `Ejemplar dado de baja. Motivo: ${String(updates.motivoBaja || '').trim()}`);
        } else {
            await registrarAuditoria(pool, updates.usuarioId, 'modificar', 'ejemplares', id, `Ejemplar actualizado`);
        }
        return result.rowCount > 0;
    } catch (error) {
        console.error('Error al actualizar ejemplar:', error);
        throw error;
    }
}

// ===== SOCIOS =====

async function createSocio(socioData) {
    try {
        Validators.validateRequired(socioData.nombre, 'nombre');
        Validators.validateRequired(socioData.apellido, 'apellido');
        Validators.validateRequired(socioData.dni, 'dni');
        Validators.validateRequired(socioData.email, 'email');

        if (!Validators.validateDNI(socioData.dni)) throw new Error('El DNI proporcionado no es válido');
        if (!Validators.validateEmail(socioData.email)) throw new Error('El email proporcionado no es válido');
        if (socioData.telefono && !Validators.validatePhone(socioData.telefono)) throw new Error('El teléfono debe tener al menos 10 dígitos');
        if (!Validators.validateTipoSocio(socioData.tipoSocio)) throw new Error('El tipo de socio debe ser alumno, graduado, docente o no_docente');

        const dniDup = await pool.query('SELECT id FROM socios WHERE dni = $1', [socioData.dni]);
        if (dniDup.rows.length > 0) throw new Error(`Ya existe un socio registrado con el DNI "${socioData.dni}".`);

        const emailNorm = socioData.email.toLowerCase().trim();
        const emailDup = await pool.query('SELECT id FROM socios WHERE LOWER(TRIM(email)) = $1', [emailNorm]);
        if (emailDup.rows.length > 0) throw new Error(`Ya existe un socio con el email "${socioData.email}".`);

        if (socioData.legajo) {
            const legajoDup = await pool.query('SELECT id FROM socios WHERE legajo = $1', [socioData.legajo]);
            if (legajoDup.rows.length > 0) throw new Error(`Ya existe un socio con el legajo "${socioData.legajo}".`);
        }

        const { rows } = await pool.query(
            `INSERT INTO socios (nombre, apellido, dni, legajo, tipoSocio, email, telefono, direccion, observaciones)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
            [socioData.nombre, socioData.apellido, socioData.dni, socioData.legajo || null, socioData.tipoSocio,
             socioData.email, socioData.telefono || null, socioData.direccion || null, socioData.observaciones || null]
        );

        await registrarAuditoria(pool, socioData.usuarioId, 'crear', 'socios', rows[0].id, `Socio registrado: ${socioData.nombre} ${socioData.apellido}`);
        return getSocioById(rows[0].id);
    } catch (error) {
        console.error('Error al crear socio:', error);
        throw error;
    }
}

async function getSocios(filters = {}) {
    // cantidadSancionesPrevias: usada por el modal "Devolver y sancionar"
    // del frontend para precalcular la escala automática de sanciones.
    let query = `
        SELECT s.*,
               (SELECT COUNT(*) FROM sanciones sc WHERE sc.socioId = s.id) as "cantidadSancionesPrevias"
        FROM socios s
        WHERE 1=1
    `;
    const params = [];
    if (filters.search) {
        params.push(`%${filters.search}%`);
        const i = params.length;
        query += ` AND (nombre ILIKE $${i} OR apellido ILIKE $${i} OR dni ILIKE $${i} OR legajo ILIKE $${i} OR email ILIKE $${i})`;
    }
    if (filters.tipoSocio) { params.push(filters.tipoSocio); query += ` AND tipoSocio = $${params.length}`; }
    if (filters.estado) { params.push(filters.estado); query += ` AND estado = $${params.length}`; }
    query += ' ORDER BY apellido ASC, nombre ASC';
    if (filters.limit) { params.push(filters.limit); query += ` LIMIT $${params.length}`; }
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

async function getSocioById(id) {
    const { rows } = await pool.query(`
        SELECT s.*,
               (SELECT COUNT(*) FROM sanciones sc WHERE sc.socioId = s.id) as "cantidadSancionesPrevias"
        FROM socios s
        WHERE s.id = $1
    `, [id]);
    return camelizeRow(rows[0]) || null;
}

async function updateSocio(id, updates) {
    try {
        const normalizedUpdates = { ...updates };
        if (normalizedUpdates.legajo !== undefined) {
            const legajoStr = String(normalizedUpdates.legajo || '').trim();
            normalizedUpdates.legajo = legajoStr === '' ? null : legajoStr;
        }
        if (normalizedUpdates.telefono !== undefined) {
            const telStr = String(normalizedUpdates.telefono || '').trim();
            normalizedUpdates.telefono = telStr === '' ? null : telStr;
        }

        if (normalizedUpdates.email !== undefined) {
            if (!Validators.validateEmail(normalizedUpdates.email)) throw new Error('El email proporcionado no es válido');
            const emailNorm = normalizedUpdates.email.toLowerCase().trim();
            const existente = await pool.query('SELECT id FROM socios WHERE LOWER(TRIM(email)) = $1 AND id != $2', [emailNorm, id]);
            if (existente.rows.length > 0) throw new Error(`Ya existe un socio con el email "${normalizedUpdates.email}".`);
        }
        if (normalizedUpdates.dni !== undefined) {
            Validators.validateRequired(normalizedUpdates.dni, 'dni');
            if (!Validators.validateDNI(normalizedUpdates.dni)) throw new Error('El DNI proporcionado no es válido');
            const existente = await pool.query('SELECT id FROM socios WHERE dni = $1 AND id != $2', [normalizedUpdates.dni, id]);
            if (existente.rows.length > 0) throw new Error(`Ya existe un socio con el DNI "${normalizedUpdates.dni}".`);
        }
        if (normalizedUpdates.telefono && !Validators.validatePhone(normalizedUpdates.telefono)) {
            throw new Error('El teléfono debe tener al menos 10 dígitos');
        }
        if (normalizedUpdates.legajo) {
            const existente = await pool.query('SELECT id FROM socios WHERE legajo = $1 AND id != $2', [normalizedUpdates.legajo, id]);
            if (existente.rows.length > 0) throw new Error(`Ya existe un socio con el legajo "${normalizedUpdates.legajo}".`);
        }
        if (normalizedUpdates.tipoSocio !== undefined && !Validators.validateTipoSocio(normalizedUpdates.tipoSocio)) {
            throw new Error('El tipo de socio debe ser alumno, graduado, docente o no_docente');
        }

        const camposPermitidos = ['nombre', 'apellido', 'dni', 'legajo', 'tipoSocio', 'email', 'telefono', 'direccion', 'estado', 'observaciones'];
        const fields = [];
        const values = [];
        camposPermitidos.forEach(key => {
            if (normalizedUpdates[key] !== undefined) { values.push(normalizedUpdates[key]); fields.push(`${key} = $${values.length}`); }
        });
        if (fields.length === 0) return false;
        values.push(id);
        const result = await pool.query(`UPDATE socios SET ${fields.join(', ')} WHERE id = $${values.length}`, values);
        await registrarAuditoria(pool, updates.usuarioId, 'modificar', 'socios', id, 'Socio modificado');
        return result.rowCount > 0;
    } catch (error) {
        console.error('Error al actualizar socio:', error);
        throw error;
    }
}

async function darDeBajaSocio(id, usuarioId) {
    try {
        const ok = await withTransaction(async (client) => {
            const prestamosActivos = await client.query(`SELECT COUNT(*) as count FROM prestamos WHERE socioId = $1 AND estado = 'activo'`, [id]);
            if (parseInt(prestamosActivos.rows[0].count) > 0) throw new Error(`No se puede dar de baja: el socio tiene ${prestamosActivos.rows[0].count} préstamo(s) activo(s).`);

            const sancionesVigentes = await client.query(`SELECT COUNT(*) as count FROM sanciones WHERE socioId = $1 AND estado = 'vigente'`, [id]);
            if (parseInt(sancionesVigentes.rows[0].count) > 0) throw new Error('No se puede dar de baja: el socio tiene sanciones vigentes.');

            const result = await client.query(`UPDATE socios SET estado = 'inactivo' WHERE id = $1`, [id]);
            return result.rowCount > 0;
        });
        await registrarAuditoria(pool, usuarioId, 'baja', 'socios', id, 'Socio dado de baja');
        return ok;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'baja', 'socios', id, error.message, 'fallo');
        console.error('Error al dar de baja socio:', error);
        throw error;
    }
}

// ===== SANCIONES =====

const SANCION_PERMANENTE_FIN = '2099-12-31T23:59:59Z';

async function getCantidadSancionesPrevias(socioId) {
    const { rows } = await pool.query('SELECT COUNT(*) as count FROM sanciones WHERE socioId = $1', [socioId]);
    return parseInt(rows[0].count, 10);
}

// Escalonamiento automático de sanciones según las sanciones previas del socio,
// aplicado sobre los días base de atraso (diasBase, mínimo 1):
//   0 previas (1ª sanción): diasBase × 1
//   1 previa  (2ª sanción): diasBase × 5
//   2 previas (3ª sanción): 365 días (1 año)
//   3+ previas (4ª o superior): sanción permanente
function calcularSancionEscalonada(cantidadPrevias, diasBase) {
    const base = Math.max(1, parseInt(diasBase, 10) || 1);
    const nivel = (parseInt(cantidadPrevias, 10) || 0) + 1;
    if (nivel >= 4) return { permanente: true, dias: null, nivel };
    if (nivel === 3) return { permanente: false, dias: 365, nivel };
    if (nivel === 2) return { permanente: false, dias: base * 5, nivel };
    return { permanente: false, dias: base, nivel };
}

async function aplicarSancion(sancionData) {
    try {
        const resultado = await withTransaction(async (client) => {
            Validators.validateRequired(sancionData.socioId, 'socioId');
            Validators.validateRequired(sancionData.motivo, 'motivo');

            const socio = await client.query('SELECT * FROM socios WHERE id = $1', [sancionData.socioId]);
            if (socio.rows.length === 0) throw new Error('El socio especificado no existe');

            const previas = await client.query('SELECT COUNT(*) as count FROM sanciones WHERE socioId = $1', [sancionData.socioId]);
            const cantidadPrevias = parseInt(previas.rows[0].count, 10);

            // Escalonamiento automático: si el llamador manda diasBase (días de
            // atraso), la fechaFin se calcula acá según la escala. Si no, se
            // usa la fechaFin explícita (comportamiento clásico, retropatible).
            let fechaFin = sancionData.fechaFin;
            let escalado = null;
            if (sancionData.diasBase !== undefined && sancionData.diasBase !== null) {
                escalado = calcularSancionEscalonada(cantidadPrevias, sancionData.diasBase);
                if (escalado.permanente) {
                    fechaFin = SANCION_PERMANENTE_FIN;
                } else {
                    const f = new Date();
                    f.setDate(f.getDate() + escalado.dias);
                    fechaFin = f.toISOString();
                }
            }
            Validators.validateRequired(fechaFin, 'fechaFin');

            if (new Date(fechaFin) <= new Date()) {
                throw new Error('La fecha de fin de la sanción debe ser posterior a la fecha actual');
            }

            const observaciones = sancionData.observaciones
                || (escalado && escalado.permanente ? 'Sanción permanente' : null);

            const result = await client.query(
                `INSERT INTO sanciones (socioId, usuarioId, motivo, fechaFin, observaciones) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                [sancionData.socioId, sancionData.usuarioId || null, sancionData.motivo, fechaFin, observaciones]
            );
            await client.query(`UPDATE socios SET estado = 'sancionado' WHERE id = $1`, [sancionData.socioId]);
            return { id: result.rows[0].id, escalado, cantidadPrevias };
        });

        const detalle = resultado.escalado
            ? (resultado.escalado.permanente
                ? `Sanción permanente aplicada a socio ${sancionData.socioId} (${resultado.cantidadPrevias + 1}ª sanción)`
                : `Sanción de ${resultado.escalado.dias} día(s) aplicada a socio ${sancionData.socioId} (${resultado.escalado.nivel}ª sanción, ${resultado.cantidadPrevias} previa/s)`)
            : `Sanción aplicada a socio ${sancionData.socioId}: ${sancionData.motivo}`;
        await registrarAuditoria(pool, sancionData.usuarioId, 'crear', 'sanciones', resultado.id, detalle);

        const { rows } = await pool.query('SELECT * FROM sanciones WHERE id = $1', [resultado.id]);
        const sancion = camelizeRow(rows[0]);
        if (resultado.escalado) {
            sancion.cantidadSancionesPrevias = resultado.cantidadPrevias;
            sancion.nivelSancion = resultado.escalado.nivel;
            sancion.permanente = resultado.escalado.permanente;
        }
        return sancion;
    } catch (error) {
        await registrarAuditoria(pool, sancionData.usuarioId, 'crear', 'sanciones', null, error.message, 'fallo');
        console.error('Error al aplicar sanción:', error);
        throw error;
    }
}

async function finalizarSancion(id, usuarioId) {
    try {
        const ok = await withTransaction(async (client) => {
            const sancion = await client.query('SELECT * FROM sanciones WHERE id = $1', [id]);
            if (sancion.rows.length === 0) throw new Error('Sanción no encontrada');

            await client.query(`UPDATE sanciones SET estado = 'finalizada' WHERE id = $1`, [id]);

            const otras = await client.query(
                `SELECT COUNT(*) as count FROM sanciones WHERE socioId = $1 AND estado = 'vigente' AND id != $2`,
                [sancion.rows[0].socioid, id]
            );
            if (parseInt(otras.rows[0].count) === 0) {
                await client.query(`UPDATE socios SET estado = 'activo' WHERE id = $1 AND estado = 'sancionado'`, [sancion.rows[0].socioid]);
            }
            return true;
        });
        await registrarAuditoria(pool, usuarioId, 'finalizar', 'sanciones', id, 'Sanción finalizada manualmente');
        return ok;
    } catch (error) {
        console.error('Error al finalizar sanción:', error);
        throw error;
    }
}

async function getSancionesBySocio(socioId) {
    const { rows } = await pool.query('SELECT * FROM sanciones WHERE socioId = $1 ORDER BY fechaInicio DESC, id DESC', [socioId]);
    return camelizeRows(rows);
}

async function tieneSancionVigente(socioId) {
    const { rows } = await pool.query(
        `SELECT id FROM sanciones WHERE socioId = $1 AND estado = 'vigente' AND fechaFin > now()`, [socioId]
    );
    return rows.length > 0;
}

// ===== PRÉSTAMOS =====

// ============================================================================
// Regla de Horario de Verano (receso diciembre – inicio de clases):
// - Si el préstamo se crea después del 14 de diciembre (del 15 de diciembre
//   al último día de febrero), la devolución prevista es el 1 de marzo:
//   del año siguiente si se crea en diciembre, o del mismo año si es en
//   enero/febrero.
// - Si se crea antes del 14 de diciembre pero "hoy + 14 días" caería entre
//   el 15 y el 31 de diciembre, se topa la fecha límite al 14 de diciembre
//   (2ª semana de diciembre, 23:59).
// ============================================================================
const DIA_CORTE_DICIEMBRE = 14;

function calcularFechaDevolucionPrevista(fecha = new Date()) {
    const anio = fecha.getFullYear();
    const mes = fecha.getMonth(); // 0 = enero ... 11 = diciembre
    const dia = fecha.getDate();

    const enReceso = (mes === 11 && dia > DIA_CORTE_DICIEMBRE) || mes === 0 || mes === 1;
    if (enReceso) {
        const anioDestino = mes === 11 ? anio + 1 : anio;
        return new Date(anioDestino, 2, 1, 23, 59, 59).toISOString();
    }

    const limite = new Date(fecha);
    limite.setDate(limite.getDate() + 14);
    if (mes === 11 && dia <= DIA_CORTE_DICIEMBRE
        && limite.getMonth() === 11 && limite.getDate() > DIA_CORTE_DICIEMBRE) {
        return new Date(anio, 11, DIA_CORTE_DICIEMBRE, 23, 59, 59).toISOString();
    }
    return limite.toISOString();
}

async function createPrestamo(prestamoData) {
    try {
        let esDeSala = false; // <-- 1. NUEVA VARIABLE BANDERA

        const id = await withTransaction(async (client) => {
            Validators.validateRequired(prestamoData.ejemplarId, 'ejemplarId');
            Validators.validateRequired(prestamoData.socioId, 'socioId');

            const socioRes = await client.query('SELECT * FROM socios WHERE id = $1', [prestamoData.socioId]);
            const socio = socioRes.rows[0];
            if (!socio) throw new Error('El socio especificado no existe');
            
            const sancionVigente = await client.query(
                `SELECT id FROM sanciones WHERE socioId = $1 AND estado = 'vigente' AND fechaFin > now()`, [prestamoData.socioId]
            );
            if (socio.estado === 'sancionado' || sancionVigente.rows.length > 0) {
                throw new Error('El socio posee una sanción vigente y no puede retirar material en préstamo');
            }
            if (socio.estado !== 'activo') throw new Error('El socio no está en estado activo');

            const ejemplarRes = await client.query(`
                SELECT ej.*, o.estado AS "obraEstado", o.titulo AS "obraTitulo"
                FROM ejemplares ej
                JOIN tomos t ON ej.tomoId = t.id
                JOIN obras o ON t.obraId = o.id
                WHERE ej.id = $1
            `, [prestamoData.ejemplarId]);
            const ejemplar = ejemplarRes.rows[0];
            if (!ejemplar) throw new Error('El ejemplar especificado no existe');
            if (ejemplar.obraEstado !== 'activo') {
                throw new Error(`No se puede registrar el préstamo: la obra "${ejemplar.obraTitulo}" fue dada de baja`);
            }

            // 2. MODIFICAMOS EL CHEQUEO DE SALA
            if (ejemplar.tipoubicacion === 'sala') {
                if (!(prestamoData.observaciones || '').trim()) {
                    throw new Error('Este ejemplar es de Sala (no circula normalmente). Para prestarlo como excepción, indicá el motivo en las observaciones.');
                }
                esDeSala = true; // <-- ACTIVAMOS LA BANDERA
            }

            let reservaACerrar = null;
            if (ejemplar.estado !== 'disponible') {
                if (ejemplar.estado === 'reservado') {
                    const reservaRes = await client.query(
                        `SELECT id FROM reservas WHERE ejemplarAsignadoId = $1 AND socioId = $2 AND estado = 'pendiente'`,
                        [prestamoData.ejemplarId, prestamoData.socioId]
                    );
                    reservaACerrar = reservaRes.rows[0] || null;
                }
                if (!reservaACerrar) throw new Error(`El ejemplar no está disponible (estado actual: ${ejemplar.estado})`);
            }

            // 14 días corridos, salvo regla de Horario de Verano
            // (ver calcularFechaDevolucionPrevista)
            const fechaDevolucionPrevista = prestamoData.fechaDevolucionPrevista || calcularFechaDevolucionPrevista();

            const result = await client.query(
                `INSERT INTO prestamos (ejemplarId, socioId, usuarioId, fechaDevolucionPrevista, observaciones)
                 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                [prestamoData.ejemplarId, prestamoData.socioId, prestamoData.usuarioId || null, fechaDevolucionPrevista, prestamoData.observaciones || null]
            );
            await client.query(`UPDATE ejemplares SET estado = 'prestado' WHERE id = $1`, [prestamoData.ejemplarId]);

            if (reservaACerrar) {
                await client.query(`UPDATE reservas SET estado = 'atendida', fechaAtencion = now() WHERE id = $1`, [reservaACerrar.id]);
            }
            return result.rows[0].id;
        });

        // 3. NUEVA LÓGICA DE AUDITORÍA CONDICIONAL
        if (esDeSala) {
            await registrarAuditoria(
                pool, 
                prestamoData.usuarioId, 
                'excepcion_sala', // <-- Acción específica
                'prestamos', 
                id, 
                `Préstamo de SALA autorizado. Justificación: "${prestamoData.observaciones}" (Socio ID: ${prestamoData.socioId})`
            );
        } else {
            await registrarAuditoria(
                pool, 
                prestamoData.usuarioId, 
                'crear', 
                'prestamos', 
                id, 
                `Préstamo registrado (ejemplar ${prestamoData.ejemplarId}, socio ${prestamoData.socioId})`
            );
        }

        return getPrestamoById(id);
    } catch (error) {
        await registrarAuditoria(pool, prestamoData.usuarioId, 'crear', 'prestamos', null, error.message, 'fallo');
        console.error('Error al crear préstamo:', error);
        throw error;
    }
}

async function getPrestamos(filters = {}) {
    let query = `
        SELECT p.*,
               o.titulo as "obraTitulo", ej.numeroInventario as "numeroInventario", ej.numeroControl as "numeroControl", ej.tipoUbicacion as "tipoUbicacion",
               (SELECT string_agg(TRIM(per.nombre || ' ' || COALESCE(per.apellido, '')), ', ')
                FROM obra_personas op JOIN personas per ON op.personaId = per.id
                WHERE op.obraId = o.id) as "autoresTexto",
               s.nombre as "socioNombre", s.apellido as "socioApellido", s.dni as "socioDni", s.estado as "socioEstado",
               (SELECT COUNT(*) FROM sanciones sc WHERE sc.socioId = p.socioId) as "cantidadSancionesPrevias"
        FROM prestamos p
        LEFT JOIN ejemplares ej ON p.ejemplarId = ej.id
        LEFT JOIN tomos t ON ej.tomoId = t.id
        LEFT JOIN obras o ON t.obraId = o.id
        LEFT JOIN socios s ON p.socioId = s.id
        WHERE 1=1
    `;
    const params = [];
    if (filters.estado) { params.push(filters.estado); query += ` AND p.estado = $${params.length}`; }
    if (filters.socioId) { params.push(filters.socioId); query += ` AND p.socioId = $${params.length}`; }
    const fechaDesde = parseDateFilterBound(filters.fechaDesde, false);
    const fechaHasta = parseDateFilterBound(filters.fechaHasta, true);
    if (fechaDesde) { params.push(fechaDesde); query += ` AND p.fechaPrestamo >= $${params.length}`; }
    if (fechaHasta) { params.push(fechaHasta); query += ` AND p.fechaPrestamo <= $${params.length}`; }
    query += ' ORDER BY p.fechaPrestamo DESC, p.id DESC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}


async function getPrestamoById(id) {
    const { rows } = await pool.query(`
        SELECT p.*, o.titulo as "obraTitulo", ej.numeroInventario as "numeroInventario",
               s.nombre as "socioNombre", s.apellido as "socioApellido"
        FROM prestamos p
        LEFT JOIN ejemplares ej ON p.ejemplarId = ej.id
        LEFT JOIN tomos t ON ej.tomoId = t.id
        LEFT JOIN obras o ON t.obraId = o.id
        LEFT JOIN socios s ON p.socioId = s.id
        WHERE p.id = $1
    `, [id]);
    return camelizeRow(rows[0]) || null;
}

async function devolverLibro(prestamoId, usuarioId) {
    try {
        const resultado = await withTransaction(async (client) => {
            const prestamoRes = await client.query('SELECT * FROM prestamos WHERE id = $1', [prestamoId]);
            const prestamo = prestamoRes.rows[0];
            if (!prestamo) throw new Error('Préstamo no encontrado');
            if (prestamo.estado === 'devuelto') throw new Error('El préstamo ya está devuelto');

            const conMora = new Date(prestamo.fechadevolucionprevista) < new Date();

            await client.query(`UPDATE prestamos SET estado = 'devuelto', fechaDevolucionReal = now() WHERE id = $1`, [prestamoId]);

            let reservaAtendida = null;
            if (prestamo.ejemplarid) {
                const ejemplarRes = await client.query(`
                    SELECT ej.*, t.obraId FROM ejemplares ej JOIN tomos t ON ej.tomoId = t.id WHERE ej.id = $1
                `, [prestamo.ejemplarid]);
                const ejemplar = ejemplarRes.rows[0];

                const reservaRes = ejemplar ? await client.query(
                    `SELECT * FROM reservas WHERE obraId = $1 AND estado = 'pendiente' AND ejemplarAsignadoId IS NULL ORDER BY prioridad ASC LIMIT 1`,
                    [ejemplar.obraid]
                ) : { rows: [] };
                const reservaPendiente = reservaRes.rows[0] || null;

                if (reservaPendiente) {
                    await client.query(`UPDATE ejemplares SET estado = 'reservado' WHERE id = $1`, [prestamo.ejemplarid]);
                    // El ejemplar ya está disponible: la reserva tiene 5 días
                    // para retirarlo (fechaLimiteRetiro). Mientras tanto, en
                    // espera, la reserva no vence.
                    await client.query(
                        `UPDATE reservas SET ejemplarAsignadoId = $1, fechaLimiteRetiro = now() + INTERVAL '5 days' WHERE id = $2`,
                        [prestamo.ejemplarid, reservaPendiente.id]
                    );
                    reservaAtendida = camelizeRow(reservaPendiente);
                } else {
                    await client.query(`UPDATE ejemplares SET estado = 'disponible' WHERE id = $1`, [prestamo.ejemplarid]);
                }
            }
            return { conMora, reservaAtendida };
        });

        await registrarAuditoria(pool, usuarioId, 'devolucion', 'prestamos', prestamoId, resultado.conMora ? 'Devolución con mora' : 'Devolución en término');
        return resultado;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'devolucion', 'prestamos', prestamoId, error.message, 'fallo');
        console.error('Error al devolver libro:', error);
        throw error;
    }
}

async function renovarPrestamo(prestamoId, usuarioId) {
    try {
        const nuevaFecha = await withTransaction(async (client) => {
            const prestamoRes = await client.query('SELECT * FROM prestamos WHERE id = $1', [prestamoId]);
            const prestamo = prestamoRes.rows[0];
            if (!prestamo) throw new Error('Préstamo no encontrado');
            if (prestamo.estado !== 'activo') throw new Error('Solo se pueden renovar préstamos activos');
            if (new Date(prestamo.fechadevolucionprevista) < new Date()) throw new Error('El préstamo está vencido, no se puede renovar');

            const sancionVigente = await client.query(
                `SELECT id FROM sanciones WHERE socioId = $1 AND estado = 'vigente' AND fechaFin > now()`, [prestamo.socioid]
            );
            if (sancionVigente.rows.length > 0) throw new Error('El socio posee una sanción vigente, no se puede renovar el préstamo');

            if (prestamo.ejemplarid) {
                const ejemplarRes = await client.query(
                    `SELECT ej.*, t.obraId FROM ejemplares ej JOIN tomos t ON ej.tomoId = t.id WHERE ej.id = $1`, [prestamo.ejemplarid]
                );
                const ejemplar = ejemplarRes.rows[0];
                if (ejemplar) {
                    const reservaRes = await client.query(
                        `SELECT id FROM reservas WHERE obraId = $1 AND estado = 'pendiente' LIMIT 1`, [ejemplar.obraid]
                    );
                    if (reservaRes.rows.length > 0) throw new Error('Existe una reserva pendiente sobre esta obra, no se puede renovar');
                }
            }

            const fechaAnterior = prestamo.fechadevolucionprevista;
            const nueva = new Date(fechaAnterior);
            nueva.setDate(nueva.getDate() + 7);
            const nuevaFechaISO = nueva.toISOString();

            await client.query('UPDATE prestamos SET fechaDevolucionPrevista = $1 WHERE id = $2', [nuevaFechaISO, prestamoId]);
            await client.query(
                `INSERT INTO renovaciones (prestamoId, usuarioId, fechaDevolucionAnterior, nuevaFechaDevolucion) VALUES ($1, $2, $3, $4)`,
                [prestamoId, usuarioId || null, fechaAnterior, nuevaFechaISO]
            );
            return nuevaFechaISO;
        });

        await registrarAuditoria(pool, usuarioId, 'renovar', 'prestamos', prestamoId, `Renovado hasta ${nuevaFecha}`);
        return getPrestamoById(prestamoId);
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'renovar', 'prestamos', prestamoId, error.message, 'fallo');
        console.error('Error al renovar préstamo:', error);
        throw error;
    }
}

async function actualizarPrestamosVencidos() {
    const result = await pool.query(
        `UPDATE prestamos SET estado = 'vencido' WHERE estado = 'activo' AND fechaDevolucionPrevista < now()`
    );
    return result.rowCount;
}

// Vence las reservas cuyo ejemplar ya está apartado (fechaLimiteRetiro < now())
// sin que el socio lo haya retirado. El ejemplar se reasigna a la siguiente
// reserva pendiente de la cola (con nuevos 5 días) o vuelve a 'disponible'.
// Las reservas "en espera" (ejemplarAsignadoId IS NULL) nunca vencen.
// Se llama junto con actualizarPrestamosVencidos desde la ruta
// POST /prestamos/actualizar-vencidos.
async function actualizarReservasVencidas() {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const vencidas = await client.query(`
            UPDATE reservas SET estado = 'vencida'
            WHERE estado = 'pendiente'
              AND ejemplarAsignadoId IS NOT NULL
              AND fechaLimiteRetiro IS NOT NULL
              AND fechaLimiteRetiro < now()
            RETURNING id, obraId AS "obraId", ejemplarAsignadoId
        `);
        for (const reserva of vencidas.rows) {
            const siguiente = await client.query(`
                SELECT id FROM reservas
                WHERE obraId = $1 AND estado = 'pendiente' AND ejemplarAsignadoId IS NULL AND id != $2
                ORDER BY prioridad ASC LIMIT 1
            `, [reserva.obraId, reserva.id]);
            if (siguiente.rows.length > 0) {
                await client.query(
                    `UPDATE reservas SET ejemplarAsignadoId = $1, fechaLimiteRetiro = now() + INTERVAL '5 days' WHERE id = $2`,
                    [reserva.ejemplarAsignadoId, siguiente.rows[0].id]
                );
            } else {
                await client.query(`UPDATE ejemplares SET estado = 'disponible' WHERE id = $1`, [reserva.ejemplarAsignadoId]);
            }
        }
        await client.query('COMMIT');
        return vencidas.rowCount;
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error al actualizar reservas vencidas:', error);
        throw error;
    } finally {
        client.release();
    }
}

// ===== RESERVAS =====

async function createReserva(reservaData) {
    try {
        const id = await withTransaction(async (client) => {
            Validators.validateRequired(reservaData.obraId, 'obraId');
            Validators.validateRequired(reservaData.socioId, 'socioId');

            const socioRes = await client.query('SELECT * FROM socios WHERE id = $1', [reservaData.socioId]);
            const socio = socioRes.rows[0];
            if (!socio) throw new Error('El socio especificado no existe');
            if (socio.estado !== 'activo') throw new Error('El socio debe estar activo para reservar');

            const sancionVigente = await client.query(
                `SELECT id FROM sanciones WHERE socioId = $1 AND estado = 'vigente' AND fechaFin > now()`, [reservaData.socioId]
            );
            if (sancionVigente.rows.length > 0) throw new Error('El socio posee una sanción vigente y no puede registrar reservas');

            const reservaExistente = await client.query(
                `SELECT id FROM reservas WHERE obraId = $1 AND socioId = $2 AND estado = 'pendiente'`,
                [reservaData.obraId, reservaData.socioId]
            );
            if (reservaExistente.rows.length > 0) throw new Error('El socio ya tiene una reserva pendiente para esta obra');

            const ejemplarDisponible = await client.query(`
                SELECT ej.id FROM ejemplares ej JOIN tomos t ON ej.tomoId = t.id
                WHERE t.obraId = $1 AND ej.estado = 'disponible' LIMIT 1
            `, [reservaData.obraId]);
            if (ejemplarDisponible.rows.length > 0) {
                throw new Error('La obra tiene ejemplares disponibles: registrá un préstamo directo en vez de una reserva');
            }

            const maxPrioridad = await client.query(
                `SELECT COALESCE(MAX(prioridad), 0) as max FROM reservas WHERE obraId = $1 AND estado = 'pendiente'`,
                [reservaData.obraId]
            );

            const result = await client.query(
                `INSERT INTO reservas (obraId, socioId, prioridad, observaciones) VALUES ($1, $2, $3, $4) RETURNING id`,
                [reservaData.obraId, reservaData.socioId, parseInt(maxPrioridad.rows[0].max) + 1, reservaData.observaciones || null]
            );
            return result.rows[0].id;
        });

        await registrarAuditoria(pool, reservaData.usuarioId, 'crear', 'reservas', id, `Reserva registrada (obra ${reservaData.obraId}, socio ${reservaData.socioId})`);
        const { rows } = await pool.query('SELECT * FROM reservas WHERE id = $1', [id]);
        return camelizeRow(rows[0]);
    } catch (error) {
        await registrarAuditoria(pool, reservaData.usuarioId, 'crear', 'reservas', null, error.message, 'fallo');
        console.error('Error al crear reserva:', error);
        throw error;
    }
}

async function getReservas(filters = {}) {
    let query = `
        SELECT r.*, o.titulo as "obraTitulo", s.nombre as "socioNombre", s.apellido as "socioApellido"
        FROM reservas r
        JOIN obras o ON r.obraId = o.id
        JOIN socios s ON r.socioId = s.id
        WHERE 1=1
    `;
    const params = [];
    if (filters.estado) { params.push(filters.estado); query += ` AND r.estado = $${params.length}`; }
    if (filters.obraId) { params.push(filters.obraId); query += ` AND r.obraId = $${params.length}`; }
    if (filters.socioId) { params.push(filters.socioId); query += ` AND r.socioId = $${params.length}`; }
    query += ' ORDER BY r.prioridad ASC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

async function cancelarReserva(id, usuarioId) {
    try {
        const resultado = await withTransaction(async (client) => {
            const reservaRes = await client.query('SELECT * FROM reservas WHERE id = $1', [id]);
            const reserva = reservaRes.rows[0];
            if (!reserva) throw new Error('Reserva no encontrada');

            await client.query(`UPDATE reservas SET estado = 'cancelada' WHERE id = $1`, [id]);

            // Si esta reserva ya tenía un ejemplar apartado (estado
            // "reservado"), hay que liberarlo -- si no, queda huérfano:
            // "reservado" para siempre, sin ninguna reserva pendiente real
            // que lo justifique.
            if (reserva.ejemplarasignadoid) {
                // Por si hay otra reserva pendiente detrás en la cola para
                // la misma obra, se lo pasamos a ella directamente en vez
                // de dejarlo "disponible" y que cualquiera se lo lleve
                // salteando el orden de espera.
                const siguienteRes = await client.query(`
                    SELECT * FROM reservas
                    WHERE obraId = $1 AND estado = 'pendiente' AND ejemplarAsignadoId IS NULL AND id != $2
                    ORDER BY prioridad ASC LIMIT 1
                `, [reserva.obraid, id]);
                const siguiente = siguienteRes.rows[0];

                if (siguiente) {
                    // La siguiente en la cola también tiene 5 días para retirar
                    await client.query(
                        `UPDATE reservas SET ejemplarAsignadoId = $1, fechaLimiteRetiro = now() + INTERVAL '5 days' WHERE id = $2`,
                        [reserva.ejemplarasignadoid, siguiente.id]
                    );
                    // el ejemplar queda "reservado" igual, pero ahora para la próxima persona en la cola
                } else {
                    await client.query(`UPDATE ejemplares SET estado = 'disponible' WHERE id = $1`, [reserva.ejemplarasignadoid]);
                }
            }
            return true;
        });
        await registrarAuditoria(pool, usuarioId, 'cancelar', 'reservas', id, 'Reserva cancelada');
        return resultado;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'cancelar', 'reservas', id, error.message, 'fallo');
        console.error('Error al cancelar reserva:', error);
        throw error;
    }
}

async function atenderReserva(id, usuarioId) {
    const result = await pool.query(`UPDATE reservas SET estado = 'atendida', fechaAtencion = now() WHERE id = $1`, [id]);
    await registrarAuditoria(pool, usuarioId, 'atender', 'reservas', id, 'Reserva atendida');
    return result.rowCount > 0;
}

// ===== INGRESOS A SALA =====

const TIPOS_SALA = ['parlante', 'silenciosa'];

async function registrarIngreso(ingresoData) {
    try {
        const tipoSala = String(ingresoData.tipoSala || 'silenciosa').trim() || 'silenciosa';
        if (!TIPOS_SALA.includes(tipoSala)) {
            throw new Error('El tipo de sala debe ser "parlante" o "silenciosa"');
        }

        const socioId = ingresoData.socioId ? Number(ingresoData.socioId) : null;
        let esSocio = false;
        let nombreVisitante = null;
        let dniVisitante = null;

        if (socioId) {
            // Socio registrado: se asocia al socio existente.
            const socioRes = await pool.query('SELECT id FROM socios WHERE id = $1', [socioId]);
            if (socioRes.rows.length === 0) throw new Error('El socio especificado no existe');
            esSocio = true;
        } else {
            // Visitante externo / no socio: el nombre es obligatorio;
            // DNI y especialidad quedan opcionales.
            Validators.validateRequired(ingresoData.nombreVisitante, 'nombre y apellido del visitante');
            nombreVisitante = String(ingresoData.nombreVisitante).trim();
            dniVisitante = String(ingresoData.dniVisitante || '').trim() || null;
        }

        const especialidad = String(ingresoData.especialidad || '').trim() || null;

        const { rows } = await pool.query(
            `INSERT INTO ingresos (socioId, tipoSala, esSocio, nombreVisitante, dniVisitante, especialidad, observaciones)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [socioId, tipoSala, esSocio, nombreVisitante, dniVisitante, especialidad, ingresoData.observaciones || null]
        );

        await registrarAuditoria(
            pool, ingresoData.usuarioId, 'crear', 'ingresos', rows[0].id,
            esSocio
                ? `Ingreso registrado: socio ${socioId} (${tipoSala})`
                : `Ingreso registrado: visitante ${nombreVisitante}${dniVisitante ? ` (DNI ${dniVisitante})` : ''} (${tipoSala})`
        );
        return camelizeRow(rows[0]);
    } catch (error) {
        await registrarAuditoria(pool, ingresoData.usuarioId, 'crear', 'ingresos', null, error.message, 'fallo');
        console.error('Error al registrar ingreso:', error);
        throw error;
    }
}

async function registrarSalidaIngreso(id, usuarioId) {
    try {
        const parsedId = Number(id);
        if (!Number.isInteger(parsedId) || parsedId <= 0) throw new Error('ID de ingreso inválido');

        const { rows } = await pool.query('SELECT * FROM ingresos WHERE id = $1', [parsedId]);
        const ingreso = rows[0];
        if (!ingreso) throw new Error('Ingreso no encontrado');
        if (ingreso.fechahorasalida) throw new Error('Ya está registrada la salida de este ingreso');

        await pool.query('UPDATE ingresos SET fechaHoraSalida = now() WHERE id = $1', [parsedId]);
        await registrarAuditoria(pool, usuarioId, 'salida', 'ingresos', parsedId, `Salida registrada para el ingreso #${parsedId}`);
        return true;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'salida', 'ingresos', Number(id) > 0 ? Number(id) : null, error.message, 'fallo');
        console.error('Error al registrar salida de ingreso:', error);
        throw error;
    }
}

async function getIngresos(filters = {}) {
    // LEFT JOIN: los ingresos de no socios tienen socioId NULL y no deben
    // quedar ocultos por el JOIN con socios.
    let query = `
        SELECT i.*, s.nombre as "socioNombre", s.apellido as "socioApellido", s.dni as "socioDni", s.tipoSocio as "tipoSocio"
        FROM ingresos i
        LEFT JOIN socios s ON i.socioId = s.id
        WHERE 1=1
    `;
    const params = [];
    if (filters.socioId) { params.push(filters.socioId); query += ` AND i.socioId = $${params.length}`; }
    if (filters.tipoSala) { params.push(filters.tipoSala); query += ` AND i.tipoSala = $${params.length}`; }
    // Filtro por condición: acepta 'socios'/'true' (solo socios) o
    // 'nosocios'/'false' (solo no socios).
    if (filters.esSocio !== undefined && filters.esSocio !== null && filters.esSocio !== '') {
        const valor = filters.esSocio === true || filters.esSocio === 'true' || filters.esSocio === 'socios';
        params.push(valor);
        query += ` AND i.esSocio = $${params.length}`;
    }
    if (filters.search) {
        params.push(`%${filters.search}%`);
        const i = params.length;
        query += ` AND (
            s.nombre ILIKE $${i} OR s.apellido ILIKE $${i} OR s.dni ILIKE $${i} OR
            i.nombreVisitante ILIKE $${i} OR i.dniVisitante ILIKE $${i}
        )`;
    }
    const fechaDesde = parseDateFilterBound(filters.fechaDesde, false);
    const fechaHasta = parseDateFilterBound(filters.fechaHasta, true);
    if (fechaDesde) { params.push(fechaDesde); query += ` AND i.fechaHora >= $${params.length}`; }
    if (fechaHasta) { params.push(fechaHasta); query += ` AND i.fechaHora <= $${params.length}`; }
    query += ' ORDER BY i.fechaHora DESC, i.id DESC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

// ===== DOCUMENTACIÓN INSTITUCIONAL =====

async function subirDocumento(docData) {
    try {
        Validators.validateRequired(docData.nombre, 'nombre');
        Validators.validateRequired(docData.categoria, 'categoria');
        Validators.validateRequired(docData.rutaArchivo, 'rutaArchivo');
        if (!['pdf', 'doc', 'docx'].includes(docData.tipo)) throw new Error('Formato de archivo no válido (debe ser pdf, doc o docx)');

        const { rows } = await pool.query(
            `INSERT INTO documentos_institucionales (nombre, categoria, rutaArchivo, tipo, descripcion, usuarioId)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [docData.nombre, docData.categoria, docData.rutaArchivo, docData.tipo, docData.descripcion || null, docData.usuarioId || null]
        );
        await registrarAuditoria(pool, docData.usuarioId, 'crear', 'documentos', rows[0].id, `Documento subido: ${docData.nombre}`);
        const doc = await pool.query('SELECT * FROM documentos_institucionales WHERE id = $1', [rows[0].id]);
        return camelizeRow(doc.rows[0]);
    } catch (error) {
        console.error('Error al subir documento:', error);
        throw error;
    }
}

async function getDocumentos(filters = {}) {
    let query = 'SELECT * FROM documentos_institucionales WHERE 1=1';
    const params = [];
    if (filters.categoria) { params.push(filters.categoria); query += ` AND categoria = $${params.length}`; }
    if (filters.estado) { params.push(filters.estado); query += ` AND estado = $${params.length}`; }
    else { query += " AND estado = 'activo'"; }
    query += ' ORDER BY fechaSubida DESC, id DESC';
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

async function getDocumentoById(id) {
    const docId = Number(id);
    if (!Number.isInteger(docId) || docId <= 0) return null;
    const { rows } = await pool.query('SELECT * FROM documentos_institucionales WHERE id = $1', [docId]);
    return camelizeRow(rows[0]) || null;
}

async function darDeBajaDocumento(id, usuarioId) {
    const result = await pool.query(`UPDATE documentos_institucionales SET estado = 'inactivo' WHERE id = $1`, [id]);
    await registrarAuditoria(pool, usuarioId, 'baja', 'documentos', id, 'Documento dado de baja');
    return result.rowCount > 0;
}

// ===== DONACIONES (Bloque 4) =====

async function createDonacion(donacionData) {
    try {
        Validators.validateRequired(donacionData.titulo, 'titulo');
        Validators.validateRequired(donacionData.autores, 'autores');
        Validators.validateRequired(donacionData.donanteNombre, 'nombre del donante');
        const cantidad = parseInt(donacionData.cantidad, 10);
        if (!Number.isInteger(cantidad) || cantidad < 1) {
            throw new Error('La cantidad de libros donados debe ser al menos 1');
        }
        let valorLibro = null;
        if (donacionData.valorLibro !== undefined && donacionData.valorLibro !== null && String(donacionData.valorLibro).trim() !== '') {
            valorLibro = Number(donacionData.valorLibro);
            if (Number.isNaN(valorLibro) || valorLibro < 0) throw new Error('El valor del libro no es válido');
        }

        const { rows } = await pool.query(
            `INSERT INTO donaciones (titulo, autores, editorial, tomo, valorLibro, cantidad,
                                     donanteNombre, donanteDni, donanteContacto, observaciones, usuarioId)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
            [
                String(donacionData.titulo).trim(),
                String(donacionData.autores).trim(),
                donacionData.editorial ? String(donacionData.editorial).trim() : null,
                donacionData.tomo ? String(donacionData.tomo).trim() : 'Único',
                valorLibro,
                cantidad,
                String(donacionData.donanteNombre).trim(),
                donacionData.donanteDni ? String(donacionData.donanteDni).trim() : null,
                donacionData.donanteContacto ? String(donacionData.donanteContacto).trim() : null,
                donacionData.observaciones ? String(donacionData.observaciones).trim() : null,
                donacionData.usuarioId || null
            ]
        );
        await registrarAuditoria(
            pool, donacionData.usuarioId, 'crear', 'donaciones', rows[0].id,
            `Donación registrada: "${rows[0].titulo}" (${cantidad} ejemplar/es, donante: ${rows[0].donantenombre})`
        );
        return camelizeRow(rows[0]);
    } catch (error) {
        await registrarAuditoria(pool, donacionData.usuarioId, 'crear', 'donaciones', null, error.message, 'fallo');
        console.error('Error al crear donación:', error);
        throw error;
    }
}

async function getDonaciones(filters = {}) {
    let query = 'SELECT * FROM donaciones WHERE 1=1';
    const params = [];
    if (filters.estado) { params.push(filters.estado); query += ` AND estado = $${params.length}`; }
    if (filters.search) {
        params.push(`%${filters.search}%`);
        const i = params.length;
        query += ` AND (titulo ILIKE $${i} OR autores ILIKE $${i} OR donanteNombre ILIKE $${i} OR donanteDni ILIKE $${i})`;
    }
    const fechaDesde = parseDateFilterBound(filters.fechaDesde, false);
    const fechaHasta = parseDateFilterBound(filters.fechaHasta, true);
    if (fechaDesde) { params.push(fechaDesde); query += ` AND fechaDonacion >= $${params.length}`; }
    if (fechaHasta) { params.push(fechaHasta); query += ` AND fechaDonacion <= $${params.length}`; }
    query += ' ORDER BY fechaDonacion DESC, id DESC';
    if (filters.limit) { params.push(filters.limit); query += ` LIMIT $${params.length}`; }
    const { rows } = await pool.query(query, params);
    return camelizeRows(rows);
}

async function getDonacionById(id) {
    const donacionId = Number(id);
    if (!Number.isInteger(donacionId) || donacionId <= 0) return null;
    const { rows } = await pool.query('SELECT * FROM donaciones WHERE id = $1', [donacionId]);
    return camelizeRow(rows[0]) || null;
}

// Aprueba una donación pendiente e incorpora sus ejemplares al catálogo:
// reutiliza la obra existente con el mismo título (o la de obraIdExistente) o
// crea una obra nueva con autores y tomo; crea `cantidad` ejemplares en
// estado 'disponible' con numeroControl/numeroInventario automáticos; y pasa
// la donación a 'aprobada' con obraIdCreada y fechaAprobacion.
async function aprobarDonacion(id, datosCatalogo = {}, usuarioId) {
    const donacionId = Number(id);
    try {
        if (!Number.isInteger(donacionId) || donacionId <= 0) throw new Error('ID de donación inválido');
        const datos = datosCatalogo || {};

        const resultado = await withTransaction(async (client) => {
            const donacionRes = await client.query('SELECT * FROM donaciones WHERE id = $1', [donacionId]);
            const donacion = donacionRes.rows[0];
            if (!donacion) throw new Error('Donación no encontrada');
            if (donacion.estado !== 'pendiente') {
                throw new Error(`La donación ya fue ${donacion.estado === 'aprobada' ? 'aprobada' : 'rechazada'} previamente`);
            }

            let obraId = null;
            let obraReutilizada = false;

            if (datos.obraIdExistente) {
                const obraRes = await client.query('SELECT id FROM obras WHERE id = $1', [Number(datos.obraIdExistente)]);
                if (obraRes.rows.length === 0) throw new Error('La obra existente indicada no fue encontrada');
                obraId = obraRes.rows[0].id;
                obraReutilizada = true;
            } else {
                const existente = await client.query(
                    'SELECT id FROM obras WHERE LOWER(titulo) = LOWER($1) LIMIT 1',
                    [donacion.titulo]
                );
                if (existente.rows.length > 0) {
                    obraId = existente.rows[0].id;
                    obraReutilizada = true;
                }
            }

            let tomoId = null;
            if (obraReutilizada) {
                const tomoRes = await client.query(
                    'SELECT id FROM tomos WHERE obraId = $1 AND numero = $2 LIMIT 1',
                    [obraId, donacion.tomo || 'Único']
                );
                if (tomoRes.rows.length > 0) {
                    tomoId = tomoRes.rows[0].id;
                } else {
                    const nuevoTomo = await client.query(
                        'INSERT INTO tomos (obraId, numero) VALUES ($1, $2) RETURNING id',
                        [obraId, donacion.tomo || 'Único']
                    );
                    tomoId = nuevoTomo.rows[0].id;
                }
            } else {
                // Obra nueva: el ISBN es opcional; si se ingresa, se valida formato y unicidad.
                const isbn = String(datos.isbn || '').trim() || null;
                if (isbn !== null) {
                    if (!Validators.validateISBN(isbn)) {
                        throw new Error('El ISBN proporcionado no es válido (debe ser ISBN-10 o ISBN-13)');
                    }
                    const isbnDuplicado = await client.query('SELECT id FROM obras WHERE isbn = $1', [isbn]);
                    if (isbnDuplicado.rows.length > 0) throw new Error(`Ya existe una obra registrada con el ISBN "${isbn}".`);
                }

                const obraRes = await client.query(
                    `INSERT INTO obras (isbn, titulo, editorial, categoria, descripcion)
                     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                    [
                        isbn,
                        donacion.titulo,
                        donacion.editorial || null,
                        datos.categoria ? String(datos.categoria).trim() : 'Donación',
                        `Obra incorporada al catálogo desde una donación (donante: ${donacion.donantenombre}).`
                    ]
                );
                obraId = obraRes.rows[0].id;

                // Autores de la donación: texto libre separado por coma o punto y
                // coma. Cada entrada se vincula en personas/obra_personas como autor.
                const autores = String(donacion.autores || '')
                    .split(/[,;]/)
                    .map(s => s.trim())
                    .filter(Boolean);
                for (let idx = 0; idx < autores.length; idx++) {
                    const texto = autores[idx];
                    const palabras = texto.split(/\s+/);
                    const nombrePersona = palabras.length > 1 ? palabras.slice(0, -1).join(' ') : texto;
                    const apellidoPersona = palabras.length > 1 ? palabras[palabras.length - 1] : null;
                    const personaExistente = await client.query(
                        `SELECT id FROM personas WHERE nombre = $1 AND COALESCE(apellido,'') = COALESCE($2,'')`,
                        [nombrePersona, apellidoPersona]
                    );
                    let personaId;
                    if (personaExistente.rows.length > 0) {
                        personaId = personaExistente.rows[0].id;
                    } else {
                        const nuevaPersona = await client.query(
                            'INSERT INTO personas (nombre, apellido) VALUES ($1, $2) RETURNING id',
                            [nombrePersona, apellidoPersona]
                        );
                        personaId = nuevaPersona.rows[0].id;
                    }
                    await client.query(
                        'INSERT INTO obra_personas (obraId, personaId, rol, orden) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
                        [obraId, personaId, 'autor', idx + 1]
                    );
                }

                const nuevoTomo = await client.query(
                    'INSERT INTO tomos (obraId, numero) VALUES ($1, $2) RETURNING id',
                    [obraId, donacion.tomo || 'Único']
                );
                tomoId = nuevoTomo.rows[0].id;
            }

            // Ejemplares automáticos, listos para prestar (estado 'disponible').
            // numeroControl automático (C-000XXX) y numeroInventario único
            // (DON-{donacion.id}-{i} por defecto, o el prefijo ingresado).
            const prefijoBase = String(datos.prefijoInventario || '').trim() || `DON-${donacion.id}`;
            for (let i = 1; i <= donacion.cantidad; i++) {
                let candidato = `${prefijoBase}-${i}`;
                let sufijo = i;
                let existe = await client.query('SELECT 1 FROM ejemplares WHERE numeroInventario = $1', [candidato]);
                while (existe.rows.length > 0) {
                    sufijo += 1;
                    candidato = `${prefijoBase}-${sufijo}`;
                    existe = await client.query('SELECT 1 FROM ejemplares WHERE numeroInventario = $1', [candidato]);
                }
                const ejemplarRes = await client.query(
                    `INSERT INTO ejemplares (tomoId, numeroControl, numeroInventario, tipoUbicacion, estado)
                     VALUES ($1, 'TEMP', $2, 'deposito', 'disponible') RETURNING id`,
                    [tomoId, candidato]
                );
                const nuevoId = ejemplarRes.rows[0].id;
                const numeroControl = `C-${String(nuevoId).padStart(6, '0')}`;
                await client.query('UPDATE ejemplares SET numeroControl = $1 WHERE id = $2', [numeroControl, nuevoId]);
            }

            await client.query(
                `UPDATE donaciones SET estado = 'aprobada', obraIdCreada = $2, fechaAprobacion = now() WHERE id = $1`,
                [donacionId, obraId]
            );
            await registrarAuditoria(
                client, usuarioId, 'aprobar', 'donaciones', donacionId,
                `Donación "${donacion.titulo}" aprobada e incorporada al catálogo (obra #${obraId}${obraReutilizada ? ' existente reutilizada' : ' creada'}; ${donacion.cantidad} ejemplar/es disponibles en depósito)`
            );
            return { obraId, obraReutilizada, ejemplaresCreados: donacion.cantidad };
        });

        return { success: true, ...resultado };
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'aprobar', 'donaciones', Number.isInteger(donacionId) && donacionId > 0 ? donacionId : null, error.message, 'fallo');
        console.error('Error al aprobar donación:', error);
        throw error;
    }
}

async function rechazarDonacion(id, motivo, usuarioId) {
    const donacionId = Number(id);
    try {
        if (!Number.isInteger(donacionId) || donacionId <= 0) throw new Error('ID de donación inválido');
        const motivoTexto = String(motivo || '').trim();
        if (!motivoTexto) throw new Error('Debe indicar el motivo del rechazo de la donación');

        const { rows } = await pool.query('SELECT * FROM donaciones WHERE id = $1', [donacionId]);
        const donacion = rows[0];
        if (!donacion) throw new Error('Donación no encontrada');
        if (donacion.estado !== 'pendiente') {
            throw new Error(`La donación ya fue ${donacion.estado === 'aprobada' ? 'aprobada' : 'rechazada'} previamente`);
        }

        await pool.query(`UPDATE donaciones SET estado = 'rechazada' WHERE id = $1`, [donacionId]);
        await registrarAuditoria(pool, usuarioId, 'rechazar', 'donaciones', donacionId, `Donación "${donacion.titulo}" rechazada. Motivo: ${motivoTexto}`);
        return true;
    } catch (error) {
        await registrarAuditoria(pool, usuarioId, 'rechazar', 'donaciones', Number.isInteger(donacionId) && donacionId > 0 ? donacionId : null, error.message, 'fallo');
        console.error('Error al rechazar donación:', error);
        throw error;
    }
}

// ===== ESTADÍSTICAS =====

async function getStats() {
    const { rows } = await pool.query(`
        SELECT 'obras' as tipo, COUNT(*) as count FROM obras WHERE estado = 'activo'
        UNION ALL SELECT 'ejemplares', COUNT(*) FROM ejemplares
        UNION ALL SELECT 'ejemplares_disponibles', COUNT(*) FROM ejemplares WHERE estado = 'disponible'
        UNION ALL SELECT 'socios', COUNT(*) FROM socios WHERE estado != 'inactivo'
        UNION ALL SELECT 'prestamos_activos', COUNT(*) FROM prestamos WHERE estado = 'activo' AND fechaDevolucionPrevista >= now()
        UNION ALL SELECT 'prestamos_vencidos', COUNT(*) FROM prestamos WHERE estado = 'vencido' OR (estado = 'activo' AND fechaDevolucionPrevista < now())
        UNION ALL SELECT 'prestamos_devueltos', COUNT(*) FROM prestamos WHERE estado = 'devuelto'
        UNION ALL SELECT 'reservas_pendientes', COUNT(*) FROM reservas WHERE estado = 'pendiente'
        UNION ALL SELECT 'sanciones_vigentes', COUNT(*) FROM sanciones WHERE estado = 'vigente'
    `);
    const map = {
        obras: 'totalObras', ejemplares: 'totalEjemplares', ejemplares_disponibles: 'ejemplaresDisponibles',
        socios: 'totalSocios', prestamos_activos: 'prestamosActivos', prestamos_vencidos: 'prestamosVencidos',
        prestamos_devueltos: 'prestamosDevueltos', reservas_pendientes: 'reservasPendientes', sanciones_vigentes: 'sancionesVigentes'
    };
    const stats = {};
    rows.forEach(row => { stats[map[row.tipo]] = parseInt(row.count); });
    return stats;
}

async function getPrestamosPorMes(meses = 6) {
    const { rows } = await pool.query(`
        SELECT to_char(fechaPrestamo, 'YYYY-MM') as mes,
               COUNT(*) as prestamos,
               SUM(CASE WHEN estado = 'devuelto' THEN 1 ELSE 0 END) as devoluciones
        FROM prestamos WHERE fechaPrestamo >= now() - ($1 || ' months')::interval
        GROUP BY mes ORDER BY mes ASC
    `, [meses]);
    return rows.map(r => ({ mes: r.mes, prestamos: parseInt(r.prestamos), devoluciones: parseInt(r.devoluciones) }));
}

async function getObrasPorCategoria() {
    const { rows } = await pool.query(`
        SELECT COALESCE(categoria, 'Sin categoría') as categoria, COUNT(*) as cantidad
        FROM obras WHERE estado != 'inactivo' GROUP BY categoria ORDER BY cantidad DESC
    `);
    return rows.map(r => ({ categoria: r.categoria, cantidad: parseInt(r.cantidad) }));
}

async function getSociosPorMes(meses = 6) {
    const { rows } = await pool.query(`
        SELECT to_char(fechaRegistro, 'YYYY-MM') as mes, COUNT(*) as sociosNuevos
        FROM socios WHERE fechaRegistro >= now() - ($1 || ' months')::interval
        GROUP BY mes ORDER BY mes ASC
    `, [meses]);
    let total = 0;
    return rows.map(r => { total += parseInt(r.sociosnuevos); return { mes: r.mes, sociosNuevos: parseInt(r.sociosnuevos), totalAcumulado: total }; });
}

// ===== REPORTES =====

async function getObrasMasPrestadas(limit = 10) {
    const { rows } = await pool.query(`
        SELECT o.id, o.titulo, o.isbn, o.categoria, COUNT(p.id) as "cantidadPrestamos"
        FROM prestamos p
        JOIN ejemplares e ON p.ejemplarId = e.id
        JOIN tomos t ON e.tomoId = t.id
        JOIN obras o ON t.obraId = o.id
        GROUP BY o.id ORDER BY "cantidadPrestamos" DESC LIMIT $1
    `, [limit]);
    return rows.map(r => ({ ...r, cantidadPrestamos: parseInt(r.cantidadPrestamos) }));
}

async function getSociosConMasPrestamos(limit = 10) {
    const { rows } = await pool.query(`
        SELECT s.id, s.nombre, s.apellido, s.dni, s.tipoSocio as "tipoSocio", COUNT(p.id) as "cantidadPrestamos"
        FROM prestamos p JOIN socios s ON p.socioId = s.id
        GROUP BY s.id ORDER BY "cantidadPrestamos" DESC LIMIT $1
    `, [limit]);
    return rows.map(r => ({ ...r, cantidadPrestamos: parseInt(r.cantidadPrestamos) }));
}

async function getEstadisticasMensuales(meses = 6) {
    const obrasPorMes = await pool.query(`
        SELECT to_char(fechaCreacion, 'YYYY-MM') as mes, COUNT(*) as obrasNuevas
        FROM obras WHERE fechaCreacion >= now() - ($1 || ' months')::interval GROUP BY mes
    `, [meses]);
    const sociosPorMes = await pool.query(`
        SELECT to_char(fechaRegistro, 'YYYY-MM') as mes, COUNT(*) as sociosNuevos
        FROM socios WHERE fechaRegistro >= now() - ($1 || ' months')::interval GROUP BY mes
    `, [meses]);
    const prestamosPorMes = await pool.query(`
        SELECT to_char(fechaPrestamo, 'YYYY-MM') as mes, COUNT(*) as prestamos,
               SUM(CASE WHEN estado = 'devuelto' THEN 1 ELSE 0 END) as devoluciones
        FROM prestamos WHERE fechaPrestamo >= now() - ($1 || ' months')::interval GROUP BY mes
    `, [meses]);

    const mapa = {};
    const asegurar = (mes) => { if (!mapa[mes]) mapa[mes] = { mes, obrasNuevas: 0, sociosNuevos: 0, prestamos: 0, devoluciones: 0 }; return mapa[mes]; };
    obrasPorMes.rows.forEach(r => { asegurar(r.mes).obrasNuevas = parseInt(r.obrasnuevas); });
    sociosPorMes.rows.forEach(r => { asegurar(r.mes).sociosNuevos = parseInt(r.sociosnuevos); });
    prestamosPorMes.rows.forEach(r => { asegurar(r.mes).prestamos = parseInt(r.prestamos); asegurar(r.mes).devoluciones = parseInt(r.devoluciones || 0); });

    return Object.values(mapa).sort((a, b) => a.mes.localeCompare(b.mes));
}

// Reporte (Bloque 4): socios con deudas activas, es decir, préstamos vencidos
// (estado 'vencido' o 'activo' con fechaDevolucionPrevista vencida) y/o
// sanciones vigentes. Incluye cantidad de vencidos, títulos adeudados, días
// máximos de mora y estado de la sanción vigente (si la hay).
async function getSociosConDeudasActivas() {
    const { rows } = await pool.query(`
        SELECT s.id, s.nombre, s.apellido, s.dni, s.legajo,
               s.tipoSocio as "tipoSocio", s.estado as "socioEstado",
               COALESCE(v.cantidad, 0) as "cantidadPrestamosVencidos",
               v.titulos as "titulosAdeudados",
               COALESCE(v.maxDias, 0) as "diasMaximosMora",
               sc.motivo as "sancionMotivo", sc.fechaFin as "sancionHasta"
        FROM socios s
        LEFT JOIN LATERAL (
            SELECT COUNT(*) as cantidad,
                   string_agg(DISTINCT COALESCE(o.titulo, '[Ejemplar eliminado]'), '; ') as titulos,
                   MAX(FLOOR(EXTRACT(EPOCH FROM now() - p.fechaDevolucionPrevista) / 86400)::int) as maxDias
            FROM prestamos p
            LEFT JOIN ejemplares e ON p.ejemplarId = e.id
            LEFT JOIN tomos t ON e.tomoId = t.id
            LEFT JOIN obras o ON t.obraId = o.id
            WHERE p.socioId = s.id
              AND (p.estado = 'vencido' OR (p.estado = 'activo' AND p.fechaDevolucionPrevista < now()))
            GROUP BY p.socioId
        ) v ON TRUE
        LEFT JOIN LATERAL (
            SELECT sc2.motivo, sc2.fechaFin
            FROM sanciones sc2
            WHERE sc2.socioId = s.id AND sc2.estado = 'vigente' AND sc2.fechaFin > now()
            ORDER BY sc2.fechaFin DESC LIMIT 1
        ) sc ON TRUE
        WHERE COALESCE(v.cantidad, 0) > 0 OR sc.motivo IS NOT NULL
        ORDER BY COALESCE(v.maxDias, 0) DESC, s.apellido ASC, s.nombre ASC
    `);
    return rows.map(r => ({ ...r, cantidadPrestamosVencidos: parseInt(r.cantidadPrestamosVencidos, 10) }));
}

// Reporte (Bloque 4): donaciones/donadores filtrable por fecha y estado, con
// resumen de ejemplares donados y valor total acumulado del período.
async function getDonadoresPorFecha(filters = {}) {
    const donaciones = await getDonaciones(filters);
    const resumen = donaciones.reduce((acc, d) => {
        acc.totalDonaciones += 1;
        acc.totalEjemplares += d.cantidad || 0;
        const valor = d.valorLibro !== null && d.valorLibro !== undefined ? parseFloat(d.valorLibro) : 0;
        acc.valorTotal += (Number.isNaN(valor) ? 0 : valor) * (d.cantidad || 0);
        return acc;
    }, { totalDonaciones: 0, totalEjemplares: 0, valorTotal: 0 });
    resumen.valorTotal = Math.round(resumen.valorTotal * 100) / 100;
    return { donaciones, resumen };
}

// ===== DATOS FICTICIOS DE DEMOSTRACIÓN =====
async function insertSampleData() {
    const obrasFicticias = [
        { isbn: '978-1234567891', titulo: 'Estructuras de Datos y Algoritmos', categoria: 'Informática', editorial: 'UTN Press', anioPublicacion: 2021, idioma: 'Español', personas: [{ nombre: 'Laura', apellido: 'Fernández', rol: 'autor' }] },
        { isbn: '978-1234567892', titulo: 'Bases de Datos Relacionales', categoria: 'Informática', editorial: 'UTN Press', anioPublicacion: 2022, idioma: 'Español', personas: [{ nombre: 'Roberto', apellido: 'Sánchez', rol: 'autor' }] },
        { isbn: '978-1234567893', titulo: 'Matemática Discreta', categoria: 'Matemática', editorial: 'UTN Press', anioPublicacion: 2019, idioma: 'Español', personas: [{ nombre: 'Ana', apellido: 'García', rol: 'autor' }] },
        { isbn: '978-1234567894', titulo: 'Álgebra Lineal', categoria: 'Matemática', editorial: 'UTN Press', anioPublicacion: 2020, idioma: 'Español', personas: [{ nombre: 'Miguel', apellido: 'Torres', rol: 'autor' }] },
        { isbn: '978-1234567898', titulo: 'Redes de Computadoras', subtitulo: 'Protocolos y arquitecturas', categoria: 'Informática', editorial: 'UTN Press', anioPublicacion: 2022, idioma: 'Español', personas: [{ nombre: 'Fernando', apellido: 'Morales', rol: 'autor' }, { nombre: 'Julián', apellido: 'Ibáñez', rol: 'compilador' }] },
        { isbn: '978-1234567899', titulo: 'Ingeniería de Software', categoria: 'Informática', editorial: 'UTN Press', anioPublicacion: 2021, idioma: 'Español', personas: [{ nombre: 'Silvia', apellido: 'Ramírez', rol: 'autor' }] },
        { isbn: '978-1234567900', titulo: 'Inteligencia Artificial', subtitulo: 'Fundamentos de Machine Learning', categoria: 'Informática', editorial: 'UTN Press', anioPublicacion: 2023, idioma: 'Español', personas: [{ nombre: 'Luis', apellido: 'Herrera', rol: 'autor' }] },
        { isbn: '978-1234567897', titulo: 'Física II', subtitulo: 'Electricidad y magnetismo', categoria: 'Física', editorial: 'UTN Press', anioPublicacion: 2020, idioma: 'Español', personas: [{ nombre: 'Carmen', apellido: 'Díaz', rol: 'autor' }] },
    ];

    const obrasCreadas = [];
    for (const obraData of obrasFicticias) {
        try {
            const obra = await createObra(obraData);
            obrasCreadas.push(obra);
            const cantidad = 2 + Math.floor(Math.random() * 3);
            for (let i = 0; i < cantidad; i++) {
                await createEjemplar({
                    tomoId: obra.tomos[0].id,
                    numeroInventario: `INV-${obra.id}-${i + 1}`,
                    ubicacion: `Estante ${String.fromCharCode(65 + (obra.id % 6))}-${(obra.id % 5) + 1}`
                });
            }
        } catch (error) {
            console.error('Error al insertar obra ficticia:', obraData.titulo, error.message);
        }
    }

    const sociosFicticios = [
        { nombre: 'Juan', apellido: 'Pérez', dni: '38111222', legajo: '34001', tipoSocio: 'alumno', email: 'juan.perez@utn.frlp.edu.ar', telefono: '221-4567890' },
        { nombre: 'María', apellido: 'González', dni: '38111223', legajo: '34002', tipoSocio: 'alumno', email: 'maria.gonzalez@utn.frlp.edu.ar', telefono: '221-4567891' },
        { nombre: 'Carlos', apellido: 'Rodríguez', dni: '38111224', legajo: '34003', tipoSocio: 'alumno', email: 'carlos.rodriguez@utn.frlp.edu.ar', telefono: '221-4567892' },
        { nombre: 'Ana', apellido: 'Martínez', dni: '30111225', legajo: null, tipoSocio: 'graduado', email: 'ana.martinez@utn.frlp.edu.ar', telefono: '221-4567893' },
        { nombre: 'Luis', apellido: 'Fernández', dni: '25111226', legajo: null, tipoSocio: 'docente', email: 'luis.fernandez@utn.frlp.edu.ar', telefono: '221-4567894' },
        { nombre: 'Laura', apellido: 'Sánchez', dni: '27111227', legajo: null, tipoSocio: 'no_docente', email: 'laura.sanchez@utn.frlp.edu.ar', telefono: '221-4567895' },
        { nombre: 'Roberto', apellido: 'Díaz', dni: '38111228', legajo: '34004', tipoSocio: 'alumno', email: 'roberto.diaz@utn.frlp.edu.ar', telefono: '221-4567896' },
        { nombre: 'Patricia', apellido: 'López', dni: '22111229', legajo: null, tipoSocio: 'docente', email: 'patricia.lopez@utn.frlp.edu.ar', telefono: '221-4567899' },
    ];

    const sociosCreados = [];
    for (const socioData of sociosFicticios) {
        try {
            sociosCreados.push(await createSocio(socioData));
        } catch (error) {
            console.error('Error al insertar socio ficticio:', socioData.nombre, error.message);
        }
    }

    let prestamosCreados = 0;
    const ejemplaresDisponibles = await getEjemplares({ estado: 'disponible' });
    for (let i = 0; i < Math.min(6, ejemplaresDisponibles.length, sociosCreados.length); i++) {
        try {
            await createPrestamo({ ejemplarId: ejemplaresDisponibles[i].id, socioId: sociosCreados[i % sociosCreados.length].id });
            prestamosCreados++;
        } catch (error) {
            console.error('Error al crear préstamo ficticio:', error.message);
        }
    }

    return {
        success: true,
        message: 'Datos ficticios insertados correctamente',
        obrasInsertadas: obrasCreadas.length,
        sociosInsertados: sociosCreados.length,
        prestamosInsertados: prestamosCreados
    };
}

const sql = require('mssql');

// Conexión exclusiva y separada para la base de datos del .bak de la facultad
const dbConfigAcademica = {
    user: process.env.SYSACAD_USER || '',
    password: process.env.SYSACAD_PASSWORD || '',
    server: process.env.SYSACAD_HOST || '',
    port: parseInt(process.env.SYSACAD_PORT || '1433', 10),
    database: process.env.SYSACAD_DB || '',
    connectionTimeout: 5000,
    requestTimeout: 5000,
    options: {
        encrypt: false,
        trustServerCertificate: true
    }
};

let poolAcademico = null;
let poolAcademicoPromise = null;

async function getPoolAcademico() {
    if (!dbConfigAcademica.server || !dbConfigAcademica.user || !dbConfigAcademica.password || !dbConfigAcademica.database) {
        throw new Error('Configuración de SysAcad (SYSACAD_*) incompleta en variables de entorno');
    }
    if (poolAcademico && poolAcademico.connected) {
        return poolAcademico;
    }
    if (!poolAcademicoPromise) {
        const poolInstance = new sql.ConnectionPool(dbConfigAcademica);
        poolInstance.on('error', (err) => {
            console.error('Error en pool de BD Académica:', err);
            if (poolAcademico === poolInstance) {
                poolAcademico = null;
            }
        });
        poolAcademicoPromise = poolInstance.connect()
            .then((connected) => {
                poolAcademico = connected;
                poolAcademicoPromise = null;
                return connected;
            })
            .catch((err) => {
                poolAcademico = null;
                poolAcademicoPromise = null;
                throw err;
            });
    }
    return poolAcademicoPromise;
}

async function testConexionAcademica() {
    try {
        const acadPool = await getPoolAcademico();
        const result = await acadPool.request().query('SELECT COUNT(*) as total FROM Persona');
        console.log('\nCantidad de filas en Persona:', result.recordset[0].total);
    } catch (err) {
        console.error('Error conectando a la BD Académica:', err);
    }
}

async function buscarPersonaEnSistemaAcademico(dni) {
    try {
        const acadPool = await getPoolAcademico();
        const result = await acadPool.request()
            .input('dni', sql.VarChar, String(dni))
            .query(`
                SELECT 
                    p.nombre AS NombreCompleto,
                    p.mail AS Email,
                    p.telefono AS Telefono,
                    a.legajo AS Legajo
                FROM 
                    dbo.Persona p
                LEFT JOIN 
                    dbo.alumno a ON p.numerodocu = a.numerodocu
                WHERE 
                    p.numerodocu = @dni
            `);

        if (result.recordset.length === 0) return null;

        const row = result.recordset[0];
        const nombreCompleto = row.NombreCompleto || '';

        let nombreFinal = nombreCompleto;
        let apellidoFinal = "";

        if (nombreCompleto.includes(',')) {
            const partes = nombreCompleto.split(',');
            apellidoFinal = partes[0].trim();
            nombreFinal = (partes[1] || '').trim();
        } else {
            const partes = nombreCompleto.trim().split(' ');
            apellidoFinal = partes.pop() || '';
            nombreFinal = partes.join(' ');
        }

        return {
            nombre: nombreFinal,
            apellido: apellidoFinal,
            email: row.Email || '',
            telefono: row.Telefono || '',
            legajo: row.Legajo || null,
            tipoSocio: row.Legajo ? 'alumno' : 'docente'
        };
    } catch (err) {
        console.error("Error al consultar la BD académica:", err);
        throw err;
    }
}

module.exports = {
    Validators, hashPassword, generateSalt, buscarPersonaEnSistemaAcademico,
    seedDefaultUsuario, createUsuario, getUsuarioById, login, getUsuarios, toggleEstadoUsuario,
    getPersonas,
    createObra, getObras, getObraById, updateObra, darDeBajaObra,
    createTomo, getTomosByObra,
    createEjemplar, getEjemplares, getEjemplarById, updateEjemplar,
    createSocio, getSocios, getSocioById, updateSocio, darDeBajaSocio,
    aplicarSancion, finalizarSancion, getSancionesBySocio, tieneSancionVigente,
    getCantidadSancionesPrevias, calcularSancionEscalonada,
    createPrestamo, getPrestamos, getPrestamoById, devolverLibro, renovarPrestamo, actualizarPrestamosVencidos,
    calcularFechaDevolucionPrevista,
    createReserva, getReservas, cancelarReserva, atenderReserva, actualizarReservasVencidas,
    registrarIngreso, registrarSalidaIngreso, getIngresos,
    subirDocumento, getDocumentos, getDocumentoById, darDeBajaDocumento,
    getAuditoria,
    getStats, getPrestamosPorMes, getObrasPorCategoria, getSociosPorMes,
    getObrasMasPrestadas, getSociosConMasPrestamos, getEstadisticasMensuales,
    getSociosConDeudasActivas, getDonadoresPorFecha,
    createDonacion, getDonaciones, getDonacionById, aprobarDonacion, rechazarDonacion,
    insertSampleData,
};