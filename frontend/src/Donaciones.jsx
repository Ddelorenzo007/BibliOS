import React, { useState, useEffect, useCallback } from 'react';
import {
  Menu, Plus, Search, Gift, CheckCircle, Clock, XCircle, BookOpen,
  User, Tag
} from 'lucide-react';
import './Gestion.css';
import Sidebar from './Sidebar.jsx';
import { useData } from './context/DataContext.jsx';
import { showAlert, showError } from './utils/dialog.js';

const DONACION_FORM_VACIO = {
  titulo: '', autores: '', editorial: '', tomo: 'Único',
  valorLibro: '', cantidad: 1,
  donanteNombre: '', donanteDni: '', donanteContacto: '', observaciones: ''
};

const ESTADOS_DONACION = [
  { value: '', label: 'Todas' },
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'aprobada', label: 'Aprobada' },
  { value: 'rechazada', label: 'Rechazada' },
];

const colorEstado = (estado) =>
  estado === 'aprobada' ? '#10b981' : estado === 'rechazada' ? '#ef4444' : '#f59e0b';

const formatearDinero = (valor) => {
  if (valor === null || valor === undefined || valor === '') return '—';
  const n = Number(valor);
  if (Number.isNaN(n)) return '—';
  return `$ ${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatFecha = (fecha) => fecha ? new Date(fecha).toLocaleDateString('es-AR') : '—';

export default function Donaciones() {
  const { refreshObras } = useData();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [donaciones, setDonaciones] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState(DONACION_FORM_VACIO);
  const [submitting, setSubmitting] = useState(false);

  // Filtros de la tabla
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroEstado, setFiltroEstado] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');

  // Modal de aprobación ("Aprobar e incorporar al catálogo")
  const [donacionAAprobar, setDonacionAAprobar] = useState(null);
  const [aprobarFormData, setAprobarFormData] = useState({ categoria: '', prefijoInventario: '', isbn: '' });
  const [aprobarSubmitting, setAprobarSubmitting] = useState(false);

  const cargarDonaciones = useCallback(async () => {
    if (!window.electronAPI) return;
    setLoading(true);
    try {
      const data = await window.electronAPI.getDonaciones({
        search: searchTerm.trim(),
        estado: filtroEstado,
        fechaDesde,
        fechaHasta,
      });
      setDonaciones(data || []);
    } catch (error) {
      console.error('Error al cargar donaciones:', error);
      showError('No se pudieron cargar las donaciones', error.message);
    } finally {
      setLoading(false);
    }
  }, [searchTerm, filtroEstado, fechaDesde, fechaHasta]);

  useEffect(() => { cargarDonaciones(); }, [cargarDonaciones]);

  // Tarjetas de resumen (sobre el listado actual)
  const stats = {
    total: donaciones.length,
    pendientes: donaciones.filter(d => d.estado === 'pendiente').length,
    aprobadas: donaciones.filter(d => d.estado === 'aprobada').length,
    ejemplares: donaciones.reduce((acc, d) => acc + (d.cantidad || 0), 0),
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await window.electronAPI.createDonacion({
        ...formData,
        cantidad: parseInt(formData.cantidad, 10) || 1,
        valorLibro: formData.valorLibro === '' ? null : Number(formData.valorLibro),
      });
      setFormData(DONACION_FORM_VACIO);
      setShowForm(false);
      await cargarDonaciones();
      await showAlert('Donación registrada correctamente. Queda pendiente de aprobación.');
    } catch (error) {
      showError('No se pudo registrar la donación', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const abrirModalAprobar = (donacion) => {
    setDonacionAAprobar(donacion);
    setAprobarFormData({
      categoria: '',
      prefijoInventario: `DON-${donacion.id}`,
      isbn: '',
    });
  };

  const confirmarAprobacion = async () => {
    if (!donacionAAprobar || aprobarSubmitting) return;
    setAprobarSubmitting(true);
    try {
      const resultado = await window.electronAPI.aprobarDonacion(donacionAAprobar.id, {
        categoria: aprobarFormData.categoria.trim(),
        prefijoInventario: aprobarFormData.prefijoInventario.trim(),
        isbn: aprobarFormData.isbn.trim(),
      });
      setDonacionAAprobar(null);
      await cargarDonaciones();
      // Refresca el catálogo global para que Obras.jsx (y el Dashboard) vean
      // los nuevos ejemplares sin necesidad de recargar la página.
      refreshObras();
      await showAlert(
        'Donación aprobada e incorporada al catálogo.',
        resultado?.obraReutilizada
          ? `Se reutilizó la obra existente (#${resultado.obraId}); ${resultado.ejemplaresCreados} ejemplar/es quedaron disponibles en el depósito.`
          : `Se creó la obra (#${resultado.obraId}); ${resultado.ejemplaresCreados} ejemplar/es quedaron disponibles en el depósito.`
      );
    } catch (error) {
      showError('No se pudo aprobar la donación', error.message);
    } finally {
      setAprobarSubmitting(false);
    }
  };

  const handleRechazar = async (donacion) => {
    const motivo = window.prompt(`Motivo del rechazo de la donación "${donacion.titulo}":`);
    if (motivo === null) return;
    if (!motivo.trim()) {
      showError('El rechazo requiere un motivo');
      return;
    }
    try {
      await window.electronAPI.rechazarDonacion(donacion.id, motivo.trim());
      await cargarDonaciones();
    } catch (error) {
      showError('No se pudo rechazar la donación', error.message);
    }
  };

  const limpiarFechas = () => { setFechaDesde(''); setFechaHasta(''); };

  return (
    <>
      <button className="mobile-menu-toggle" onClick={() => setIsSidebarOpen(true)} aria-label="Abrir menú">
        <Menu size={24} />
      </button>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <div className="gestion-container">
        <div className="gestion-header">
          <div className="header-content">
            <h1>Donaciones</h1>
            <span className="header-separator">|</span>
            <p>Registro de donaciones y su aprobación hacia el catálogo prestable</p>
          </div>
          <button className="add-button" onClick={() => setShowForm(!showForm)}>
            <Plus size={18} /> {showForm ? 'Cerrar formulario' : 'Nueva Donación'}
          </button>
        </div>

        <section className="stats-grid" aria-label="Resumen de donaciones">
          <div className="stat-card">
            <div className="stat-icon"><Gift size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Total Donaciones</h3><p className="stat-value">{stats.total}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><Clock size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Pendientes de Aprobación</h3><p className="stat-value">{stats.pendientes}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><CheckCircle size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Aprobadas</h3><p className="stat-value">{stats.aprobadas}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><BookOpen size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Total Ejemplares Donados</h3><p className="stat-value">{stats.ejemplares}</p></div>
          </div>
        </section>

        {showForm && (
          <section className="form-section" aria-labelledby="form-donacion-title">
            <h3 id="form-donacion-title"><Gift size={20} /> Nueva Donación</h3>
            <form onSubmit={handleSubmit} className="prestamo-form">
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="don-titulo">Título <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="text" id="don-titulo" name="titulo" value={formData.titulo} onChange={handleInputChange} required placeholder="Ej: Física General" />
                </div>
                <div className="form-group">
                  <label htmlFor="don-autores">Autor(es) <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="text" id="don-autores" name="autores" value={formData.autores} onChange={handleInputChange} required placeholder="Separados por coma o punto y coma" />
                </div>
                <div className="form-group">
                  <label htmlFor="don-editorial">Editorial</label>
                  <input type="text" id="don-editorial" name="editorial" value={formData.editorial} onChange={handleInputChange} placeholder="Ej: CEPA" />
                </div>
                <div className="form-group">
                  <label htmlFor="don-tomo">Tomo</label>
                  <input type="text" id="don-tomo" name="tomo" value={formData.tomo} onChange={handleInputChange} placeholder="Único" />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="don-valor">Valor del libro ($)</label>
                  <input type="number" id="don-valor" name="valorLibro" value={formData.valorLibro} onChange={handleInputChange} min="0" step="0.01" placeholder="Valor estimado" />
                </div>
                <div className="form-group">
                  <label htmlFor="don-cantidad">Cantidad de libros <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="number" id="don-cantidad" name="cantidad" value={formData.cantidad} onChange={handleInputChange} min="1" step="1" required />
                </div>
                <div className="form-group">
                  <label htmlFor="don-donante">Nombre del donante <span style={{ color: '#ef4444' }}>*</span></label>
                  <input type="text" id="don-donante" name="donanteNombre" value={formData.donanteNombre} onChange={handleInputChange} required placeholder="Nombre y apellido" />
                </div>
                <div className="form-group">
                  <label htmlFor="don-dni">DNI del donante</label>
                  <input type="text" id="don-dni" name="donanteDni" value={formData.donanteDni} onChange={handleInputChange} placeholder="Ej: 38123456" />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="don-contacto">Contacto / Email</label>
                  <input type="text" id="don-contacto" name="donanteContacto" value={formData.donanteContacto} onChange={handleInputChange} placeholder="Teléfono o email de contacto" />
                </div>
                <div className="form-group" style={{ gridColumn: 'span 3' }}>
                  <label htmlFor="don-observaciones">Observaciones</label>
                  <input type="text" id="don-observaciones" name="observaciones" value={formData.observaciones} onChange={handleInputChange} placeholder="Estado de los libros, condiciones, aclaraciones..." />
                </div>
              </div>

              <div className="form-actions">
                <button type="submit" className="submit-button" disabled={submitting}>
                  <Plus size={16} /> {submitting ? 'Registrando...' : 'Registrar Donación'}
                </button>
                <button type="button" className="cancel-button" onClick={() => { setShowForm(false); setFormData(DONACION_FORM_VACIO); }}>Cancelar</button>
              </div>
            </form>
          </section>
        )}

        <div className="filters-section">
          <div className="search-box">
            <Search size={16} />
            <input
              type="text"
              placeholder="Buscar por título, autor o donante..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Buscar donaciones"
            />
          </div>
          <div className="filter-box">
            <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} aria-label="Filtrar por estado">
              {ESTADOS_DONACION.map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
            </select>
          </div>
          <div className="date-filters">
            <div className="date-filter-box">
              <label htmlFor="don-desde">Desde</label>
              <input type="date" id="don-desde" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} />
            </div>
            <div className="date-filter-box">
              <label htmlFor="don-hasta">Hasta</label>
              <input type="date" id="don-hasta" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)} />
            </div>
            {(fechaDesde || fechaHasta) && (
              <button type="button" className="clear-dates-btn" onClick={limpiarFechas}>Limpiar fechas</button>
            )}
          </div>
        </div>

        <section className="table-section">
          <div className="table-header">
            <h3>Donaciones registradas</h3>
            <span className="count">{donaciones.length} {donaciones.length === 1 ? 'donación' : 'donaciones'}</span>
          </div>
          <div className="table-container">
            <table className="gestion-table">
              <thead>
                <tr>
                  <th>Libro</th>
                  <th>Donante</th>
                  <th>Fecha</th>
                  <th>Tomo</th>
                  <th>Cantidad</th>
                  <th>Valor unitario</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {donaciones.map(d => (
                  <tr key={d.id}>
                    <td>
                      <div className="book-info">
                        <BookOpen size={14} />
                        <div>
                          <strong>{d.titulo}</strong>
                          <div style={{ fontSize: '0.8rem', opacity: 0.75 }}>{d.autores}</div>
                          {d.editorial && <div style={{ fontSize: '0.78rem', opacity: 0.6 }}>{d.editorial}</div>}
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="user-info">
                        <User size={14} />
                        <div>
                          <span>{d.donanteNombre}</span>
                          {d.donanteDni && <div style={{ fontSize: '0.78rem', opacity: 0.6 }}>DNI: {d.donanteDni}</div>}
                          {d.donanteContacto && <div style={{ fontSize: '0.78rem', opacity: 0.6 }}>{d.donanteContacto}</div>}
                        </div>
                      </div>
                    </td>
                    <td>{formatFecha(d.fechaDonacion)}</td>
                    <td>{d.tomo || 'Único'}</td>
                    <td><strong>{d.cantidad}</strong></td>
                    <td>{formatearDinero(d.valorLibro)}</td>
                    <td>
                      <span className="status-badge" style={{ backgroundColor: colorEstado(d.estado) }}>
                        {d.estado === 'pendiente' ? <Clock size={12} /> : d.estado === 'aprobada' ? <CheckCircle size={12} /> : <XCircle size={12} />}
                        {d.estado}
                      </span>
                    </td>
                    <td>
                      <div className="actions">
                        {d.estado === 'pendiente' ? (
                          <>
                            <button
                              type="button"
                              className="action-btn complete"
                              title="Aprobar e incorporar al catálogo"
                              aria-label={`Aprobar donación ${d.titulo}`}
                              onClick={() => abrirModalAprobar(d)}
                              style={{ color: '#10b981', fontWeight: 700, fontSize: '0.8rem', gap: '0.25rem', padding: '0.4rem 0.6rem', border: '1px solid #10b981' }}
                            >
                              <CheckCircle size={14} /> Aprobar
                            </button>
                            <button
                              type="button"
                              className="action-btn delete"
                              title="Rechazar donación"
                              aria-label={`Rechazar donación ${d.titulo}`}
                              onClick={() => handleRechazar(d)}
                            >
                              <XCircle size={14} />
                            </button>
                          </>
                        ) : (
                          <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>
                            {d.estado === 'aprobada' && d.fechaAprobacion ? `Aprobada el ${formatFecha(d.fechaAprobacion)}` : 'Sin acción'}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {donaciones.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ opacity: 0.7, textAlign: 'center', padding: '1.5rem' }}>
                      {loading ? 'Cargando...' : 'No hay donaciones que coincidan con los filtros.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Modal de confirmación: aprobar e incorporar al catálogo */}
        {donacionAAprobar && (
          <div
            className="modal-overlay"
            onClick={() => !aprobarSubmitting && setDonacionAAprobar(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="aprobar-donacion-title"
          >
            <div className="modal-content confirm-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: '560px' }}>
              <div className="modal-header">
                <h3 id="aprobar-donacion-title">Aprobar e incorporar al catálogo</h3>
                <button className="close-button" onClick={() => setDonacionAAprobar(null)} aria-label="Cerrar modal" disabled={aprobarSubmitting}>×</button>
              </div>
              <div className="modal-body">
                <div className="confirm-message">
                  <Gift size={24} color="#10b981" />
                  <p>
                    Se incorporarán <strong>{donacionAAprobar.cantidad}</strong> ejemplar/es de
                    {' '}<strong>"{donacionAAprobar.titulo}"</strong> ({donacionAAprobar.autores})
                    {' '}al catálogo como <strong>Disponibles</strong> en depósito, listos para prestar.
                  </p>
                  <p className="confirm-warning">
                    Si ya existe una obra con el mismo título, se reutilizará (buscando o creando el tomo "{donacionAAprobar.tomo || 'Único'}"); en caso contrario se creará una obra nueva.
                  </p>
                </div>
                <div className="form-group" style={{ marginTop: '0.75rem', textAlign: 'left' }}>
                  <label htmlFor="aprobar-categoria"><Tag size={14} /> Categoría</label>
                  <input
                    type="text"
                    id="aprobar-categoria"
                    value={aprobarFormData.categoria}
                    onChange={e => setAprobarFormData(prev => ({ ...prev, categoria: e.target.value }))}
                    placeholder="Si se crea una obra nueva. Por defecto: Donación"
                    disabled={aprobarSubmitting}
                  />
                </div>
                <div className="form-group" style={{ marginTop: '0.75rem', textAlign: 'left' }}>
                  <label htmlFor="aprobar-prefijo">Prefijo de N° de Inventario</label>
                  <input
                    type="text"
                    id="aprobar-prefijo"
                    value={aprobarFormData.prefijoInventario}
                    onChange={e => setAprobarFormData(prev => ({ ...prev, prefijoInventario: e.target.value }))}
                    placeholder={`DON-${donacionAAprobar.id}`}
                    disabled={aprobarSubmitting}
                  />
                </div>
                <div className="form-group" style={{ marginTop: '0.75rem', textAlign: 'left' }}>
                  <label htmlFor="aprobar-isbn">ISBN (opcional, solo para obra nueva)</label>
                  <input
                    type="text"
                    id="aprobar-isbn"
                    value={aprobarFormData.isbn}
                    onChange={e => setAprobarFormData(prev => ({ ...prev, isbn: e.target.value }))}
                    placeholder="Ej: 978-84-..."
                    disabled={aprobarSubmitting}
                  />
                </div>
                <div className="confirm-actions">
                  <button className="confirm-btn cancel" onClick={() => setDonacionAAprobar(null)} disabled={aprobarSubmitting}>Cancelar</button>
                  <button className="confirm-btn delete" onClick={confirmarAprobacion} disabled={aprobarSubmitting} style={{ backgroundColor: '#10b981' }}>
                    <CheckCircle size={16} /> {aprobarSubmitting ? 'Aprobando...' : 'Aprobar donación'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}