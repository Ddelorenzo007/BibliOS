import React, { useState, useEffect } from 'react';
import { LogIn, User, UserX, Calendar, Menu, Users, X, Search, LogOut } from 'lucide-react';
import './Gestion.css';
import Sidebar from './Sidebar.jsx';
import { useData } from './context/DataContext.jsx';
import { showWarning, showError } from './utils/dialog.js';
import { isWithinDateRange } from './utils/dateFilter.js';

const ESPECIALIDADES = [
  'Ingeniería en Sistemas',
  'Ingeniería Eléctrica',
  'Ingeniería Mecánica',
  'Ingeniería Civil',
  'Ingeniería Química',
  'Ingeniería Industrial',
  'Otra',
];

export default function Ingresos() {
  const { socios: sociosRaw } = useData();
  const [ingresos, setIngresos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Formulario de nuevo ingreso
  const [modoIngreso, setModoIngreso] = useState('socio'); // 'socio' | 'visitante'
  const [socioSearch, setSocioSearch] = useState('');
  const [showSocioResults, setShowSocioResults] = useState(false);
  const [selectedSocio, setSelectedSocio] = useState(null);
  const [nombreVisitante, setNombreVisitante] = useState('');
  const [dniVisitante, setDniVisitante] = useState('');
  const [tipoSala, setTipoSala] = useState('silenciosa');
  const [especialidad, setEspecialidad] = useState('');
  const [observaciones, setObservaciones] = useState('');

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroSala, setFiltroSala] = useState('todas'); // todas | parlante | silenciosa
  const [filtroCondicion, setFiltroCondicion] = useState('todos'); // todos | socios | nosocios
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');

  const socios = (sociosRaw || []).filter(s => s.estado === 'activo');

  const cargarIngresos = async () => {
    if (!window.electronAPI) return;
    try {
      setLoading(true);
      const data = await window.electronAPI.getIngresos({});
      setIngresos(data || []);
    } catch (error) {
      console.error('Error al cargar ingresos:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { cargarIngresos(); }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('.searchable-dropdown')) setShowSocioResults(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredSocios = socios.filter(s =>
    `${s.nombre} ${s.apellido} ${s.dni}`.toLowerCase().includes(socioSearch.toLowerCase())
  );

  const selectSocio = (socio) => {
    setSelectedSocio(socio);
    setSocioSearch(`${socio.nombre} ${socio.apellido} (DNI ${socio.dni})`);
    setShowSocioResults(false);
  };

  const cambiarModoIngreso = (modo) => {
    setModoIngreso(modo);
    setSocioSearch('');
    setSelectedSocio(null);
    setNombreVisitante('');
    setDniVisitante('');
    setShowSocioResults(false);
  };

  const handleRegistrarIngreso = async (e) => {
    e.preventDefault();
    if (modoIngreso === 'socio' && !selectedSocio) {
      await showWarning({ message: 'Elegí un socio', detail: 'Buscá y seleccioná al socio que está ingresando, o cambiá la condición a "No socio / Externo".' });
      return;
    }
    if (modoIngreso === 'visitante' && !nombreVisitante.trim()) {
      await showWarning({ message: 'Nombre requerido', detail: 'Ingresá el nombre y apellido del visitante.' });
      return;
    }
    try {
      const payload = {
        tipoSala,
        especialidad: especialidad || null,
        observaciones: observaciones.trim() || null,
      };
      if (modoIngreso === 'socio') {
        payload.socioId = selectedSocio.id;
      } else {
        payload.nombreVisitante = nombreVisitante.trim();
        payload.dniVisitante = dniVisitante.trim() || null;
      }
      await window.electronAPI.registrarIngreso(payload);
      await cargarIngresos();
      setSocioSearch('');
      setSelectedSocio(null);
      setNombreVisitante('');
      setDniVisitante('');
      setTipoSala('silenciosa');
      setEspecialidad('');
      setObservaciones('');
    } catch (error) {
      console.error('Error al registrar ingreso:', error);
      await showError({ message: 'No se pudo registrar el ingreso', detail: error.message });
    }
  };

  const handleRegistrarSalida = async (ingreso) => {
    try {
      await window.electronAPI.registrarSalidaIngreso(ingreso.id);
      await cargarIngresos();
    } catch (error) {
      console.error('Error al registrar la salida:', error);
      await showError({ message: 'No se pudo registrar la salida', detail: error.message });
    }
  };

  const hoy = new Date().toDateString();
  const ingresosHoy = ingresos.filter(i => new Date(i.fechaHora).toDateString() === hoy);
  const filteredIngresos = ingresos.filter(i => {
    if (!isWithinDateRange(i.fechaHora, fechaDesde, fechaHasta)) return false;
    if (filtroSala !== 'todas' && i.tipoSala !== filtroSala) return false;
    const esSocio = i.esSocio !== false;
    if (filtroCondicion === 'socios' && !esSocio) return false;
    if (filtroCondicion === 'nosocios' && esSocio) return false;
    if (searchTerm.trim()) {
      const texto = `${i.socioNombre || ''} ${i.socioApellido || ''} ${i.socioDni || ''} ${i.nombreVisitante || ''} ${i.dniVisitante || ''}`.toLowerCase();
      if (!texto.includes(searchTerm.trim().toLowerCase())) return false;
    }
    return true;
  });
  const ingresosVisibles = (fechaDesde || fechaHasta) ? filteredIngresos : filteredIngresos.slice(0, 100);

  const formatFechaHora = (fecha) => fecha ? new Date(fecha).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
  const formatHoraSalida = (fecha) => fecha ? new Date(fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : null;

  return (
    <>
      <button className="mobile-menu-toggle" onClick={() => setIsSidebarOpen(true)} aria-label="Abrir menú">
        <Menu size={24} />
      </button>
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <div className="gestion-container">
        <div className="gestion-header">
          <div className="header-content">
            <h1>Ingresos a Sala</h1>
            <span className="header-separator">|</span>
            <p>Registrá el ingreso de socios y visitantes externos a la sala de lectura</p>
          </div>
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-icon"><Users size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Ingresos Hoy</h3><p className="stat-value">{ingresosHoy.length}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><Calendar size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Total Registrado</h3><p className="stat-value">{ingresos.length}</p></div>
          </div>
        </div>
        <div className="form-section">
          <h3>Registrar Ingreso</h3>
          <form onSubmit={handleRegistrarIngreso} className="prestamo-form">
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="modo-ingreso">Condición <span style={{ color: "#ef4444" }}>*</span></label>
                <select id="modo-ingreso" value={modoIngreso} onChange={(e) => cambiarModoIngreso(e.target.value)}>
                  <option value="socio">Socio registrado</option>
                  <option value="visitante">No socio / Externo</option>
                </select>
              </div>
              {modoIngreso === 'socio' ? (
                <div className="form-group searchable-dropdown">
                  <label>Socio <span style={{ color: "#ef4444" }}>*</span></label>
                  <div className="search-wrapper">
                    <input
                      type="text" placeholder="Buscar por nombre o DNI..."
                      value={socioSearch}
                      onChange={(e) => { setSocioSearch(e.target.value); setShowSocioResults(true); setSelectedSocio(null); }}
                      onFocus={() => setShowSocioResults(socioSearch.length > 0)}
                    />
                    {showSocioResults && filteredSocios.length > 0 && (
                      <div className="search-results">
                        {filteredSocios.map(socio => (
                          <div key={socio.id} className="search-result-item" onClick={() => selectSocio(socio)}>
                            <User size={16} /><span>{socio.nombre} {socio.apellido} — DNI {socio.dni}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="form-group">
                    <label htmlFor="nombre-visitante">Nombre y Apellido <span style={{ color: "#ef4444" }}>*</span></label>
                    <input
                      type="text" id="nombre-visitante" placeholder="Nombre y apellido del visitante"
                      value={nombreVisitante} onChange={(e) => setNombreVisitante(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label htmlFor="dni-visitante">DNI</label>
                    <input
                      type="text" id="dni-visitante" placeholder="DNI (opcional)"
                      value={dniVisitante} onChange={(e) => setDniVisitante(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="tipo-sala">Tipo de Sala <span style={{ color: "#ef4444" }}>*</span></label>
                <select id="tipo-sala" value={tipoSala} onChange={(e) => setTipoSala(e.target.value)} required>
                  <option value="silenciosa">Sala Silenciosa</option>
                  <option value="parlante">Sala Parlante</option>
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="especialidad">Especialidad</label>
                <select id="especialidad" value={especialidad} onChange={(e) => setEspecialidad(e.target.value)}>
                  <option value="">Sin especificar</option>
                  {ESPECIALIDADES.map(esp => <option key={esp} value={esp}>{esp}</option>)}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="observaciones">Observaciones</label>
                <input
                  type="text" id="observaciones" placeholder="Opcional"
                  value={observaciones} onChange={(e) => setObservaciones(e.target.value)}
                />
              </div>
              <button type="submit" className="submit-button" style={{ alignSelf: 'flex-end' }}><LogIn size={16} />Registrar Ingreso</button>
            </div>
          </form>
        </div>
        <div className="filters-section">
          <div className="search-box">
            <Search size={16} />
            <input
              type="text" placeholder="Buscar por nombre o DNI..."
              value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Buscar ingresos"
            />
          </div>
          <div className="date-filters">
            <div className="date-filter-box">
              <label htmlFor="filtro-sala">Sala</label>
              <select
                id="filtro-sala" value={filtroSala}
                onChange={(e) => setFiltroSala(e.target.value)}
                style={{ border: 'none', background: 'transparent', color: 'inherit', outline: 'none' }}
                aria-label="Filtrar por tipo de sala"
              >
                <option value="todas">Todas</option>
                <option value="parlante">Parlante</option>
                <option value="silenciosa">Silenciosa</option>
              </select>
            </div>
            <div className="date-filter-box">
              <label htmlFor="filtro-condicion">Condición</label>
              <select
                id="filtro-condicion" value={filtroCondicion}
                onChange={(e) => setFiltroCondicion(e.target.value)}
                style={{ border: 'none', background: 'transparent', color: 'inherit', outline: 'none' }}
                aria-label="Filtrar por condición"
              >
                <option value="todos">Todos</option>
                <option value="socios">Socios</option>
                <option value="nosocios">No socios</option>
              </select>
            </div>
            <div className="date-filter-box">
              <label htmlFor="ingresos-fecha-desde">Desde</label>
              <input
                id="ingresos-fecha-desde"
                type="date"
                value={fechaDesde}
                onChange={(e) => setFechaDesde(e.target.value)}
                aria-label="Filtrar ingresos desde fecha"
              />
            </div>
            <div className="date-filter-box">
              <label htmlFor="ingresos-fecha-hasta">Hasta</label>
              <input
                id="ingresos-fecha-hasta"
                type="date"
                value={fechaHasta}
                onChange={(e) => setFechaHasta(e.target.value)}
                aria-label="Filtrar ingresos hasta fecha"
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
        </div>
        <div className="table-section">
          <div className="table-header"><h3>Últimos Ingresos</h3><span className="count">{filteredIngresos.length} registros</span></div>
          <div className="table-container">
            {loading ? <p style={{ padding: '1.5rem', opacity: 0.7 }}>Cargando...</p> : (
              <table className="gestion-table">
                <thead>
                  <tr>
                    <th>Visitante</th>
                    <th>Condición</th>
                    <th>Especialidad</th>
                    <th>Sala</th>
                    <th>Ingreso</th>
                    <th>Salida</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {ingresosVisibles.map(i => {
                    const esSocio = i.esSocio !== false;
                    const dni = esSocio ? i.socioDni : i.dniVisitante;
                    const nombre = esSocio
                      ? `${i.socioNombre || ''} ${i.socioApellido || ''}`.trim() || '—'
                      : (i.nombreVisitante || '—');
                    return (
                      <tr key={i.id}>
                        <td>
                          <div className="user-info">
                            {esSocio ? <User size={14} /> : <UserX size={14} />}
                            <span>
                              {nombre}
                              {dni && <span style={{ opacity: 0.7 }}> — DNI {dni}</span>}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="status-badge" style={{ backgroundColor: esSocio ? '#10b981' : '#f59e0b' }}>
                            {esSocio ? 'Socio' : 'No socio'}
                          </span>
                        </td>
                        <td>{i.especialidad || '—'}</td>
                        <td>
                          <span className="status-badge" style={{ backgroundColor: i.tipoSala === 'parlante' ? '#8b5cf6' : '#134074' }}>
                            {i.tipoSala === 'parlante' ? 'Sala Parlante' : 'Sala Silenciosa'}
                          </span>
                        </td>
                        <td><div className="date-info"><Calendar size={14} /><span>{formatFechaHora(i.fechaHora)}</span></div></td>
                        <td>
                          {i.fechaHoraSalida ? (
                            <div className="date-info"><LogOut size={14} /><span>{formatHoraSalida(i.fechaHoraSalida)}</span></div>
                          ) : (
                            <span className="status-badge" style={{ backgroundColor: '#6366f1' }}>En sala</span>
                          )}
                        </td>
                        <td>
                          {!i.fechaHoraSalida && (
                            <button
                              type="button"
                              className="submit-button"
                              style={{ padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                              onClick={() => handleRegistrarSalida(i)}
                              aria-label={`Registrar salida de ${nombre}`}
                            >
                              <LogOut size={12} /> Registrar Salida
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
