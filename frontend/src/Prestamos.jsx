import React, { useState, useEffect } from 'react';
import {
  Plus, Search, Filter, BookOpen, User, Calendar,
  CheckCircle, AlertTriangle, Clock, Eye, RefreshCw,
  Book, CheckCircle2, Menu, Bookmark, X, ArrowRight, ShieldAlert
} from 'lucide-react';
import './prestamos.css';
import Sidebar from './Sidebar.jsx';
import { useData } from './context/DataContext.jsx';
import { showAlert, showWarning, showError } from './utils/dialog.js';
import { isWithinDateRange } from './utils/dateFilter.js';
import { obtenerInfoHorarioVerano } from './utils/horarioVerano.js';

export default function Prestamos() {
  const {
    prestamos: prestamosRaw,
    obras: obrasRaw,
    socios: sociosRaw,
    reservas: reservasRaw,
    refreshPrestamos,
    refreshReservas,
    refreshSocios
  } = useData();

  const [vista, setVista] = useState('prestamos');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('todos');
  const [mostrarDevueltos, setMostrarDevueltos] = useState(false);
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [selectedPrestamo, setSelectedPrestamo] = useState(null);
  const [showDetails, setShowDetails] = useState(false);

  // Modal Devolver y Sancionar
  const [prestamoSancionar, setPrestamoSancionar] = useState(null);
  const [sancionMotivo, setSancionMotivo] = useState('');
  const [sancionDias, setSancionDias] = useState(7);
  const [sancionObs, setSancionObs] = useState('');
  const [sancionPrevias, setSancionPrevias] = useState(0);

  const [ejemplarSearch, setEjemplarSearch] = useState('');
  const [ejemplaresEncontrados, setEjemplaresEncontrados] = useState([]);
  const [showEjemplarResults, setShowEjemplarResults] = useState(false);
  const [selectedEjemplar, setSelectedEjemplar] = useState(null);

  const [socioSearch, setSocioSearch] = useState('');
  const [showSocioResults, setShowSocioResults] = useState(false);
  const [selectedSocioForm, setSelectedSocioForm] = useState(null);
  const [observaciones, setObservaciones] = useState('');

  const [showReservaForm, setShowReservaForm] = useState(false);
  const [obraSearch, setObraSearch] = useState('');
  const [showObraResults, setShowObraResults] = useState(false);
  const [selectedObraReserva, setSelectedObraReserva] = useState(null);
  const [socioReservaSearch, setSocioReservaSearch] = useState('');
  const [showSocioReservaResults, setShowSocioReservaResults] = useState(false);
  const [selectedSocioReserva, setSelectedSocioReserva] = useState(null);

  // Mapa rápido de socios por ID para detectar sancionados en tiempo real
  const sociosById = React.useMemo(() => {
    const map = {};
    (sociosRaw || []).forEach(s => { map[s.id] = s; });
    return map;
  }, [sociosRaw]);

  const isSocioSancionado = (socioId, socioEstadoFallback) => {
    const socio = sociosById[socioId];
    return (socio?.estado || socioEstadoFallback) === 'sancionado';
  };

  // En el buscador de Nuevo Préstamo mostramos activos y sancionados (para poder advertir en rojo si está sancionado)
  const sociosHabilitadosBusqueda = (sociosRaw || []).filter(s => s.estado === 'activo' || s.estado === 'sancionado');
  const sociosActivos = (sociosRaw || []).filter(s => s.estado === 'activo');
  const esEjemplarDeSala = selectedEjemplar?.tipoUbicacion === 'sala';

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowDetails(false);
        setShowForm(false);
        setShowReservaForm(false);
        setShowFilterDropdown(false);
        setPrestamoSancionar(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const buscar = async () => {
      if (!ejemplarSearch.trim() || !window.electronAPI) { setEjemplaresEncontrados([]); return; }
      try {
        const resultados = await window.electronAPI.getEjemplares({ estado: 'disponible', search: ejemplarSearch });
        setEjemplaresEncontrados(resultados || []);
      } catch (error) {
        console.error('Error al buscar ejemplares:', error);
      }
    };
    buscar();
  }, [ejemplarSearch]);

  useEffect(() => {
    if (!showForm) {
      setEjemplarSearch(''); setSocioSearch(''); setSelectedEjemplar(null); setSelectedSocioForm(null);
      setShowEjemplarResults(false); setShowSocioResults(false); setObservaciones('');
    }
  }, [showForm]);

  useEffect(() => {
    if (!showReservaForm) {
      setObraSearch(''); setSocioReservaSearch(''); setSelectedObraReserva(null); setSelectedSocioReserva(null);
      setShowObraResults(false); setShowSocioReservaResults(false);
    }
  }, [showReservaForm]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('.searchable-dropdown')) {
        setShowEjemplarResults(false); setShowSocioResults(false);
        setShowObraResults(false); setShowSocioReservaResults(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getEstadoColor = (estado) => {
    switch (estado) {
      case 'activo': return '#3b82f6';
      case 'vencido': return '#ef4444';
      case 'devuelto': return '#10b981';
      case 'pendiente': return '#f59e0b';
      case 'atendida': return '#10b981';
      case 'cancelada': return '#6b7280';
      default: return '#6b7280';
    }
  };

  const getEstadoIcon = (estado) => {
    switch (estado) {
      case 'activo': return <Clock size={16} />;
      case 'vencido': return <AlertTriangle size={16} />;
      case 'devuelto': return <CheckCircle size={16} />;
      case 'pendiente': return <Bookmark size={16} />;
      default: return <Clock size={16} />;
    }
  };

  const selectEjemplar = (ej) => {
    setSelectedEjemplar(ej);
    setEjemplarSearch(`${ej.obraTitulo} — Ej. ${ej.numeroInventario}`);
    setShowEjemplarResults(false);
  };

  const selectSocioForm = (socio) => {
    setSelectedSocioForm(socio);
    setSocioSearch(`${socio.nombre} ${socio.apellido} (DNI ${socio.dni})`);
    setShowSocioResults(false);
  };

  const filteredSociosForm = sociosHabilitadosBusqueda.filter(s =>
    `${s.nombre} ${s.apellido} ${s.dni} ${s.legajo || ''}`.toLowerCase().includes(socioSearch.toLowerCase())
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEjemplar || !selectedSocioForm) {
      await showWarning({ message: 'Faltan datos', detail: 'Elegí un ejemplar y un socio de la lista de resultados.' });
      return;
    }

    if (selectedSocioForm.estado === 'sancionado') {
      await showWarning({
        message: 'Socio sancionado',
        detail: `${selectedSocioForm.nombre} ${selectedSocioForm.apellido} posee una sanción vigente y no puede retirar material.`
      });
      return;
    }

    if (esEjemplarDeSala && !observaciones.trim()) {
      await showWarning({
        message: 'Este ejemplar es de Sala',
        detail: 'Los ejemplares de Sala no se prestan salvo excepción justificada. Indicá el motivo en Observaciones para continuar.'
      });
      return;
    }

    try {
      await window.electronAPI.createPrestamo({
        ejemplarId: selectedEjemplar.id,
        socioId: selectedSocioForm.id,
        observaciones: observaciones || null
      });
      refreshPrestamos();
      setShowForm(false);
    } catch (error) {
      console.error('Error al crear préstamo:', error);
      await showError({ message: 'Error al crear préstamo', detail: error.message });
    }
  };

  const handleDevolver = async (prestamoId) => {
    try {
      const resultado = await window.electronAPI.devolverLibro(prestamoId);
      refreshPrestamos();
      refreshReservas();
      if (resultado?.reservaAtendida) {
        await showAlert({
          message: 'Devolución registrada',
          detail: 'Este ejemplar tenía una reserva pendiente: quedó apartado (estado "Reservado") para ese socio, en vez de disponible para todos. Tiene 5 días para retirarlo.'
        });
      } else if (resultado?.conMora) {
        await showWarning({ message: 'Devolución con mora', detail: 'Este préstamo se devolvió fuera de término. Podés usar "Devolver y sancionar" si corresponde aplicar una sanción.' });
      }
    } catch (error) {
      console.error('Error al devolver libro:', error);
      await showError({ message: 'Error al devolver el ejemplar', detail: error.message });
    }
  };

  const abrirModalDevolverYSancionar = (prestamo) => {
    setPrestamoSancionar(prestamo);
    setSancionPrevias(sociosById[prestamo.socioId]?.cantidadSancionesPrevias ?? 0);
    setSancionMotivo(
      prestamo.estado === 'vencido'
        ? `Devolución fuera de término en préstamo #${prestamo.id} (${prestamo.obraTitulo || 'material bibliográfico'})`
        : `Incumplimiento en préstamo #${prestamo.id} (${prestamo.obraTitulo || 'material bibliográfico'})`
    );
    setSancionDias(7);
    setSancionObs('');
  };

  const handleConfirmarDevolverYSancionar = async (e) => {
    e.preventDefault();
    if (!prestamoSancionar) return;
    if (!sancionMotivo.trim()) {
      await showWarning({ message: 'Falta el motivo', detail: 'Ingresá el motivo de la sanción.' });
      return;
    }
    // diasBase: días de atraso. El backend aplica el escalonamiento automático
    // según las sanciones previas del socio (×1, ×5, 365 días, permanente).
    const diasBase = Math.max(1, parseInt(sancionDias, 10) || 7);

    try {
      const resultado = await window.electronAPI.devolverLibro(prestamoSancionar.id);
      await window.electronAPI.aplicarSancion({
        socioId: prestamoSancionar.socioId,
        motivo: sancionMotivo.trim(),
        diasBase,
        observaciones: sancionObs.trim() || null
      });

      refreshPrestamos();
      refreshReservas();
      if (typeof refreshSocios === 'function') refreshSocios();
      setPrestamoSancionar(null);

      const detalleSancion = escalaSancion.permanente
        ? 'se aplicó una SANCION PERMANENTE al socio'
        : `se aplicó una sanción vigente de ${escalaSancion.dias} día(s) al socio`;

      await showAlert({
        message: 'Devolución y sanción registradas',
        detail: resultado?.reservaAtendida
          ? `Se registró la devolución (ejemplar apartado para reserva pendiente) y ${detalleSancion}.`
          : `Se registró la devolución del ejemplar y ${detalleSancion}.`
      });
    } catch (error) {
      console.error('Error en devolver y sancionar:', error);
      await showError({ message: 'Error al procesar devolución y sanción', detail: error.message });
    }
  };

  const handleRenovar = async (prestamoId) => {
    try {
      await window.electronAPI.renovarPrestamo(prestamoId);
      refreshPrestamos();
    } catch (error) {
      console.error('Error al renovar préstamo:', error);
      await showError({ message: 'No se pudo renovar el préstamo', detail: error.message });
    }
  };

  const filteredObrasReserva = (obrasRaw || []).filter(o =>
    (o.ejemplaresDisponibles || 0) === 0 &&
    `${o.titulo} ${o.isbn || ''} ${o.autoresTexto || ''}`.toLowerCase().includes(obraSearch.toLowerCase())
  );

  const filteredSociosReserva = sociosActivos.filter(s =>
    `${s.nombre} ${s.apellido} ${s.dni}`.toLowerCase().includes(socioReservaSearch.toLowerCase())
  );

  const selectObraReserva = (obra) => {
    setSelectedObraReserva(obra);
    setObraSearch(obra.titulo);
    setShowObraResults(false);
  };

  const selectSocioReserva = (socio) => {
    setSelectedSocioReserva(socio);
    setSocioReservaSearch(`${socio.nombre} ${socio.apellido} (DNI ${socio.dni})`);
    setShowSocioReservaResults(false);
  };

  const handleSubmitReserva = async (e) => {
    e.preventDefault();
    if (!selectedObraReserva || !selectedSocioReserva) {
      await showWarning({ message: 'Faltan datos', detail: 'Elegí una obra y un socio de la lista de resultados.' });
      return;
    }
    try {
      await window.electronAPI.createReserva({ obraId: selectedObraReserva.id, socioId: selectedSocioReserva.id });
      refreshReservas();
      setShowReservaForm(false);
    } catch (error) {
      console.error('Error al crear reserva:', error);
      await showError({ message: 'No se pudo crear la reserva', detail: error.message });
    }
  };

  const handleCancelarReserva = async (id) => {
    try {
      await window.electronAPI.cancelarReserva(id);
      refreshReservas();
    } catch (error) {
      console.error('Error al cancelar reserva:', error);
      await showError({ message: 'No se pudo cancelar la reserva', detail: error.message });
    }
  };

  const handleEntregarReserva = async (reserva) => {
    try {
      await window.electronAPI.createPrestamo({ ejemplarId: reserva.ejemplarAsignadoId, socioId: reserva.socioId });
      refreshPrestamos();
      refreshReservas();
    } catch (error) {
      console.error('Error al entregar la reserva:', error);
      await showError({ message: 'No se pudo entregar el ejemplar reservado', detail: error.message });
    }
  };

  const filteredPrestamos = (prestamosRaw || []).filter(prestamo => {
    // Por defecto oculta los devueltos salvo que esté tildado el check o seleccionado el filtro 'devuelto'
    if (!mostrarDevueltos && filterStatus !== 'devuelto' && prestamo.estado === 'devuelto') {
      return false;
    }

    const matchesSearch = searchTerm === '' ||
      (prestamo.obraTitulo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (prestamo.autoresTexto || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (prestamo.numeroInventario || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (`${prestamo.socioNombre || ''} ${prestamo.socioApellido || ''} ${prestamo.socioDni || ''}`).toLowerCase().includes(searchTerm.toLowerCase());

    const matchesFilter = filterStatus === 'todos' || prestamo.estado === filterStatus;
    const matchesDate = isWithinDateRange(prestamo.fechaPrestamo, fechaDesde, fechaHasta);
    return matchesSearch && matchesFilter && matchesDate;
  });

  const stats = {
    total: (prestamosRaw || []).length,
    activos: (prestamosRaw || []).filter(p => p.estado === 'activo').length,
    vencidos: (prestamosRaw || []).filter(p => p.estado === 'vencido').length,
    devueltos: (prestamosRaw || []).filter(p => p.estado === 'devuelto').length
  };

  // Escalonamiento automático de sanciones (espejo del backend):
  // 1ª: diasBase × 1 · 2ª: ×5 · 3ª: 365 días (1 año) · 4ª o más: permanente
  const escalaSancion = React.useMemo(() => {
    const base = Math.max(1, parseInt(sancionDias, 10) || 7);
    const nivel = sancionPrevias + 1;
    if (nivel >= 4) return { nivel, permanente: true, dias: null, texto: `4ª sanción o superior (${sancionPrevias} previas): la sanción será PERMANENTE` };
    if (nivel === 3) return { nivel, permanente: false, dias: 365, texto: '3ª sanción (2 previas): 365 días (1 año)' };
    if (nivel === 2) return { nivel, permanente: false, dias: base * 5, texto: `2ª sanción (1 previa): ${base * 5} días (5 × ${base} días de atraso)` };
    return { nivel, permanente: false, dias: base, texto: `1ª sanción (0 previas): ${base} día(s) (días de atraso)` };
  }, [sancionPrevias, sancionDias]);

  // Aviso de Horario de Verano (receso diciembre – inicio de clases)
  const infoVerano = obtenerInfoHorarioVerano();

  const formatFecha = (fecha) => fecha ? new Date(fecha).toLocaleDateString('es-AR') : '—';

  return (
    <>
      <button className="mobile-menu-toggle" onClick={() => setIsSidebarOpen(true)} aria-label="Abrir menú de navegación">
        <Menu size={24} />
      </button>

      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <main className="prestamos-container">
        <header className="prestamos-header">
          <div className="header-content">
            <h1>Gestión de Préstamos</h1>
            <span className="header-separator">|</span>
            <p>Administrá préstamos, renovaciones, sanciones y reservas de ejemplares</p>
          </div>

          {vista === 'prestamos' ? (
            <button className="add-button" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>
              <Plus size={18} />Nuevo Préstamo
            </button>
          ) : (
            <button className="add-button" onClick={() => setShowReservaForm(!showReservaForm)} aria-expanded={showReservaForm}>
              <Plus size={18} />Nueva Reserva
            </button>
          )}
        </header>

        <nav className="vista-toggle" aria-label="Cambiar vista entre préstamos y reservas">
          <button className={vista === 'prestamos' ? 'active' : ''} onClick={() => setVista('prestamos')}>
            <BookOpen size={16} /> Préstamos
          </button>
          <button className={vista === 'reservas' ? 'active' : ''} onClick={() => setVista('reservas')}>
            <Bookmark size={16} /> Reservas {(reservasRaw || []).filter(r => r.estado === 'pendiente').length > 0 && (
              <span className="badge-count">{(reservasRaw || []).filter(r => r.estado === 'pendiente').length}</span>
            )}
          </button>
        </nav>

        {vista === 'prestamos' && (
          <>
            <section className="stats-grid" aria-label="Estadísticas de préstamos">
              <div className="stat-card">
                <div className="stat-icon"><BookOpen size={20} strokeWidth={1.5} /></div>
                <div className="stat-content"><h3>Total Préstamos</h3><p className="stat-value">{stats.total}</p></div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><Clock size={20} strokeWidth={1.5} /></div>
                <div className="stat-content"><h3>Activos</h3><p className="stat-value">{stats.activos}</p></div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><AlertTriangle size={20} strokeWidth={1.5} /></div>
                <div className="stat-content"><h3>Vencidos</h3><p className="stat-value">{stats.vencidos}</p></div>
              </div>
              <div className="stat-card">
                <div className="stat-icon"><CheckCircle2 size={20} strokeWidth={1.5} /></div>
                <div className="stat-content"><h3>Devueltos</h3><p className="stat-value">{stats.devueltos}</p></div>
              </div>
            </section>

            {showForm && (
              <section className="form-section" aria-labelledby="form-prestamo-title">
                <h3 id="form-prestamo-title">Nuevo Préstamo</h3>
                <p style={{ fontSize: '0.85rem', opacity: 0.7, marginTop: '-0.5rem' }}>
                  {infoVerano.enReceso
                    ? 'Rige el horario de verano: la devolución prevista es el 1 de marzo (no 14 días desde hoy).'
                    : 'La fecha de devolución se calcula automáticamente a 14 días desde hoy.'}
                </p>
                {infoVerano.enReceso && (
                  <div className="alerta-sala" role="alert" style={{ borderColor: '#f59e0b' }}>
                    <AlertTriangle size={16} color="#f59e0b" />
                    <span>
                      <strong>Horario de verano</strong> (receso diciembre – inicio de clases): los préstamos creados entre el 15 de diciembre y fines de febrero vencen el <strong>1 de marzo</strong>.
                    </span>
                  </div>
                )}
                {infoVerano.topadoDiciembre && (
                  <div className="alerta-sala" role="alert" style={{ borderColor: '#f59e0b' }}>
                    <AlertTriangle size={16} color="#f59e0b" />
                    <span>
                      A 14 días desde hoy se entraría en el receso de verano: la devolución prevista se topa al <strong>14 de diciembre</strong> (2ª semana de diciembre).
                    </span>
                  </div>
                )}
                <form onSubmit={handleSubmit} className="prestamo-form">
                  <div className="form-row">
                    <div className="form-group searchable-dropdown">
                      <label htmlFor="ejemplar-search">Ejemplar <span style={{ color: "#ef4444" }}>*</span></label>
                      <div className="search-wrapper">
                        <input
                          id="ejemplar-search"
                          type="text"
                          placeholder="Buscar por título, autor, ISBN o inventario..."
                          value={ejemplarSearch}
                          onChange={(e) => { setEjemplarSearch(e.target.value); setShowEjemplarResults(true); setSelectedEjemplar(null); }}
                          onFocus={() => setShowEjemplarResults(ejemplarSearch.length > 0)}
                          required
                        />
                        {showEjemplarResults && ejemplaresEncontrados.length > 0 && (
                          <div className="search-results" role="listbox">
                            {ejemplaresEncontrados.map(ej => (
                              <div key={ej.id} className="search-result-item" onClick={() => selectEjemplar(ej)} role="option">
                                <Book size={16} />
                                <div>
                                  <strong>
                                    {ej.obraTitulo}
                                    {ej.tipoUbicacion === 'sala' && <span className="badge-ubicacion badge-sala" style={{ marginLeft: '0.5rem' }}>Sala</span>}
                                  </strong>
                                  <span>
                                    {ej.autoresTexto ? `${ej.autoresTexto} · ` : ''}
                                    Ej. {ej.numeroInventario} {ej.tomoNumero && ej.tomoNumero !== 'Único' ? `· ${ej.tomoNumero}` : ''}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="form-group searchable-dropdown">
                      <label htmlFor="socio-search">Socio <span style={{ color: "#ef4444" }}>*</span></label>
                      <div className="search-wrapper">
                        <input
                          id="socio-search"
                          type="text" placeholder="Buscar por nombre, apellido o DNI..."
                          value={socioSearch}
                          onChange={(e) => { setSocioSearch(e.target.value); setShowSocioResults(true); setSelectedSocioForm(null); }}
                          onFocus={() => setShowSocioResults(socioSearch.length > 0)}
                          required
                        />
                        {showSocioResults && filteredSociosForm.length > 0 && (
                          <div className="search-results" role="listbox">
                            {filteredSociosForm.map(socio => {
                              const sancionado = socio.estado === 'sancionado';
                              return (
                                <div key={socio.id} className="search-result-item" onClick={() => selectSocioForm(socio)} role="option">
                                  {sancionado ? <ShieldAlert size={16} color="#ef4444" /> : <User size={16} />}
                                  <span style={sancionado ? { color: '#ef4444', fontWeight: 600 } : undefined}>
                                    {socio.nombre} {socio.apellido} — DNI {socio.dni} {sancionado ? '(SANCIONADO)' : ''}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {selectedSocioForm?.estado === 'sancionado' && (
                    <div className="alerta-sala" role="alert" style={{ borderColor: '#ef4444', color: '#fca5a5' }}>
                      <ShieldAlert size={16} color="#ef4444" />
                      <span>Este socio tiene una <strong>sanción vigente</strong> y no está habilitado para retirar préstamos.</span>
                    </div>
                  )}

                  {esEjemplarDeSala && (
                    <div className="alerta-sala" role="alert">
                      <AlertTriangle size={16} />
                      <span>Este ejemplar es de <strong>Sala</strong>. Para prestarlo como excepción, es obligatorio indicar el motivo abajo.</span>
                    </div>
                  )}

                  <div className="form-group">
                    <label htmlFor="observaciones">
                      Observaciones {esEjemplarDeSala && <span style={{ color: "#ef4444" }}>* (obligatorio: motivo de la excepción)</span>}
                    </label>
                    <textarea
                      id="observaciones" value={observaciones} onChange={(e) => setObservaciones(e.target.value)}
                      placeholder={esEjemplarDeSala ? 'Ej: préstamo autorizado al docente para preparar una clase' : 'Notas adicionales...'}
                      rows="3"
                      required={esEjemplarDeSala}
                    />
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="submit-button"><Plus size={18} />Crear Préstamo</button>
                    <button type="button" className="cancel-button" onClick={() => setShowForm(false)}>Cancelar</button>
                  </div>
                </form>
              </section>
            )}

            <div className="filters-section">
              <div className="search-box">
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Buscar por obra, autor, inventario o socio..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Buscar préstamos por obra, autor o socio"
                />
              </div>
              <div className="date-filters">
                <div className="date-filter-box">
                  <label htmlFor="prestamos-fecha-desde">Desde</label>
                  <input
                    id="prestamos-fecha-desde"
                    type="date"
                    value={fechaDesde}
                    onChange={(e) => setFechaDesde(e.target.value)}
                    aria-label="Filtrar préstamos desde fecha"
                  />
                </div>
                <div className="date-filter-box">
                  <label htmlFor="prestamos-fecha-hasta">Hasta</label>
                  <input
                    id="prestamos-fecha-hasta"
                    type="date"
                    value={fechaHasta}
                    onChange={(e) => setFechaHasta(e.target.value)}
                    aria-label="Filtrar préstamos hasta fecha"
                  />
                </div>
                {(fechaDesde || fechaHasta) && (
                  <button
                    type="button"
                    className="clear-dates-btn"
                    onClick={() => { setFechaDesde(''); setFechaHasta(''); }}
                  >
                    <X size={14} /> Limpiar fechas
                  </button>
                )}
              </div>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  userSelect: 'none',
                  padding: '0.45rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: mostrarDevueltos ? 'rgba(16, 185, 129, 0.14)' : 'rgba(255,255,255,0.03)'
                }}
              >
                <input
                  type="checkbox"
                  checked={mostrarDevueltos}
                  onChange={(e) => setMostrarDevueltos(e.target.checked)}
                />
                <span>Mostrar devueltos</span>
              </label>
              <div className="filter-box custom-dropdown">
                <Filter size={18} />
                <button
                  type="button"
                  className="dropdown-trigger"
                  onClick={() => setShowFilterDropdown(!showFilterDropdown)}
                  aria-expanded={showFilterDropdown}
                  aria-haspopup="listbox"
                  aria-label="Filtrar préstamos por estado"
                >
                  {filterStatus === 'todos' && (mostrarDevueltos ? 'Todos los estados' : 'Activos y vencidos')}
                  {filterStatus === 'activo' && 'Activos'}
                  {filterStatus === 'vencido' && 'Vencidos'}
                  {filterStatus === 'devuelto' && 'Devueltos'}
                  <span className="dropdown-arrow" aria-hidden="true">▼</span>
                </button>
                {showFilterDropdown && (
                  <div className="dropdown-menu" role="listbox">
                    {['todos', 'activo', 'vencido', 'devuelto'].map(f => (
                      <div
                        key={f}
                        className={`dropdown-item ${filterStatus === f ? 'active' : ''}`}
                        onClick={() => {
                          setFilterStatus(f);
                          if (f === 'devuelto') setMostrarDevueltos(true);
                          setShowFilterDropdown(false);
                        }}
                        role="option"
                      >
                        {f === 'todos' ? (mostrarDevueltos ? 'Todos los estados' : 'Activos y vencidos') : f.charAt(0).toUpperCase() + f.slice(1) + (f !== 'activo' ? '' : 's')}
                      </div>
                    ))}
                  </div>
                )}
                {showFilterDropdown && <div className="dropdown-backdrop" onClick={() => setShowFilterDropdown(false)} />}
              </div>
            </div>

            <section className="table-section">
              <div className="table-header">
                <h3>Lista de Préstamos</h3>
                <span className="count">{filteredPrestamos.length} préstamos</span>
              </div>
              <div className="table-container">
                <table className="prestamos-table">
                  <thead>
                    <tr>
                      <th scope="col">ID</th>
                      <th scope="col">Obra / Ejemplar</th>
                      <th scope="col">Socio</th>
                      <th scope="col">Préstamo</th>
                      <th scope="col">Vence</th>
                      <th scope="col">Devolución Real</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPrestamos.map(prestamo => {
                      const socioSancionado = isSocioSancionado(prestamo.socioId, prestamo.socioEstado);
                      return (
                        <tr key={prestamo.id}>
                          <td>#{prestamo.id}</td>
                          <td>
                            <div className="book-info">
                              <Book size={14} />
                              <div>
                                <div>
                                  <strong>{prestamo.obraTitulo || '[Ejemplar eliminado]'}</strong>{' '}
                                  {prestamo.numeroInventario ? `(${prestamo.numeroInventario})` : ''}
                                  {prestamo.tipoUbicacion === 'sala' && (
                                    <span className="badge-ubicacion badge-sala" style={{ marginLeft: '0.4rem' }}>Sala</span>
                                  )}
                                </div>
                                {prestamo.autoresTexto && (
                                  <div style={{ fontSize: '0.76rem', opacity: 0.7 }}>{prestamo.autoresTexto}</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="user-info" title={socioSancionado ? 'Este socio tiene una sanción vigente' : undefined}>
                              {socioSancionado ? <ShieldAlert size={14} color="#ef4444" /> : <User size={14} />}
                              <div>
                                <span style={socioSancionado ? { color: '#ef4444', fontWeight: 600 } : undefined}>
                                  {prestamo.socioNombre ? `${prestamo.socioNombre} ${prestamo.socioApellido}` : '[Socio eliminado]'}
                                </span>
                                {socioSancionado && (
                                  <span
                                    style={{
                                      marginLeft: '0.45rem',
                                      fontSize: '0.7rem',
                                      fontWeight: 700,
                                      padding: '0.1rem 0.4rem',
                                      borderRadius: '4px',
                                      backgroundColor: 'rgba(239, 68, 68, 0.18)',
                                      color: '#f87171',
                                      border: '1px solid rgba(239, 68, 68, 0.4)'
                                    }}
                                  >
                                    Sancionado
                                  </span>
                                )}
                                {prestamo.socioDni && (
                                  <div style={{ fontSize: '0.75rem', opacity: 0.65 }}>DNI {prestamo.socioDni}</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td><div className="date-info"><Calendar size={14} /><span>{formatFecha(prestamo.fechaPrestamo)}</span></div></td>
                          <td><div className="date-info"><Calendar size={14} /><span>{formatFecha(prestamo.fechaDevolucionPrevista)}</span></div></td>
                          <td>
                            <div className="date-info">
                              <Calendar size={14} />
                              <span>{prestamo.fechaDevolucionReal ? formatFecha(prestamo.fechaDevolucionReal) : 'Pendiente'}</span>
                            </div>
                          </td>
                          <td>
                            <span className="status-badge" style={{ backgroundColor: getEstadoColor(prestamo.estado) }}>
                              {getEstadoIcon(prestamo.estado)}{prestamo.estado}
                            </span>
                          </td>
                          <td>
                            <div className="actions">
                              <button
                                className="action-btn view"
                                onClick={() => { setSelectedPrestamo(prestamo); setShowDetails(true); }}
                                title="Ver detalles"
                                aria-label={`Ver detalles del préstamo #${prestamo.id}`}
                              >
                                <Eye size={14} />
                              </button>
                              {prestamo.estado === 'activo' && (
                                <button
                                  className="action-btn renovar"
                                  onClick={() => handleRenovar(prestamo.id)}
                                  title="Renovar 7 días"
                                  aria-label={`Renovar préstamo #${prestamo.id}`}
                                >
                                  <RefreshCw size={14} />
                                </button>
                              )}
                              {(prestamo.estado === 'activo' || prestamo.estado === 'vencido') && (
                                <>
                                  <button
                                    className="action-btn complete"
                                    onClick={() => handleDevolver(prestamo.id)}
                                    title="Marcar como devuelto"
                                    aria-label={`Marcar devolución del préstamo #${prestamo.id}`}
                                  >
                                    <CheckCircle size={14} />
                                  </button>
                                  <button
                                    className="action-btn delete"
                                    onClick={() => abrirModalDevolverYSancionar(prestamo)}
                                    title="Devolver y sancionar al socio"
                                    aria-label={`Devolver y sancionar préstamo #${prestamo.id}`}
                                  >
                                    <ShieldAlert size={14} />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {vista === 'reservas' && (
          <>
            {showReservaForm && (
              <section className="form-section" aria-labelledby="form-reserva-title">
                <h3 id="form-reserva-title">Nueva Reserva</h3>
                <form onSubmit={handleSubmitReserva} className="prestamo-form">
                  <div className="form-row">
                    <div className="form-group searchable-dropdown">
                      <label htmlFor="obra-reserva-search">Obra <span style={{ color: "#ef4444" }}>*</span></label>
                      <div className="search-wrapper">
                        <input
                          id="obra-reserva-search"
                          type="text" placeholder="Buscar obra sin stock por título, autor o ISBN..."
                          value={obraSearch}
                          onChange={(e) => { setObraSearch(e.target.value); setShowObraResults(true); setSelectedObraReserva(null); }}
                          onFocus={() => setShowObraResults(obraSearch.length > 0)}
                          required
                        />
                        {showObraResults && filteredObrasReserva.length > 0 && (
                          <div className="search-results" role="listbox">
                            {filteredObrasReserva.map(o => (
                              <div key={o.id} className="search-result-item" onClick={() => selectObraReserva(o)} role="option">
                                <Book size={16} />
                                <div>
                                  <strong>{o.titulo}</strong>
                                  <span>{o.autoresTexto ? `${o.autoresTexto} · ` : ''}{o.isbn}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="form-group searchable-dropdown">
                      <label htmlFor="socio-reserva-search">Socio <span style={{ color: "#ef4444" }}>*</span></label>
                      <div className="search-wrapper">
                        <input
                          id="socio-reserva-search"
                          type="text" placeholder="Buscar por nombre o DNI..."
                          value={socioReservaSearch}
                          onChange={(e) => { setSocioReservaSearch(e.target.value); setShowSocioReservaResults(true); setSelectedSocioReserva(null); }}
                          onFocus={() => setShowSocioReservaResults(socioReservaSearch.length > 0)}
                          required
                        />
                        {showSocioReservaResults && filteredSociosReserva.length > 0 && (
                          <div className="search-results" role="listbox">
                            {filteredSociosReserva.map(socio => (
                              <div key={socio.id} className="search-result-item" onClick={() => selectSocioReserva(socio)} role="option">
                                <User size={16} /><span>{socio.nombre} {socio.apellido} — DNI {socio.dni}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="form-actions">
                    <button type="submit" className="submit-button"><Plus size={18} />Registrar Reserva</button>
                    <button type="button" className="cancel-button" onClick={() => setShowReservaForm(false)}>Cancelar</button>
                  </div>
                </form>
              </section>
            )}
            <section className="table-section">
              <div className="table-header">
                <h3>Reservas</h3>
                <span className="count">{(reservasRaw || []).length} reservas</span>
              </div>
              <div className="table-container">
                <table className="prestamos-table">
                  <thead>
                    <tr>
                      <th scope="col">ID</th>
                      <th scope="col">Obra</th>
                      <th scope="col">Socio</th>
                      <th scope="col">Fecha</th>
                      <th scope="col">Límite de retiro</th>
                      <th scope="col">Estado</th>
                      <th scope="col">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(reservasRaw || []).map(reserva => (
                      <tr key={reserva.id}>
                        <td>#{reserva.id}</td>
                        <td><div className="book-info"><Book size={14} /><span>{reserva.obraTitulo}</span></div></td>
                        <td><div className="user-info"><User size={14} /><span>{reserva.socioNombre} {reserva.socioApellido}</span></div></td>
                        <td><div className="date-info"><Calendar size={14} /><span>{formatFecha(reserva.fechaReserva)}</span></div></td>
                        <td>
                          {reserva.estado === 'pendiente'
                            ? (reserva.ejemplarAsignadoId
                              ? <div className="date-info"><Calendar size={14} /><span>{reserva.fechaLimiteRetiro ? formatFecha(reserva.fechaLimiteRetiro) : '—'}</span></div>
                              : <span style={{ opacity: 0.7, fontSize: '0.85rem' }}>No vence (en espera)</span>)
                            : <span style={{ opacity: 0.7, fontSize: '0.85rem' }}>—</span>}
                        </td>
                        <td>
                          <span className="status-badge" style={{ backgroundColor: getEstadoColor(reserva.estado) }}>
                            {getEstadoIcon(reserva.estado)}{reserva.estado}
                            {reserva.estado === 'pendiente' && reserva.ejemplarAsignadoId ? ' (listo para retirar)' : ''}
                          </span>
                        </td>
                        <td>
                          <div className="actions">
                            {reserva.estado === 'pendiente' && reserva.ejemplarAsignadoId && (
                              <button className="action-btn complete" onClick={() => handleEntregarReserva(reserva)} title="Entregar ejemplar reservado" aria-label={`Entregar reserva #${reserva.id}`}><ArrowRight size={14} /></button>
                            )}
                            {reserva.estado === 'pendiente' && (
                              <button className="action-btn delete" onClick={() => handleCancelarReserva(reserva.id)} title="Cancelar reserva" aria-label={`Cancelar reserva #${reserva.id}`}><X size={14} /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {/* Modal Devolver y Sancionar */}
        {prestamoSancionar && (
          <div
            className="modal-overlay"
            onClick={() => setPrestamoSancionar(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-sancionar-title"
          >
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="modal-sancionar-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f87171' }}>
                  <ShieldAlert size={20} /> Devolver y Sancionar — Préstamo #{prestamoSancionar.id}
                </h3>
                <button className="close-button" onClick={() => setPrestamoSancionar(null)} aria-label="Cerrar modal">×</button>
              </div>
              <form onSubmit={handleConfirmarDevolverYSancionar} className="modal-body">
                <p style={{ fontSize: '0.88rem', opacity: 0.85, marginBottom: '1rem' }}>
                  Se registrará la devolución de <strong>{prestamoSancionar.obraTitulo}</strong> ({prestamoSancionar.numeroInventario}) y se aplicará una sanción al socio <strong>{prestamoSancionar.socioNombre} {prestamoSancionar.socioApellido}</strong>.
                </p>
                <div className="alerta-sala" role="status" style={{ marginBottom: '1rem', borderColor: escalaSancion.permanente ? '#ef4444' : '#f59e0b' }}>
                  <ShieldAlert size={16} />
                  <span>
                    El socio tiene <strong>{sancionPrevias}</strong> sanción/es previa/s. {escalaSancion.texto}.
                    {' '}Ingresá los días de atraso como base; la duración final se calcula automáticamente.
                  </span>
                </div>
                <div className="form-group">
                  <label htmlFor="sancion-dias">Días de atraso (base de la sanción) <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    id="sancion-dias"
                    type="number"
                    min="1"
                    max="365"
                    value={sancionDias}
                    onChange={(e) => setSancionDias(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="sancion-motivo">Motivo de la sanción <span style={{ color: '#ef4444' }}>*</span></label>
                  <input
                    id="sancion-motivo"
                    type="text"
                    value={sancionMotivo}
                    onChange={(e) => setSancionMotivo(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="sancion-obs">Observaciones adicionales</label>
                  <textarea
                    id="sancion-obs"
                    rows="2"
                    value={sancionObs}
                    onChange={(e) => setSancionObs(e.target.value)}
                    placeholder="Detalle opcional sobre el estado del libro o días de demora..."
                  />
                </div>
                <div className="form-actions" style={{ marginTop: '1rem' }}>
                  <button type="submit" className="submit-button" style={{ backgroundColor: '#dc2626' }}>
                    <ShieldAlert size={16} /> Confirmar devolución y sanción
                  </button>
                  <button type="button" className="cancel-button" onClick={() => setPrestamoSancionar(null)}>
                    Cancelar
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Modal de detalles */}
        {showDetails && selectedPrestamo && (
          <div
            className="modal-overlay"
            onClick={() => setShowDetails(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-details-title"
          >
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="modal-details-title">Detalles del Préstamo #{selectedPrestamo.id}</h3>
                <button className="close-button" onClick={() => setShowDetails(false)} aria-label="Cerrar modal">×</button>
              </div>
              <div className="modal-body">
                <div className="detail-row"><span className="label">Obra:</span><span className="value">{selectedPrestamo.obraTitulo || '[Ejemplar eliminado]'}</span></div>
                {selectedPrestamo.autoresTexto && (
                  <div className="detail-row"><span className="label">Autor/es:</span><span className="value">{selectedPrestamo.autoresTexto}</span></div>
                )}
                <div className="detail-row"><span className="label">Ejemplar:</span><span className="value">{selectedPrestamo.numeroInventario || '—'}</span></div>
                <div className="detail-row">
                  <span className="label">Socio:</span>
                  <span className="value" style={isSocioSancionado(selectedPrestamo.socioId, selectedPrestamo.socioEstado) ? { color: '#ef4444', fontWeight: 600 } : undefined}>
                    {selectedPrestamo.socioNombre ? `${selectedPrestamo.socioNombre} ${selectedPrestamo.socioApellido}` : '[Socio eliminado]'}
                    {isSocioSancionado(selectedPrestamo.socioId, selectedPrestamo.socioEstado) ? ' (SANCIONADO)' : ''}
                  </span>
                </div>
                <div className="detail-row"><span className="label">Fecha de Préstamo:</span><span className="value">{formatFecha(selectedPrestamo.fechaPrestamo)}</span></div>
                <div className="detail-row"><span className="label">Fecha de Devolución Prevista:</span><span className="value">{formatFecha(selectedPrestamo.fechaDevolucionPrevista)}</span></div>
                <div className="detail-row"><span className="label">Fecha de Devolución Real:</span><span className="value">{selectedPrestamo.fechaDevolucionReal ? formatFecha(selectedPrestamo.fechaDevolucionReal) : 'Pendiente'}</span></div>
                <div className="detail-row">
                  <span className="label">Estado:</span>
                  <span className="value status-badge" style={{ backgroundColor: getEstadoColor(selectedPrestamo.estado) }}>{selectedPrestamo.estado}</span>
                </div>
                {selectedPrestamo.observaciones && (
                  <div className="detail-row"><span className="label">Observaciones:</span><span className="value">{selectedPrestamo.observaciones}</span></div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
