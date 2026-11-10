import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, AreaChart, Area
} from 'recharts';
import {
  BookOpen, Users, CalendarDays, AlertTriangle,
  Clock, CheckCircle, Activity, BarChart3, PieChart as PieChartIcon, Menu, TrendingUp
} from 'lucide-react';
import Sidebar from './Sidebar.jsx';
import './dashboard.css';
import { useData } from './context/DataContext.jsx';
import { useAuth } from './hooks/useAuth.js';

// Paleta de colores brillantes de alto contraste (reemplaza el azul oscuro)
const PALETTE = ['#3B82F6', '#F59E0B', '#10B981', '#EC4899', '#8B5CF6', '#6366F1', '#14B8A6'];

export default function Dashboard() {
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const {
    stats = {},
    charts = {},
    prestamos = [],
    clearData,
    refreshPrestamos
  } = useData();

  const { logout } = useAuth();

  const prestamosPorMes = charts?.prestamosPorMes || [];
  const obrasPorCategoria = charts?.obrasPorCategoria || [];
  const sociosActivos = charts?.sociosActivos || [];

  // Chequeo de vencimientos al ingresar
  useEffect(() => {
    if (window.electronAPI && window.electronAPI.actualizarPrestamosVencidos) {
      window.electronAPI.actualizarPrestamosVencidos()
        .then(() => {
          if (refreshPrestamos) refreshPrestamos();
        })
        .catch(console.error);
    }
  }, []);

  // 1. Normalización para el gráfico de Torta (Categorías)
  const formattedObrasPorCategoria = useMemo(() => {
    const list = Array.isArray(obrasPorCategoria) ? obrasPorCategoria : [];
    return list
      .map((item, index) => {
        const name = item.name || item.categoria || item.nombre || 'Sin categoría';
        const rawVal = item.value ?? item.cantidad ?? item.total ?? item.count ?? 0;
        const value = Number(rawVal) || 0;
        
        // Si el color del backend es muy oscuro (#134074), usamos la paleta brillante
        const fill = (item.color && item.color !== '#134074') 
          ? item.color 
          : PALETTE[index % PALETTE.length];

        return { name, value, fill };
      })
      .filter(item => item.value > 0);
  }, [obrasPorCategoria]);

  // 2. Normalización para el gráfico de Barras (Préstamos por Mes)
  const formattedPrestamosPorMes = useMemo(() => {
    const list = Array.isArray(prestamosPorMes) ? prestamosPorMes : [];
    return list.map(item => {
      const mes = item.mes || item.month || item.periodo || 'Mes actual';
      const pVal = item.prestamos ?? item.cantidadPrestamos ?? item.totalPrestamos ?? item.cantidad ?? item.total ?? 0;
      const dVal = item.devoluciones ?? item.cantidadDevoluciones ?? item.totalDevoluciones ?? 0;

      return {
        mes,
        prestamos: Number(pVal) || 0,
        devoluciones: Number(dVal) || 0
      };
    });
  }, [prestamosPorMes]);

  // 3. Normalización para Socios Activos
  const formattedSociosActivos = useMemo(() => {
    const list = Array.isArray(sociosActivos) ? sociosActivos : [];
    return list.map(item => ({
      mes: item.mes || item.month || '',
      activos: Number(item.activos ?? item.cantidad ?? item.total ?? 0) || 0
    }));
  }, [sociosActivos]);

  // Vencidos reales
  const cantidadVencidos = useMemo(() => {
    return (prestamos || []).filter(p => (p.estado || '').toLowerCase() === 'vencido').length;
  }, [prestamos]);

  // Próximos a vencer
  const prestamosProximosAVencer = useMemo(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0); 
    
    const en3Dias = new Date(hoy);
    en3Dias.setDate(hoy.getDate() + 3);
    en3Dias.setHours(23, 59, 59, 999);

    return (prestamos || []).filter(p => {
      if (!p.fechaDevolucionPrevista || (p.estado || '').toLowerCase() !== 'activo') return false;
      const fechaLimpia = p.fechaDevolucionPrevista.split('T')[0].replace(/-/g, '/');
      const fechaPrevista = new Date(fechaLimpia);
      return fechaPrevista >= hoy && fechaPrevista <= en3Dias;
    }).length;
  }, [prestamos]);

  const StatCard = ({ icon: Icon, title, value, color }) => (
    <div className="stat-card">
      <div className="stat-icon" style={{ color: color, borderColor: 'var(--border-color)' }}>
        <Icon size={18} strokeWidth={1.5} />
      </div>
      <div className="stat-content">
        <h3>{title}</h3>
        <p className="stat-value">{(value || 0).toLocaleString()}</p>
      </div>
    </div>
  );

  return (
    <>
      <button
        className="mobile-menu-toggle"
        onClick={() => setIsSidebarOpen(true)}
        aria-label="Abrir menú"
      >
        <Menu size={24} />
      </button>

      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <div className="dashboard-container">
        <section className="mt-8 mb-4">
          <div className="dashboard-header">
            <div className="header-content">
              <h1 className="text-4xl font-bold text-white mb-2 tracking-tight">
                Biblioteca UTN - FRLP
              </h1>
              <span className="header-separator">|</span>
              <p className="text-gray-400 text-lg max-w-2xl">
                Analizá y visualizá todas las estadísticas de tu biblioteca. Monitoreá préstamos, socios y actividad en tiempo real.
              </p>
            </div>
          </div>
        </section>

        {/* Tarjetas de estadísticas */}
        <section className="stats-grid">
          <StatCard icon={BookOpen} title="Total Obras" value={stats.totalObras} color="#8DA9C4" />
          <StatCard icon={Users} title="Socios Registrados" value={stats.totalSocios} color="#3B82F6" />
          <StatCard icon={CalendarDays} title="Préstamos Activos" value={stats.prestamosActivos} color="#c9a368" />
          <StatCard icon={AlertTriangle} title="Préstamos Vencidos" value={stats.prestamosVencidos} color="#ef4444" />
        </section>

        {/* Gráficos */}
        <section className="charts-grid">
          {/* Gráfico 1: Préstamos por Mes */}
          <div className="chart-card">
            <div className="chart-header">
              <BarChart3 size={18} strokeWidth={1.5} color="var(--accent-primary)" />
              <h3>Préstamos y Devoluciones por Mes</h3>
            </div>
            {formattedPrestamosPorMes.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={formattedPrestamosPorMes} barGap={6}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" vertical={false} />
                  <XAxis dataKey="mes" stroke="#9ca3af" tick={{ fill: '#9ca3af', fontSize: 12 }} />
                  <YAxis stroke="#9ca3af" tick={{ fill: '#9ca3af', fontSize: 12 }} allowDecimals={false} domain={[0, 'dataMax + 2']} />
                  <Tooltip cursor={{ fill: 'transparent' }} contentStyle={{ backgroundColor: '#171717', border: '1px solid #333333', borderRadius: '8px', color: '#ffffff'}} itemStyle={{ color: '#ffffff' }} />
                  <Legend wrapperStyle={{ paddingTop: '10px', color: '#e8e8e8' }} iconType="circle" />
                  <Bar isAnimationActive={false} dataKey="prestamos" name="Préstamos" fill="#3B82F6" radius={[4, 4, 0, 0]} barSize={24} />
                  <Bar isAnimationActive={false} dataKey="devoluciones" name="Devoluciones" fill="#10B981" radius={[4, 4, 0, 0]} barSize={24} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: '#9ca3af' }}>
                <p>No hay datos de préstamos para mostrar</p>
              </div>
            )}
          </div>

          {/* Gráfico 2: Categorías (PieChart descentrado para dar lugar a la leyenda) */}
          <div className="chart-card">
            <div className="chart-header">
              <PieChartIcon size={18} strokeWidth={1.5} color="var(--accent-primary)" />
              <h3>Distribución de Obras por Categoría</h3>
            </div>
            {formattedObrasPorCategoria.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie
                    isAnimationActive={false}
                    data={formattedObrasPorCategoria}
                    cx="35%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={75}
                    paddingAngle={4}
                    dataKey="value"
                    nameKey="name"
                    stroke="#0d0d0d"
                    strokeWidth={2}
                  >
                    {formattedObrasPorCategoria.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#171717',
                      border: '1px solid #333333',
                      borderRadius: '8px',
                      color: '#ffffff'
                    }}
                    itemStyle={{ color: '#ffffff' }}  // <--- Fuerza las letras del texto a blanco
                    labelStyle={{ color: '#ffffff' }} // <--- Fuerza el título a blanco
                    formatter={(val, name) => [`${val} obras`, name]}
                  />
                  <Legend layout="vertical" verticalAlign="middle" align="right" iconType="circle" wrapperStyle={{ fontSize: '0.85rem', color: '#e8e8e8' }} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: '#9ca3af' }}>
                <p>No hay obras registradas</p>
              </div>
            )}
          </div>

          {/* Gráfico 3: Socios Activos */}
          <div className="chart-card">
            <div className="chart-header">
              <TrendingUp size={18} strokeWidth={1.5} color="var(--accent-primary)" />
              <h3>Evolución de Socios Activos</h3>
            </div>
            {formattedSociosActivos.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={formattedSociosActivos}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" vertical={false} />
                  <XAxis dataKey="mes" stroke="#9ca3af" tick={{ fontSize: 12 }} />
                  <YAxis stroke="#9ca3af" tick={{ fontSize: 12 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#0d0d0d', border: '1px solid #262626', borderRadius: '8px', color: '#fff' }} />
                  <Area isAnimationActive={false} type="monotone" dataKey="activos" name="Socios Activos" stroke="#c9a368" strokeWidth={2} fill="#c9a368" fillOpacity={0.25} dot={{ fill: '#c9a368', r: 4 }} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: '#9ca3af' }}>
                <p>No hay datos de socios para mostrar</p>
              </div>
            )}
          </div>

          {/* Gráfico 4: Tendencia de Préstamos */}
          <div className="chart-card">
            <div className="chart-header">
              <Activity size={18} strokeWidth={1.5} color="var(--accent-primary)" />
              <h3>Tendencia de Préstamos</h3>
            </div>
            {formattedPrestamosPorMes.length > 0 ? (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={formattedPrestamosPorMes}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" vertical={false} />
                  <XAxis dataKey="mes" stroke="#9ca3af" tick={{ fontSize: 12 }} />
                  <YAxis stroke="#9ca3af" tick={{ fontSize: 12 }} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#0d0d0d', border: '1px solid #262626', borderRadius: '8px', color: '#fff' }} />
                  <Legend wrapperStyle={{ color: '#e8e8e8' }} />
                  <Line isAnimationActive={false} type="monotone" dataKey="prestamos" name="Préstamos" stroke="#3B82F6" strokeWidth={3} dot={{ fill: '#3B82F6', strokeWidth: 2, r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '220px', color: '#9ca3af' }}>
                <p>No hay datos de préstamos para mostrar</p>
              </div>
            )}
          </div>
        </section>

        {/* Alertas */}
        <section className="alerts-section">
          <h3>Alertas y Notificaciones</h3>
          <div className="alerts-grid">
            <div className="alert-card warning">
              <AlertTriangle size={18} strokeWidth={1.5} />
              <div>
                <h4>Préstamos Vencidos</h4>
                <p>{cantidadVencidos} préstamos requieren atención inmediata</p>
              </div>
            </div>
            <div className="alert-card info">
              <Clock size={18} strokeWidth={1.5} />
              <div>
                <h4>Próximos a Vencer</h4>
                <p>{prestamosProximosAVencer} préstamos vencen en los próximos 3 días</p>
              </div>
            </div>
            <div className="alert-card success">
              <CheckCircle size={18} strokeWidth={1.5} />
              <div>
                <h4>Devoluciones Exitosas</h4>
                <p>{stats.prestamosDevueltos || 0} préstamos completados este mes</p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}