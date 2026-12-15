const express = require('express');
const router = express.Router();
const db = require('../db/queries');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { wrap } = require('./helpers');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// 1. CONFIGURACIÓN DE MULTER
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        // Guarda los archivos en server/uploads/
        const uploadDir = path.join(__dirname, '../uploads');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: function (req, file, cb) {
        // Genera un nombre único: fecha + número aleatorio + extensión original
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});
const upload = multer({ storage: storage });

router.use(requireAuth);

// ----- Ingresos a sala -----
router.post('/ingresos', wrap(async (req, res) => {
    res.json(await db.registrarIngreso(req.body));
}));
router.get('/ingresos', wrap(async (req, res) => {
    res.json(await db.getIngresos(req.query));
}));
router.post('/ingresos/:id/salida', wrap(async (req, res) => {
    const ingresoId = Number(req.params.id);
    if (!Number.isInteger(ingresoId) || ingresoId <= 0) {
        return res.status(400).json({ error: 'ID de ingreso inválido' });
    }
    res.json({ success: await db.registrarSalidaIngreso(ingresoId, req.usuario.id) });
}));

// ----- Documentación institucional -----

// 2. MODIFICAMOS LA RUTA PARA USAR MULTER: upload.single('archivo')
router.post('/documentos', upload.single('archivo'), wrap(async (req, res) => {
    if (!req.file) {
        throw new Error('No se recibió ningún archivo físico');
    }

    // Armamos el objeto con los datos de texto (req.body) y la nueva ruta del archivo guardado
    const docData = {
        nombre: req.body.nombre,
        categoria: req.body.categoria,
        tipo: req.body.tipo,
        descripcion: req.body.descripcion,
        rutaArchivo: `/uploads/${req.file.filename}`, // Guardamos una ruta relativa útil para la web
        usuarioId: req.usuario.id
    };

    res.json(await db.subirDocumento(docData));
}));
router.get('/documentos', wrap(async (req, res) => {
    res.json(await db.getDocumentos(req.query));
}));
router.get('/documentos/:id/archivo', wrap(async (req, res) => {
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId) || docId <= 0) {
        return res.status(400).json({ error: 'ID de documento inválido' });
    }

    const doc = await db.getDocumentoById(docId);
    if (!doc || doc.estado === 'inactivo') {
        return res.status(404).json({ error: 'Documento no encontrado' });
    }

    const uploadDir = path.resolve(__dirname, '../uploads');
    const relativeArchivo = String(doc.rutaArchivo || '').replace(/^[/\\]+uploads[/\\]+/i, '');
    const filePath = path.resolve(uploadDir, relativeArchivo);

    if (!relativeArchivo || !filePath.startsWith(uploadDir + path.sep)) {
        return res.status(400).json({ error: 'Ruta de archivo inválida' });
    }

    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'El archivo físico no existe en el servidor' });
    }

    res.sendFile(filePath);
}));
router.post('/documentos/:id/baja', wrap(async (req, res) => {
    res.json({ success: await db.darDeBajaDocumento(req.params.id, req.usuario.id) });
}));

// ----- Donaciones (Bloque 4) -----
router.get('/donaciones', wrap(async (req, res) => {
    res.json(await db.getDonaciones(req.query));
}));
router.post('/donaciones', wrap(async (req, res) => {
    res.json(await db.createDonacion({ ...req.body, usuarioId: req.usuario.id }));
}));
router.post('/donaciones/:id/aprobar', wrap(async (req, res) => {
    const donacionId = Number(req.params.id);
    if (!Number.isInteger(donacionId) || donacionId <= 0) {
        return res.status(400).json({ error: 'ID de donación inválido' });
    }
    res.json(await db.aprobarDonacion(donacionId, req.body || {}, req.usuario.id));
}));
router.post('/donaciones/:id/rechazar', wrap(async (req, res) => {
    const donacionId = Number(req.params.id);
    if (!Number.isInteger(donacionId) || donacionId <= 0) {
        return res.status(400).json({ error: 'ID de donación inválido' });
    }
    res.json({ success: await db.rechazarDonacion(donacionId, req.body?.motivo, req.usuario.id) });
}));

// ----- Auditoría (solo administradores) -----
router.get('/auditoria', requireAdmin, wrap(async (req, res) => {
    res.json(await db.getAuditoria(req.query));
}));

// ----- Usuarios (solo administradores) -----
router.get('/usuarios', requireAdmin, wrap(async (req, res) => {
    res.json(await db.getUsuarios(req.query));
}));
router.post('/usuarios', requireAdmin, wrap(async (req, res) => {
    res.json(await db.createUsuario({ ...req.body, usuarioCreadorId: req.usuario.id }));
}));
router.post('/usuarios/:id/estado', requireAdmin, wrap(async (req, res) => {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ error: 'ID de usuario inválido' });
    }
    res.json({ success: await db.toggleEstadoUsuario(userId, req.body.nuevoEstado, req.usuario.id) });
}));

// ----- Estadísticas y Reportes -----
router.get('/stats', wrap(async (req, res) => {
    res.json(await db.getStats());
}));
router.get('/reportes/prestamos-por-mes', wrap(async (req, res) => {
    res.json(await db.getPrestamosPorMes(req.query.meses ? parseInt(req.query.meses) : 6));
}));
router.get('/reportes/obras-por-categoria', wrap(async (req, res) => {
    res.json(await db.getObrasPorCategoria());
}));
router.get('/reportes/socios-por-mes', wrap(async (req, res) => {
    res.json(await db.getSociosPorMes(req.query.meses ? parseInt(req.query.meses) : 6));
}));
router.get('/reportes/obras-mas-prestadas', wrap(async (req, res) => {
    res.json(await db.getObrasMasPrestadas(req.query.limit ? parseInt(req.query.limit) : 10));
}));
router.get('/reportes/socios-mas-prestamos', wrap(async (req, res) => {
    res.json(await db.getSociosConMasPrestamos(req.query.limit ? parseInt(req.query.limit) : 10));
}));
router.get('/reportes/estadisticas-mensuales', wrap(async (req, res) => {
    res.json(await db.getEstadisticasMensuales(req.query.meses ? parseInt(req.query.meses) : 6));
}));
router.get('/reportes/socios-deudas-activas', wrap(async (req, res) => {
    res.json(await db.getSociosConDeudasActivas());
}));
router.get('/reportes/donadores', wrap(async (req, res) => {
    res.json(await db.getDonadoresPorFecha(req.query));
}));

// ----- Datos ficticios de demostración (solo administradores) -----
router.post('/seed-demo', requireAdmin, wrap(async (req, res) => {
    res.json(await db.insertSampleData());
}));

module.exports = router;