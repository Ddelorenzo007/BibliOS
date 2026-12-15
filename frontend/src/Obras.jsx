import React, { useState, useEffect } from 'react';
import {
  Plus, Search, Filter, BookOpen, User, Calendar,
  CheckCircle, AlertTriangle, Clock, Eye, Edit, Trash2,
  Book, FileText, Circle, MapPin, Hash, Tag, Users, Zap, Menu, X, Printer
} from 'lucide-react';
import './Obras.css';
import './FichasCatalograficas.css';
import Sidebar from './Sidebar.jsx';
import { buscarLibroPorISBN } from './utils/openLibraryAPI.js';
import { useData } from './context/DataContext.jsx';
import { showAlert, showWarning, showError } from './utils/dialog.js';

const ROLES_PERSONA = [
  { value: 'autor', label: 'Autor' },
  { value: 'compilador', label: 'Compilador' },
  { value: 'traductor', label: 'Traductor' },
  { value: 'director', label: 'Director' },
  { value: 'coordinador', label: 'Coordinador' },
  { value: 'otro', label: 'Otro' },
];

const OBRA_FORM_VACIO = {
  isbn: '', titulo: '', subtitulo: '', categoria: '', editorial: '',
  lugarPublicacion: '', anioPublicacion: '', edicion: '', idioma: '',
  descripcion: '', cabecera: '', tomoNumero: 'Único',
  // Ampliación catalográfica (Bloque 2): datos para las fichas UTN-FRLP
  numeroClasificacion: '', anchoCm: '', paginacion: '', serie: '',
  temaPrincipal: '', palabrasClave: '', ubicacionEstanteria: ''
};

// ============================================================================
// Fichas catalográficas — formato ficha bibliotecaria UTN-FRLP (Bloque 2)
// Helpers puros + modal de vista previa e impresión.
// ============================================================================

const personasCompletasObra = (obra) => (obra.personas || [])
  .map(p => `${p.nombre || ''} ${p.apellido || ''}`.trim())
  .filter(Boolean);

// "Apellido, Nombre" (o sólo el nombre si no hay apellido cargado).
const textoInvertido = (p) => {
  if (!p) return '';
  const nombre = (p.nombre || '').trim();
  const apellido = (p.apellido || '').trim();
  return apellido ? `${apellido}, ${nombre}` : nombre;
};

// Signatura de la ficha: primeras 3 letras del apellido del primer autor en
// mayúsculas, seguido del número de edición si está cargado (ej. "WEB" o "WEB 2").
const signaturaFicha = (obra) => {
  const lista = obra.personas || [];
  const primero = lista.find(p => (p.apellido || '').trim()) || lista[0];
  const base = primero && primero.apellido ? primero.apellido.trim().slice(0, 3).toUpperCase() : '';
  const edicion = (obra.edicion || '').trim();
  if (!edicion) return base;
  return `${base}${base ? ' ' : ''}${edicion}`.trim();
};

// Trazado temático en mayúsculas: .-TEMA PRINCIPAL-PALABRAS CLAVE
// (las palabras clave se aceptan separadas por coma, punto y coma o guion).
const trazadoFicha = (obra) => {
  const partes = [];
  const tema = (obra.temaPrincipal || '').trim();
  if (tema) partes.push(tema.toUpperCase());
  String(obra.palabrasClave || '')
    .split(/\s*[,;]\s*|\s+-\s+/)
    .map(c => c.trim())
    .filter(Boolean)
    .forEach(c => partes.push(c.toUpperCase()));
  return partes.length ? `.-${partes.join('-')}` : '';
};

// Cuerpo descriptivo estilo ISBD: "Título. -Autores. -Lugar: Editorial; Año.
// -Paginación; Ancho cm.. -Serie. -ISBN: xxx", omitiendo cada segmento vacío.
const descripcionIsbd = (obra) => {
  const partes = [];
  const titulo = [obra.titulo, obra.subtitulo]
    .filter(s => (s || '').trim())
    .join(' : ');
  if (titulo.trim()) partes.push(`${titulo.trim()}.`);

  const autores = personasCompletasObra(obra);
  if (autores.length) partes.push(`-${autores.join('; ')}.`);

  if (obra.lugarPublicacion || obra.editorial || obra.anioPublicacion) {
    let seg = '-';
    if (obra.lugarPublicacion) seg += `${obra.lugarPublicacion.trim()}: `;
    if (obra.editorial) seg += obra.editorial.trim();
    if (obra.anioPublicacion) seg += `${(obra.editorial || obra.lugarPublicacion) ? '; ' : ''}${obra.anioPublicacion}`;
    partes.push(`${seg}.`);
  }

  const fisico = [];
  if (obra.paginacion) fisico.push(obra.paginacion.trim());
  if (obra.anchoCm) fisico.push(obra.anchoCm.trim());
  if (fisico.length) partes.push(`-${fisico.join('; ')}..`);

  if (obra.serie) partes.push(`-${obra.serie.trim()}.`);
  if (obra.isbn) partes.push(`-ISBN: ${obra.isbn.trim()}`);

  return partes.join(' ');
};

// Línea de inventario y ubicación:
// "Inv.: {numeroInventario} {tomo} ej.{n}/{ubicacionEstanteria o Sala/Depósito}"
const lineaInventarioFicha = (obra, tomo, ejemplar, indiceEnTomo) => {
  const inv = (ejemplar && ejemplar.numeroInventario) || 's/n';
  const tomoTxt = tomo && tomo.numero ? ` t.${tomo.numero}` : '';
  const ejTxt = ` ej.${indiceEnTomo + 1}`;
  const ubicacion = (obra.ubicacionEstanteria || '').trim()
    || (ejemplar && ejemplar.tipoUbicacion === 'sala' ? 'Sala' : 'Depósito');
  return `Inv.: ${inv}${tomoTxt}${ejTxt}/${ubicacion}`;
};

// Modal de vista previa de las 3 fichas catalográficas (título, autor y
// marbetes de lomo/bolsillo) para el ejemplar seleccionado.
function FichasModal({ obra, modo = 'obra', ejemplarInicialId, onClose }) {
  const ejemplaresFlat = (obra.tomos || []).flatMap(t =>
    (t.ejemplares || []).map(e => ({ ...e, tomo: t }))
  );
  // El ejemplar queda fijado por el botón que abrió el modal:
  // nivel "ejemplar" viene predefinido; en nivel "obra" no se usa.
  const selIdx = (() => {
    const i = ejemplaresFlat.findIndex(e => String(e.id) === String(ejemplarInicialId));
    return i >= 0 ? i : 0;
  })();

  const sel = ejemplaresFlat[selIdx] || null;
  const idxEnTomo = sel && sel.tomo
    ? (sel.tomo.ejemplares || []).findIndex(e => e.id === sel.id)
    : 0;

  const autorPrincipal = (obra.personas || [])[0] || null;
  const sufEtAl = (obra.personas || []).length > 1 ? ' / [et. al.]' : '';
  const categoria = (obra.categoria || '').toUpperCase();
  const clasificacion = (obra.numeroClasificacion || '').toUpperCase();
  const cutter = signaturaFicha(obra);
  const descripcion = descripcionIsbd(obra);
  const trazado = trazadoFicha(obra);
  const tituloCompleto = [obra.titulo, obra.subtitulo]
    .filter(s => (s || '').trim())
    .join(' : ');
  // Fichas de la Obra: al pie se lista TODA la existencia registrada de la
  // obra (todos sus tomos y ejemplares, excluyendo los dados de baja),
  // una línea por ejemplar, para que quede registro completo en la ficha.
  const inventarioObraVacio = `Inv.: s/n /${(obra.ubicacionEstanteria || 'Depósito').trim()}`;
  const lineasInventarioObra = ejemplaresFlat
    .filter(e => e.estado !== 'baja')
    .map(e => lineaInventarioFicha(
      obra,
      e.tomo,
      e,
      (e.tomo.ejemplares || []).findIndex(x => x.id === e.id)
    ));

  const tomoTxt = sel && sel.tomo && sel.tomo.numero ? `t.${sel.tomo.numero}` : '';
  const ejemplarTxt = sel ? `ej.${idxEnTomo + 1}` : 'ej.-';

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fichas-modal-title"
    >
      <div className="modal-content fichas-modal-content" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="fichas-modal-title">
            {modo === 'obra'
              ? `Fichas de la obra — ${obra.titulo}`
              : `Mini fichas del ejemplar ${sel ? sel.numeroInventario : ''} — ${obra.titulo}`}
          </h3>
          <button className="close-button" onClick={onClose} aria-label="Cerrar vista previa de fichas">×</button>
        </div>
        <div className="modal-body">
          <div className="ficha-modal-controls no-print">
            <button type="button" className="submit-button ficha-print-button" onClick={() => window.print()}>
              <Printer size={16} /> Imprimir ahora
            </button>
          </div>

          <div className="ficha-print-area">
            {modo === 'obra' ? (
              <>
                {/* ===== Ficha 1 — Ficha de Título (12.5 cm × 7.5 cm) ===== */}
                <div className="ficha-seccion-titulo">Ficha de título</div>
                <div className="ficha">
                  <div className="ficha-signatura">
                    <div>{categoria}</div>
                    <div>{clasificacion}</div>
                    <div>{cutter}</div>
                  </div>
                  <div className="ficha-cuerpo">
                    <div className="ficha-encabezamiento">
                      <div>{tituloCompleto}</div>
                      <div>-{textoInvertido(autorPrincipal)}{sufEtAl}</div>
                    </div>
                    <div className="ficha-descripcion">{descripcion}</div>
                    {trazado && <div className="ficha-trazado">{trazado}</div>}
                    <div className="ficha-inventario">
                      {(lineasInventarioObra.length ? lineasInventarioObra : [inventarioObraVacio]).map((linea, i) => (
                        <div key={i}>{linea}</div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* ===== Ficha 2 — Ficha de Autor (encabezamiento invertido) ===== */}
                <div className="ficha-seccion-titulo">Ficha de autor</div>
                <div className="ficha">
                  <div className="ficha-signatura">
                    <div>{categoria}</div>
                    <div>{clasificacion}</div>
                    <div>{cutter}</div>
                  </div>
                  <div className="ficha-cuerpo">
                    <div className="ficha-encabezamiento">
                      <div>-{textoInvertido(autorPrincipal)}{sufEtAl}</div>
                      <div>{tituloCompleto}</div>
                    </div>
                    <div className="ficha-descripcion">{descripcion}</div>
                    {trazado && <div className="ficha-trazado">{trazado}</div>}
                    <div className="ficha-inventario">
                      {(lineasInventarioObra.length ? lineasInventarioObra : [inventarioObraVacio]).map((linea, i) => (
                        <div key={i}>{linea}</div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* ===== Mini fichas / marbetes del ejemplar (2 copias iguales) ===== */}
                <div className="ficha-seccion-titulo">Mini fichas — lomo y bolsillo</div>
                <div className="marbetes-fila">
                  {[0, 1].map(n => (
                    <div className="marbete" key={n}>
                      <div>{categoria}</div>
                      <div>{clasificacion}</div>
                      <div>{cutter}</div>
                      <div>{tomoTxt}</div>
                      <div>{ejemplarTxt}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Obras() {
  const { obras: obrasRaw, refreshObras } = useData();

  const [obras, setObras] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategoria, setFilterCategoria] = useState('todas');
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [selectedObra, setSelectedObra] = useState(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [obraToDelete, setObraToDelete] = useState(null);
  const [motivoBaja, setMotivoBaja] = useState('');
  const [ejemplarABajar, setEjemplarABajar] = useState(null);
  const [motivoBajaEjemplar, setMotivoBajaEjemplar] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [obraToEdit, setObraToEdit] = useState(null);
  const [editFormData, setEditFormData] = useState({});
  const [editPersonas, setEditPersonas] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  // Bloque 2: filtro por número de clasificación + modal de fichas
  const [filterClasificacion, setFilterClasificacion] = useState('');
  const [showFichasModal, setShowFichasModal] = useState(false);
  const [fichaEjemplarSel, setFichaEjemplarSel] = useState(null);
  // 'obra' = Ficha de Título + Ficha de Autor; 'ejemplar' = solo sus 2 mini fichas
  const [fichasModo, setFichasModo] = useState('obra');

  const [formData, setFormData] = useState(OBRA_FORM_VACIO);
  const [personas, setPersonas] = useState([{ nombre: '', apellido: '', rol: 'autor' }]);
  const [nuevoEjemplar, setNuevoEjemplar] = useState({ tomoId: '', numeroInventario: '', ubicacion: '', tipoUbicacion: 'deposito' });

  useEffect(() => {
    setObras(obrasRaw || []);
  }, [obrasRaw]);

  // Manejo de la tecla Escape para cumplir con WCAG 2.1.1/2.1.2
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        // Si el modal de baja de ejemplar está abierto, Escape sólo lo cierra
        if (ejemplarABajar) {
          setEjemplarABajar(null);
          setMotivoBajaEjemplar('');
          return;
        }
        setShowDetails(false);
        setShowDeleteConfirm(false);
        setShowEditModal(false);
        setShowForm(false);
        setShowFilterDropdown(false);
        setShowFichasModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ejemplarABajar]);

  const getEstadoColor = (estado) => {
    switch (estado) {
      case 'disponible': return '#10b981';
      case 'prestado': return '#f59e0b';
      case 'reservado': return '#8b5cf6';
      case 'en_reparacion': return '#ef4444';
      case 'extraviado': return '#991b1b';
      case 'baja': return '#6b7280';
      default: return '#6b7280';
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };
  const handleInputClick = (e) => { e.target.focus(); e.target.select(); };

  const addPersonaRow = () => setPersonas(prev => [...prev, { nombre: '', apellido: '', rol: 'autor' }]);
  const removePersonaRow = (idx) => setPersonas(prev => prev.filter((_, i) => i !== idx));
  const updatePersonaRow = (idx, field, value) => {
    setPersonas(prev => prev.map((p, i) => i === idx ? { ...p, [field]: value } : p));
  };

  const addEditPersonaRow = () => setEditPersonas(prev => [...prev, { nombre: '', apellido: '', rol: 'autor' }]);
  const removeEditPersonaRow = (idx) => setEditPersonas(prev => prev.filter((_, i) => i !== idx));
  const updateEditPersonaRow = (idx, field, value) => {
    setEditPersonas(prev => prev.map((p, i) => i === idx ? { ...p, [field]: value } : p));
  };

  const handleAutoSearch = async () => {
    if (!formData.isbn.trim()) {
      await showWarning({ message: 'ISBN requerido', detail: 'Ingresá el ISBN para buscar automáticamente.' });
      return;
    }
    setIsSearching(true);
    try {
      const encontrado = await buscarLibroPorISBN(formData.isbn.trim());
      if (encontrado) {
        setFormData(prev => ({
          ...prev,
          titulo: encontrado.titulo || prev.titulo,
          isbn: encontrado.isbn || prev.isbn,
          categoria: encontrado.categoria || prev.categoria,
          editorial: encontrado.editorial || prev.editorial,
          lugarPublicacion: encontrado.publish_places?.[0] || prev.lugarPublicacion,
          anioPublicacion: encontrado.anioPublicacion || prev.anioPublicacion,
          descripcion: encontrado.descripcion || prev.descripcion
        }));
        if (encontrado.autor) {
          const nombresAutores = String(encontrado.autor).split(',').map(a => a.trim()).filter(Boolean);
          if (nombresAutores.length > 0) {
            setPersonas(nombresAutores.map(nombreCompleto => {
              const partes = nombreCompleto.split(' ');
              const apellido = partes.length > 1 ? partes.pop() : '';
              return { nombre: partes.join(' ') || nombreCompleto, apellido, rol: 'autor' };
            }));
          }
        }
        await showAlert({ message: '¡Obra encontrada!', detail: 'Revisá los datos completados automáticamente antes de guardar.' });
      } else {
        await showWarning({ message: 'Obra no encontrada', detail: 'No se encontró información para ese ISBN. Completá los datos a mano.' });
      }
    } catch (error) {
      console.error('Error al buscar obra:', error);
      await showError({ message: 'Error al buscar la obra', detail: error.message });
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (!window.electronAPI) return;
      const personasValidas = personas.filter(p => p.nombre.trim());
      if (personasValidas.length === 0) {
        await showWarning({ message: 'Falta el autor', detail: 'Ingresá al menos un autor o responsable.' });
        return;
      }

      await window.electronAPI.createObra({
        isbn: formData.isbn.trim() || null,
        titulo: formData.titulo,
        subtitulo: formData.subtitulo || null,
        categoria: formData.categoria || null,
        editorial: formData.editorial || null,
        lugarPublicacion: formData.lugarPublicacion || null,
        anioPublicacion: formData.anioPublicacion ? parseInt(formData.anioPublicacion) : null,
        edicion: formData.edicion || null,
        idioma: formData.idioma || null,
        descripcion: formData.descripcion || null,
        cabecera: formData.cabecera || null,
        // Ampliación catalográfica (Bloque 2)
        numeroClasificacion: formData.numeroClasificacion || null,
        anchoCm: formData.anchoCm || null,
        paginacion: formData.paginacion || null,
        serie: formData.serie || null,
        temaPrincipal: formData.temaPrincipal || null,
        palabrasClave: formData.palabrasClave || null,
        ubicacionEstanteria: formData.ubicacionEstanteria || null,
        personas: personasValidas,
        tomo: { numero: formData.tomoNumero || 'Único' }
      });

      refreshObras();
      setFormData(OBRA_FORM_VACIO);
      setPersonas([{ nombre: '', apellido: '', rol: 'autor' }]);
      setShowForm(false);
    } catch (error) {
      console.error('Error al crear obra:', error);
      await showError({ message: 'Error al crear la obra', detail: error.message });
    }
  };

  const handleEliminar = (obraId) => {
    setObraToDelete(obraId);
    setMotivoBaja('');
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!motivoBaja.trim()) {
      await showWarning({ message: 'Falta el motivo', detail: 'Para dar de baja la obra tenés que indicar el motivo.' });
      return;
    }
    if (obraToDelete) {
      try {
        await window.electronAPI.darDeBajaObra(obraToDelete, motivoBaja.trim());
        refreshObras();
      } catch (error) {
        console.error('Error al dar de baja obra:', error);
        await showError({ message: 'No se pudo dar de baja la obra', detail: error.message });
        return;
      }
      setObraToDelete(null);
    }
    setMotivoBaja('');
    setShowDeleteConfirm(false);
  };
  const cancelDelete = () => { setObraToDelete(null); setMotivoBaja(''); setShowDeleteConfirm(false); };

  const handleEditClick = async (obra) => {
    try {
      const obraCompleta = window.electronAPI?.getObraById
        ? await window.electronAPI.getObraById(obra.id)
        : obra;
      const data = obraCompleta || obra;
      setObraToEdit(data);
      setEditFormData({
        titulo: data.titulo, subtitulo: data.subtitulo || '', categoria: data.categoria || '',
        editorial: data.editorial || '', lugarPublicacion: data.lugarPublicacion || '',
        anioPublicacion: data.anioPublicacion || '', edicion: data.edicion || '',
        idioma: data.idioma || '', descripcion: data.descripcion || '', cabecera: data.cabecera || '',
        // Ampliación catalográfica (Bloque 2)
        numeroClasificacion: data.numeroClasificacion || '', anchoCm: data.anchoCm || '',
        paginacion: data.paginacion || '', serie: data.serie || '',
        temaPrincipal: data.temaPrincipal || '', palabrasClave: data.palabrasClave || '',
        ubicacionEstanteria: data.ubicacionEstanteria || ''
      });
      setEditPersonas(
        data.personas && data.personas.length > 0
          ? data.personas.map(p => ({ nombre: p.nombre, apellido: p.apellido || '', rol: p.rol }))
          : [{ nombre: '', apellido: '', rol: 'autor' }]
      );
      setShowEditModal(true);
    } catch (error) {
      console.error('Error al cargar obra para editar:', error);
      await showError({ message: 'No se pudo cargar la obra', detail: error.message });
    }
  };
  const handleEditInputChange = (e) => {
    const { name, value } = e.target;
    setEditFormData(prev => ({ ...prev, [name]: value }));
  };
  const handleEditInputClick = (e) => { e.target.focus(); e.target.select(); };

  const handleUpdateSubmit = async (e) => {
    e.preventDefault();
    try {
      if (window.electronAPI && obraToEdit) {
        const personasValidas = editPersonas.filter(p => p.nombre.trim());
        await window.electronAPI.updateObra(obraToEdit.id, {
          titulo: editFormData.titulo,
          subtitulo: editFormData.subtitulo || null,
          categoria: editFormData.categoria || null,
          editorial: editFormData.editorial || null,
          lugarPublicacion: editFormData.lugarPublicacion || null,
          anioPublicacion: editFormData.anioPublicacion ? parseInt(editFormData.anioPublicacion) : null,
          edicion: editFormData.edicion || null,
          idioma: editFormData.idioma || null,
          descripcion: editFormData.descripcion || null,
          cabecera: editFormData.cabecera || null,
          // Ampliación catalográfica (Bloque 2)
          numeroClasificacion: editFormData.numeroClasificacion || null,
          anchoCm: editFormData.anchoCm || null,
          paginacion: editFormData.paginacion || null,
          serie: editFormData.serie || null,
          temaPrincipal: editFormData.temaPrincipal || null,
          palabrasClave: editFormData.palabrasClave || null,
          ubicacionEstanteria: editFormData.ubicacionEstanteria || null,
          personas: personasValidas.length > 0 ? personasValidas : undefined
        });
        refreshObras();
      }
      setShowEditModal(false);
      setObraToEdit(null);
      setEditFormData({});
    } catch (error) {
      console.error('Error al actualizar obra:', error);
      await showError({ message: 'Error al actualizar la obra', detail: error.message });
    }
  };

  const abrirDetalle = async (obra) => {
    try {
      const obraCompleta = await window.electronAPI.getObraById(obra.id);
      setSelectedObra(obraCompleta);
      setNuevoEjemplar({ tomoId: obraCompleta.tomos[0]?.id || '', numeroInventario: '', ubicacion: '', tipoUbicacion: 'deposito' });
      setShowTomoForm(false);
      setNuevoTomoNumero('');
      setShowDetails(true);
    } catch (error) {
      console.error('Error al obtener detalle de la obra:', error);
      await showError({ message: 'No se pudo cargar el detalle', detail: error.message });
    }
  };

  const recargarDetalle = async () => {
    if (!selectedObra) return;
    try {
      const obraCompleta = await window.electronAPI.getObraById(selectedObra.id);
      setSelectedObra({ ...obraCompleta });
      refreshObras();
    } catch (error) {
      console.error('Error al recargar detalle:', error);
    }
  };

  const handleAgregarEjemplar = async (e) => {
    e.preventDefault();
    if (!nuevoEjemplar.numeroInventario.trim() || !nuevoEjemplar.tomoId) return;
    try {
      await window.electronAPI.createEjemplar({
        tomoId: parseInt(nuevoEjemplar.tomoId),
        numeroInventario: nuevoEjemplar.numeroInventario.trim(),
        ubicacion: nuevoEjemplar.ubicacion || null,
        tipoUbicacion: nuevoEjemplar.tipoUbicacion || 'deposito'
      });
      setNuevoEjemplar(prev => ({ ...prev, numeroInventario: '', ubicacion: '', tipoUbicacion: 'deposito' }));
      await recargarDetalle();
    } catch (error) {
      console.error('Error al agregar ejemplar:', error);
      await showError({ message: 'No se pudo agregar el ejemplar', detail: error.message });
    }
  };

  const handleCambiarEstadoEjemplar = (ejemplar, nuevoEstado) => {
    if (nuevoEstado === 'baja') {
      // La baja de ejemplar exige motivo: se abre el modal y el <select>
      // controlado vuelve a mostrar el estado anterior sin llamar a la API.
      setEjemplarABajar(ejemplar);
      setMotivoBajaEjemplar('');
      return;
    }
    cambiarEstadoEjemplarApi(ejemplar.id, nuevoEstado);
  };

  const cambiarEstadoEjemplarApi = async (ejemplarId, nuevoEstado) => {
    try {
      await window.electronAPI.updateEjemplar(ejemplarId, { estado: nuevoEstado });
      await recargarDetalle();
    } catch (error) {
      console.error('Error al actualizar ejemplar:', error);
      await showError({ message: 'No se pudo actualizar el ejemplar', detail: error.message });
    }
  };

  const cancelarBajaEjemplar = () => { setEjemplarABajar(null); setMotivoBajaEjemplar(''); };

  const confirmarBajaEjemplar = async () => {
    if (!motivoBajaEjemplar.trim()) {
      await showWarning({ message: 'Falta el motivo', detail: 'Para dar de baja el ejemplar tenés que indicar el motivo.' });
      return;
    }
    try {
      await window.electronAPI.updateEjemplar(ejemplarABajar.id, { estado: 'baja', motivoBaja: motivoBajaEjemplar.trim() });
      setEjemplarABajar(null);
      setMotivoBajaEjemplar('');
      await recargarDetalle();
    } catch (error) {
      console.error('Error al dar de baja el ejemplar:', error);
      await showError({ message: 'No se pudo dar de baja el ejemplar', detail: error.message });
    }
  };

  const handleCambiarTipoUbicacion = async (ejemplarId, nuevoTipo) => {
    try {
      await window.electronAPI.updateEjemplar(ejemplarId, { tipoUbicacion: nuevoTipo });
      await recargarDetalle();
    } catch (error) {
      console.error('Error al reclasificar ejemplar:', error);
      await showError({ message: 'No se pudo reclasificar el ejemplar', detail: error.message });
    }
  };

  const [showTomoForm, setShowTomoForm] = useState(false);
  const [nuevoTomoNumero, setNuevoTomoNumero] = useState('');

  const handleAgregarTomo = async (e) => {
    e.preventDefault();
    if (!nuevoTomoNumero.trim()) return;
    try {
      await window.electronAPI.createTomo({ obraId: selectedObra.id, numero: nuevoTomoNumero.trim() });
      setNuevoTomoNumero('');
      setShowTomoForm(false);
      await recargarDetalle();
    } catch (error) {
      console.error('Error al crear tomo:', error);
      await showError({ message: 'No se pudo crear el tomo', detail: error.message });
    }
  };

  const categoriasDisponibles = [...new Set(obras.map(o => o.categoria).filter(Boolean))];
  const filteredObras = obras.filter(obra => {
    const matchesSearch = searchTerm === '' ||
      obra.titulo.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (obra.isbn || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (obra.numeroClasificacion || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (obra.autoresTexto || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = filterCategoria === 'todas' || obra.categoria === filterCategoria;
    // Filtro específico por número de clasificación (búsqueda parcial)
    const matchesClasificacion = filterClasificacion.trim() === '' ||
      (obra.numeroClasificacion || '').toLowerCase().includes(filterClasificacion.trim().toLowerCase());
    return matchesSearch && matchesFilter && matchesClasificacion;
  });

  // Contador del filtro activo: obras + ejemplares asociados
  const ejemplaresFiltrados = filteredObras.reduce((sum, o) => sum + (o.cantidadEjemplares || 0), 0);

  // Impresión a nivel Obra: sólo Ficha de Título + Ficha de Autor
  const abrirFichasObra = () => {
    setFichasModo('obra');
    setFichaEjemplarSel(null);
    setShowFichasModal(true);
  };
  // Impresión a nivel Ejemplar: sólo sus 2 mini fichas (marbetes)
  const abrirFichasEjemplar = (ejemplarId) => {
    setFichasModo('ejemplar');
    setFichaEjemplarSel(ejemplarId);
    setShowFichasModal(true);
  };

  const stats = {
    total: obras.length,
    ejemplares: obras.reduce((sum, o) => sum + (o.cantidadEjemplares || 0), 0),
    disponibles: obras.reduce((sum, o) => sum + (o.ejemplaresDisponibles || 0), 0),
    sinStock: obras.filter(o => (o.ejemplaresDisponibles || 0) === 0).length
  };

  const formatearAutores = (obra) => {
    if (obra.personas && obra.personas.length > 0) {
      return obra.personas.map(p => `${p.nombre} ${p.apellido || ''}`.trim()).join(', ');
    }
    return obra.autoresTexto || 'Sin autor registrado';
  };

  return (
    <>
      <button className="mobile-menu-toggle" onClick={() => setIsSidebarOpen(true)} aria-label="Abrir menú de navegación">
        <Menu size={24} />
      </button>

      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      <main className="libros-container">
        <header className="libros-header">
          <div className="header-content">
            <h1>Gestión de Obras</h1>
            <span className="header-separator">|</span>
            <p>Administrá el catálogo bibliográfico, tomos y ejemplares</p>
          </div>
          <button className="add-button" onClick={() => setShowForm(!showForm)} aria-expanded={showForm}>
            <Plus size={18} />
            Nueva Obra
          </button>
        </header>

        <section className="stats-grid" aria-label="Estadísticas generales">
          <div className="stat-card">
            <div className="stat-icon"><Book size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Total Obras</h3><p className="stat-value">{stats.total}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><Users size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Total Ejemplares</h3><p className="stat-value">{stats.ejemplares}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><CheckCircle size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Ejemplares Disponibles</h3><p className="stat-value">{stats.disponibles}</p></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon"><AlertTriangle size={20} strokeWidth={1.5} /></div>
            <div className="stat-content"><h3>Obras sin stock</h3><p className="stat-value">{stats.sinStock}</p></div>
          </div>
        </section>

        {showForm && (
          <section className="form-section" aria-labelledby="form-obra-title">
            <h3 id="form-obra-title">Nueva Obra</h3>
            <form onSubmit={handleSubmit} className="libro-form">
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="isbn">ISBN (opcional)</label>
                  <input type="text" id="isbn" name="isbn" value={formData.isbn} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: 978-84-..." />
                </div>
                <div className="form-group">
                  <label htmlFor="titulo">Título <span style={{ color: "#ef4444" }}>*</span></label>
                  <input type="text" id="titulo" name="titulo" value={formData.titulo} onChange={handleInputChange} onClick={handleInputClick} required />
                </div>
                <div className="form-group">
                  <label htmlFor="subtitulo">Subtítulo</label>
                  <input type="text" id="subtitulo" name="subtitulo" value={formData.subtitulo} onChange={handleInputChange} onClick={handleInputClick} />
                </div>
                <div className="form-group">
                  <label htmlFor="categoria">Categoría</label>
                  <input type="text" id="categoria" name="categoria" value={formData.categoria} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: Informática" />
                </div>
              </div>

              <div className="form-row" style={{ display: 'block' }}>
                <label id="autores-label">Autores / Responsables <span style={{ color: "#ef4444" }}>*</span></label>
                {personas.map((p, idx) => (
                  <div className="autor-row" key={idx}>
                    <input 
                      type="text" 
                      placeholder="Nombre" 
                      aria-label={`Nombre del autor ${idx + 1}`}
                      value={p.nombre} 
                      onChange={e => updatePersonaRow(idx, 'nombre', e.target.value)} 
                      onClick={handleInputClick} 
                    />
                    <input 
                      type="text" 
                      placeholder="Apellido" 
                      aria-label={`Apellido del autor ${idx + 1}`}
                      value={p.apellido} 
                      onChange={e => updatePersonaRow(idx, 'apellido', e.target.value)} 
                      onClick={handleInputClick} 
                    />
                    <select 
                      value={p.rol} 
                      onChange={e => updatePersonaRow(idx, 'rol', e.target.value)}
                      aria-label={`Rol del autor ${idx + 1}`}
                    >
                      {ROLES_PERSONA.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                    {personas.length > 1 && (
                      <button type="button" className="remove-autor-btn" onClick={() => removePersonaRow(idx)} aria-label={`Quitar autor ${idx + 1}`}>
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="add-autor-btn" onClick={addPersonaRow}>
                  <Plus size={14} /> Agregar otro autor/responsable
                </button>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="editorial">Editorial</label>
                  <input type="text" id="editorial" name="editorial" value={formData.editorial} onChange={handleInputChange} onClick={handleInputClick} />
                </div>
                <div className="form-group">
                  <label htmlFor="lugarPublicacion">Lugar de Pub.</label>
                  <input type="text" id="lugarPublicacion" name="lugarPublicacion" value={formData.lugarPublicacion} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: Madrid" />
                </div>
                <div className="form-group">
                  <label htmlFor="anioPublicacion">Año</label>
                  <input type="number" id="anioPublicacion" name="anioPublicacion" value={formData.anioPublicacion} onChange={handleInputChange} onClick={handleInputClick} min="1000" max={new Date().getFullYear()} />
                </div>
                <div className="form-group">
                  <label htmlFor="edicion">Edición</label>
                  <input type="text" id="edicion" name="edicion" value={formData.edicion} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: 3a. ed." />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="idioma">Idioma</label>
                  <input type="text" id="idioma" name="idioma" value={formData.idioma} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: Español" />
                </div>
                <div className="form-group">
                  <label htmlFor="cabecera">Cabecera</label>
                  <input type="text" id="cabecera" name="cabecera" value={formData.cabecera} onChange={handleInputChange} onClick={handleInputClick} />
                </div>
                <div className="form-group">
                  <label htmlFor="tomoNumero">Tomo/Volumen inicial</label>
                  <input type="text" id="tomoNumero" name="tomoNumero" value={formData.tomoNumero} onChange={handleInputChange} onClick={handleInputClick} placeholder="Único" />
                </div>
              </div>

              {/* Ampliación catalográfica (Bloque 2): datos para las fichas UTN-FRLP */}
              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="numeroClasificacion">N° de clasificación</label>
                  <input type="text" id="numeroClasificacion" name="numeroClasificacion" value={formData.numeroClasificacion} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: 621.317-111" />
                </div>
                <div className="form-group">
                  <label htmlFor="anchoCm">Ancho/altura del libro</label>
                  <input type="text" id="anchoCm" name="anchoCm" value={formData.anchoCm} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: 25 cm" />
                </div>
                <div className="form-group">
                  <label htmlFor="paginacion">Paginación</label>
                  <input type="text" id="paginacion" name="paginacion" value={formData.paginacion} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: 320 p. / pag. varia" />
                </div>
                <div className="form-group">
                  <label htmlFor="ubicacionEstanteria">Clasif. alfanumérica / estantería</label>
                  <input type="text" id="ubicacionEstanteria" name="ubicacionEstanteria" value={formData.ubicacionEstanteria} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: ETRICA h-4" />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="serie">Serie / Colección</label>
                  <input type="text" id="serie" name="serie" value={formData.serie} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: Principles and applications in engineering" />
                </div>
                <div className="form-group">
                  <label htmlFor="temaPrincipal">Tema principal</label>
                  <input type="text" id="temaPrincipal" name="temaPrincipal" value={formData.temaPrincipal} onChange={handleInputChange} onClick={handleInputClick} placeholder="Ej: ELECTRICIDAD" />
                </div>
                <div className="form-group" style={{ gridColumn: 'span 2' }}>
                  <label htmlFor="palabrasClave">Palabras clave</label>
                  <input type="text" id="palabrasClave" name="palabrasClave" value={formData.palabrasClave} onChange={handleInputChange} onClick={handleInputClick} placeholder="Separadas por coma o guion. Ej: MEDICIONES, INSTRUMENTACIÓN" />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="descripcion">Descripción</label>
                  <textarea id="descripcion" name="descripcion" value={formData.descripcion} onChange={handleInputChange} onClick={handleInputClick} rows="4" />
                </div>
              </div>

              <div className="auto-search-section" style={{ marginTop: '1rem', marginBottom: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                <button type="button" className="auto-search-button" onClick={handleAutoSearch} disabled={isSearching} style={{ width: '100%', justifyContent: 'center' }}>
                  <Zap size={16} />
                  {isSearching ? 'Buscando...' : 'Buscar datos por ISBN'}
                </button>
                <p className="auto-search-hint" style={{ textAlign: 'center', marginTop: '0.5rem' }}>
                  Completá el ISBN y hacé clic para autocompletar los datos generales y el/los autor/es.
                </p>
              </div>

              <div className="libros-form-actions">
                <button type="submit" className="submit-button">
                  <Plus size={16} />
                  Registrar Obra
                </button>
                <button type="button" className="cancel-button" onClick={() => setShowForm(false)}>Cancelar</button>
              </div>
            </form>
          </section>
        )}

        <div className="filters-section">
          <div className="search-box">
            <Search size={16} />
            <input 
              type="text" 
              placeholder="Buscar por título, ISBN o autor..." 
              value={searchTerm} 
              onChange={(e) => setSearchTerm(e.target.value)} 
              aria-label="Buscar por título, ISBN o autor"
            />
          </div>
          {/* Filtro por Especialidad / Categoría */}
          <div className="filter-box custom-dropdown">
            <Filter size={16} />
            <button 
              type="button" 
              className="dropdown-trigger" 
              onClick={() => setShowFilterDropdown(!showFilterDropdown)}
              aria-expanded={showFilterDropdown}
              aria-haspopup="listbox"
              aria-label="Filtrar por especialidad o categoría"
            >
              {filterCategoria === 'todas' ? 'Especialidad / Categoría' : filterCategoria}
              <span className="dropdown-arrow" aria-hidden="true">▼</span>
            </button>
            {showFilterDropdown && (
              <div className="dropdown-menu" role="listbox">
                <div className={`dropdown-item ${filterCategoria === 'todas' ? 'active' : ''}`} onClick={() => { setFilterCategoria('todas'); setShowFilterDropdown(false); }} role="option" aria-selected={filterCategoria === 'todas'}>
                  Especialidad / Categoría (todas)
                </div>
                {categoriasDisponibles.map(cat => (
                  <div key={cat} className={`dropdown-item ${filterCategoria === cat ? 'active' : ''}`} onClick={() => { setFilterCategoria(cat); setShowFilterDropdown(false); }} role="option" aria-selected={filterCategoria === cat}>
                    {cat}
                  </div>
                ))}
              </div>
            )}
            {showFilterDropdown && <div className="dropdown-backdrop" onClick={() => setShowFilterDropdown(false)} />}
          </div>
          {/* Búsqueda específica por número de clasificación */}
          <div className="search-box">
            <Hash size={16} />
            <input
              type="text"
              placeholder="N° de clasificación (ej. 621.317-111)"
              value={filterClasificacion}
              onChange={(e) => setFilterClasificacion(e.target.value)}
              aria-label="Buscar por número de clasificación"
            />
          </div>
        </div>

        <section className="table-section">
          <div className="table-header">
            <h3>Catálogo de Obras</h3>
            <span className="count">
              Mostrando {filteredObras.length} {filteredObras.length === 1 ? 'obra' : 'obras'} · {ejemplaresFiltrados} {ejemplaresFiltrados === 1 ? 'ejemplar' : 'ejemplares'} asociados
            </span>
          </div>
          <div className="table-container">
            <table className="libros-table">
              <thead>
                <tr>
                  <th scope="col">Obra</th>
                  <th scope="col">Información</th>
                  <th scope="col">Ejemplares</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filteredObras.map(obra => (
                  <tr key={obra.id}>
                    <td>
                      <div className="libro-info">
                        <BookOpen size={16} />
                        <div>
                          <strong>{obra.titulo}</strong>
                          <div className="libro-author">
                            <User size={12} />
                            {formatearAutores(obra)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="libro-details">
                        {obra.isbn && <div className="detail-item"><Hash size={12} />{obra.isbn}</div>}
                        {obra.editorial && <div className="detail-item"><FileText size={12} />{obra.editorial} {obra.anioPublicacion ? `(${obra.anioPublicacion})` : ''}</div>}
                      </div>
                    </td>
                    <td>
                      <div className="ejemplares-info">
                        <div className="ejemplares-total"><Book size={12} />{obra.cantidadEjemplares || 0} total</div>
                        <div className="ejemplares-disponibles"><CheckCircle size={12} />{obra.ejemplaresDisponibles || 0} disponibles</div>
                      </div>
                    </td>
                    <td>
                      {obra.categoria && <span className="status-badge" style={{ backgroundColor: '#134074' }}><Tag size={12} />{obra.categoria}</span>}
                    </td>
                    <td>
                      <div className="actions">
                        <button className="action-btn view" onClick={() => abrirDetalle(obra)} title="Ver detalles / ejemplares" aria-label={`Ver detalles y ejemplares de ${obra.titulo}`}>
                          <Eye size={14} />
                        </button>
                        <button className="action-btn edit" onClick={() => handleEditClick(obra)} title="Editar obra" aria-label={`Editar obra ${obra.titulo}`}>
                          <Edit size={14} />
                        </button>
                        <button className="action-btn delete" onClick={() => handleEliminar(obra.id)} title="Dar de baja" aria-label={`Dar de baja obra ${obra.titulo}`}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Modal de detalle */}
        {showDetails && selectedObra && (
          <div 
            className="modal-overlay" 
            onClick={() => setShowDetails(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title-detalle"
          >
            <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '640px' }}>
              <div className="modal-header">
                <h3 id="modal-title-detalle">{selectedObra.titulo}</h3>
                <div className="fichas-actions">
                  <button
                    type="button"
                    className="add-autor-btn"
                    onClick={abrirFichasObra}
                    title="Imprimir Ficha de Título y Ficha de Autor de la obra"
                    aria-label={`Imprimir fichas de la obra ${selectedObra.titulo}`}
                  >
                    <Printer size={14} /> Imprimir Fichas de Obra
                  </button>
                  <button className="close-button" onClick={() => setShowDetails(false)} aria-label="Cerrar ventana de detalles">×</button>
                </div>
              </div>
              <div className="modal-body">
                <div className="detail-row"><span className="label">ISBN:</span><span className="value">{selectedObra.isbn}</span></div>
                <div className="detail-row"><span className="label">Autores:</span><span className="value">{formatearAutores(selectedObra)}</span></div>
                {selectedObra.categoria && <div className="detail-row"><span className="label">Categoría:</span><span className="value">{selectedObra.categoria}</span></div>}
                {selectedObra.editorial && <div className="detail-row"><span className="label">Editorial:</span><span className="value">{selectedObra.editorial} {selectedObra.anioPublicacion ? `(${selectedObra.anioPublicacion})` : ''}</span></div>}
                {selectedObra.descripcion && <div className="detail-row"><span className="label">Descripción:</span><span className="value">{selectedObra.descripcion}</span></div>}

                <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <h4 style={{ margin: 0 }}>Tomos y ejemplares</h4>
                    <button type="button" className="add-autor-btn" onClick={() => setShowTomoForm(!showTomoForm)} aria-expanded={showTomoForm}><Plus size={14} /> Agregar tomo</button>
                  </div>

                  {showTomoForm && (
                    <form className="add-ejemplar-form" onSubmit={handleAgregarTomo} style={{ marginBottom: '0.75rem' }}>
                      <input
                        type="text" placeholder='Número/nombre del tomo (ej: "Tomo 2")'
                        value={nuevoTomoNumero}
                        onChange={e => setNuevoTomoNumero(e.target.value)}
                        autoFocus
                        required
                        aria-label="Número o nombre del nuevo tomo"
                      />
                      <button type="submit" className="submit-button" style={{ padding: '0.5rem 1rem' }}><Plus size={14} /> Crear tomo</button>
                    </form>
                  )}

                  {(selectedObra.tomos || []).map(tomo => (
                    <div className="tomo-block" key={tomo.id}>
                      <h4>{tomo.numero}</h4>
                      {(tomo.ejemplares || []).length === 0 && <p style={{ fontSize: '0.85rem', opacity: 0.7 }}>Sin ejemplares cargados todavía.</p>}
                      {(tomo.ejemplares || []).map(ej => (
                        <div key={ej.id}>
                        <div className="ejemplar-row">
                          <span>
                            {ej.numeroInventario} <span style={{ opacity: 0.6 }}>({ej.numeroControl})</span> {ej.ubicacion ? `· ${ej.ubicacion}` : ''}
                            <span className={`badge-ubicacion ${ej.tipoUbicacion === 'sala' ? 'badge-sala' : 'badge-deposito'}`}>
                              {ej.tipoUbicacion === 'sala' ? 'Sala' : 'Depósito'}
                            </span>
                          </span>
                          <span style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              type="button"
                              className="action-btn view"
                              onClick={() => abrirFichasEjemplar(ej.id)}
                              title="Imprimir mini fichas"
                              aria-label={`Imprimir mini fichas del ejemplar ${ej.numeroInventario}`}
                            >
                              <Printer size={14} />
                            </button>
                            <select
                              className="ejemplar-estado-select"
                              value={ej.tipoUbicacion || 'deposito'}
                              onChange={(e) => handleCambiarTipoUbicacion(ej.id, e.target.value)}
                              aria-label={`Tipo de ubicación del ejemplar ${ej.numeroInventario}`}
                            >
                              <option value="deposito">Depósito</option>
                              <option value="sala">Sala</option>
                            </select>
                            <select
                              className="ejemplar-estado-select"
                              value={ej.estado}
                              onChange={(e) => handleCambiarEstadoEjemplar(ej, e.target.value)}
                              style={{ borderColor: getEstadoColor(ej.estado) }}
                              aria-label={`Estado del ejemplar ${ej.numeroInventario}`}
                            >
                              <option value="disponible">Disponible</option>
                              <option value="prestado">Prestado</option>
                              <option value="reservado">Reservado</option>
                              <option value="en_reparacion">En reparación</option>
                              <option value="extraviado">Extraviado</option>
                              <option value="baja">Baja</option>
                            </select>
                          </span>
                        </div>
                        {ej.estado === 'baja' && ej.motivoBaja && (
                          <div style={{ fontSize: '0.78rem', color: '#f87171', margin: '0.1rem 0 0.4rem 1.4rem' }}>
                            Motivo de baja: {ej.motivoBaja}
                          </div>
                        )}
                        </div>
                      ))}
                    </div>
                  ))}

                  <form className="add-ejemplar-form" onSubmit={handleAgregarEjemplar}>
                    {selectedObra.tomos && selectedObra.tomos.length > 1 && (
                      <select value={nuevoEjemplar.tomoId} onChange={e => setNuevoEjemplar(prev => ({ ...prev, tomoId: e.target.value }))} aria-label="Seleccionar tomo">
                        {selectedObra.tomos.map(t => <option key={t.id} value={t.id}>{t.numero}</option>)}
                      </select>
                    )}
                    <input
                      type="text" placeholder="N° de inventario manual"
                      value={nuevoEjemplar.numeroInventario}
                      onChange={e => setNuevoEjemplar(prev => ({ ...prev, numeroInventario: e.target.value }))}
                      required
                      aria-label="Número de inventario manual"
                    />
                    <input
                      type="text" placeholder="Ubicación (opcional)"
                      value={nuevoEjemplar.ubicacion}
                      onChange={e => setNuevoEjemplar(prev => ({ ...prev, ubicacion: e.target.value }))}
                      aria-label="Ubicación física"
                    />
                    <select
                      value={nuevoEjemplar.tipoUbicacion}
                      onChange={e => setNuevoEjemplar(prev => ({ ...prev, tipoUbicacion: e.target.value }))}
                      aria-label="Tipo de circulación"
                    >
                      <option value="deposito">Depósito</option>
                      <option value="sala">Sala</option>
                    </select>
                    <button type="submit" className="submit-button" style={{ padding: '0.5rem 1rem' }}><Plus size={14} /> Agregar ejemplar</button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal de confirmación de baja */}
        {showDeleteConfirm && (
          <div 
            className="modal-overlay" 
            onClick={cancelDelete}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-title"
          >
            <div className="modal-content confirm-modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="confirm-delete-title">Confirmar Baja</h3>
                <button className="close-button" onClick={cancelDelete} aria-label="Cerrar modal">×</button>
              </div>
              <div className="modal-body">
                <div className="confirm-message">
                  <AlertTriangle size={24} color="#ef4444" />
                  <p>¿Dar de baja esta obra?</p>
                  <p className="confirm-warning">Se bloquea si tiene préstamos activos o reservas pendientes. Sus ejemplares disponibles pasarán a estado "baja". No se puede deshacer desde acá.</p>
                </div>
                <div className="form-group" style={{ marginTop: '0.75rem', textAlign: 'left' }}>
                  <label htmlFor="motivo-baja">Motivo de la baja <span style={{ color: "#ef4444" }}>*</span></label>
                  <textarea
                    id="motivo-baja"
                    value={motivoBaja}
                    onChange={(e) => setMotivoBaja(e.target.value)}
                    rows="3"
                    placeholder="Ej: ejemplar extraviado, edición descatalogada, decisión de la colección..."
                    required
                  />
                </div>
                <div className="confirm-actions">
                  <button className="confirm-btn cancel" onClick={cancelDelete}>Cancelar</button>
                  <button className="confirm-btn delete" onClick={confirmDelete}>Dar de baja</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal de baja de ejemplar */}
        {ejemplarABajar && (
          <div
            className="modal-overlay"
            onClick={cancelarBajaEjemplar}
            role="dialog"
            aria-modal="true"
            aria-labelledby="motivo-baja-ejemplar-title"
          >
            <div className="modal-content confirm-modal" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="motivo-baja-ejemplar-title">Baja de ejemplar</h3>
                <button className="close-button" onClick={cancelarBajaEjemplar} aria-label="Cerrar modal de baja de ejemplar">×</button>
              </div>
              <div className="modal-body">
                <div className="confirm-message">
                  <AlertTriangle size={24} color="#ef4444" />
                  <p>¿Dar de baja el ejemplar <strong>{ejemplarABajar.numeroInventario}</strong>?</p>
                  <p className="confirm-warning">El cambio queda registrado en la auditoría con el motivo que indiques.</p>
                </div>
                <div className="form-group" style={{ marginTop: '0.75rem', textAlign: 'left' }}>
                  <label htmlFor="motivo-baja-ejemplar">Motivo de baja del ejemplar <span style={{ color: "#ef4444" }}>*</span></label>
                  <textarea
                    id="motivo-baja-ejemplar"
                    value={motivoBajaEjemplar}
                    onChange={(e) => setMotivoBajaEjemplar(e.target.value)}
                    rows="3"
                    placeholder='Ej: "Deterioro irreparable", "Extravío", "Obsolescencia"'
                    required
                  />
                </div>
                <div className="confirm-actions">
                  <button className="confirm-btn cancel" onClick={cancelarBajaEjemplar}>Cancelar</button>
                  <button className="confirm-btn delete" onClick={confirmarBajaEjemplar}>Dar de baja</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Modal de edición */}
        {showEditModal && obraToEdit && (
          <div 
            className="modal-overlay" 
            onClick={() => setShowEditModal(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-modal-title"
          >
            <div className="modal-content" onClick={e => e.stopPropagation()}>
              <div className="modal-header">
                <h3 id="edit-modal-title">Editar Obra #{obraToEdit.id}</h3>
                <button className="close-button" onClick={() => setShowEditModal(false)} aria-label="Cerrar modal de edición">×</button>
              </div>
              <div className="modal-body">
                <form onSubmit={handleUpdateSubmit} className="libro-form">
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="edit-isbn">ISBN (no editable)</label>
                      <input type="text" id="edit-isbn" value={obraToEdit.isbn} disabled />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-titulo">Título *</label>
                      <input type="text" id="edit-titulo" name="titulo" value={editFormData.titulo} onChange={handleEditInputChange} onClick={handleEditInputClick} required />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-subtitulo">Subtítulo</label>
                      <input type="text" id="edit-subtitulo" name="subtitulo" value={editFormData.subtitulo} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-categoria">Categoría</label>
                      <input type="text" id="edit-categoria" name="categoria" value={editFormData.categoria} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                  </div>

                  <div className="form-row" style={{ display: 'block' }}>
                    <label>Autores / Responsables</label>
                    {editPersonas.map((p, idx) => (
                      <div className="autor-row" key={idx}>
                        <input 
                          type="text" 
                          placeholder="Nombre" 
                          aria-label={`Nombre autor ${idx + 1}`}
                          value={p.nombre} 
                          onChange={e => updateEditPersonaRow(idx, 'nombre', e.target.value)} 
                          onClick={handleEditInputClick} 
                        />
                        <input 
                          type="text" 
                          placeholder="Apellido" 
                          aria-label={`Apellido autor ${idx + 1}`}
                          value={p.apellido} 
                          onChange={e => updateEditPersonaRow(idx, 'apellido', e.target.value)} 
                          onClick={handleEditInputClick} 
                        />
                        <select 
                          value={p.rol} 
                          onChange={e => updateEditPersonaRow(idx, 'rol', e.target.value)}
                          aria-label={`Rol autor ${idx + 1}`}
                        >
                          {ROLES_PERSONA.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                        {editPersonas.length > 1 && (
                          <button type="button" className="remove-autor-btn" onClick={() => removeEditPersonaRow(idx)} aria-label={`Quitar autor ${idx + 1}`}><X size={14} /></button>
                        )}
                      </div>
                    ))}
                    <button type="button" className="add-autor-btn" onClick={addEditPersonaRow}><Plus size={14} /> Agregar otro autor/responsable</button>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="edit-editorial">Editorial</label>
                      <input type="text" id="edit-editorial" name="editorial" value={editFormData.editorial} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-lugarPublicacion">Lugar de Pub.</label>
                      <input type="text" id="edit-lugarPublicacion" name="lugarPublicacion" value={editFormData.lugarPublicacion} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-anioPublicacion">Año</label>
                      <input type="number" id="edit-anioPublicacion" name="anioPublicacion" value={editFormData.anioPublicacion} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-edicion">Edición</label>
                      <input type="text" id="edit-edicion" name="edicion" value={editFormData.edicion} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="edit-idioma">Idioma</label>
                      <input type="text" id="edit-idioma" name="idioma" value={editFormData.idioma} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-cabecera">Cabecera</label>
                      <input type="text" id="edit-cabecera" name="cabecera" value={editFormData.cabecera} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                  </div>

                  {/* Ampliación catalográfica (Bloque 2): datos para las fichas UTN-FRLP */}
                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="edit-numeroClasificacion">N° de clasificación</label>
                      <input type="text" id="edit-numeroClasificacion" name="numeroClasificacion" value={editFormData.numeroClasificacion} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Ej: 621.317-111" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-anchoCm">Ancho/altura del libro</label>
                      <input type="text" id="edit-anchoCm" name="anchoCm" value={editFormData.anchoCm} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Ej: 25 cm" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-paginacion">Paginación</label>
                      <input type="text" id="edit-paginacion" name="paginacion" value={editFormData.paginacion} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Ej: 320 p. / pag. varia" />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-ubicacionEstanteria">Clasif. alfanumérica / estantería</label>
                      <input type="text" id="edit-ubicacionEstanteria" name="ubicacionEstanteria" value={editFormData.ubicacionEstanteria} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Ej: ETRICA h-4" />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="edit-serie">Serie / Colección</label>
                      <input type="text" id="edit-serie" name="serie" value={editFormData.serie} onChange={handleEditInputChange} onClick={handleEditInputClick} />
                    </div>
                    <div className="form-group">
                      <label htmlFor="edit-temaPrincipal">Tema principal</label>
                      <input type="text" id="edit-temaPrincipal" name="temaPrincipal" value={editFormData.temaPrincipal} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Ej: ELECTRICIDAD" />
                    </div>
                    <div className="form-group" style={{ gridColumn: 'span 2' }}>
                      <label htmlFor="edit-palabrasClave">Palabras clave</label>
                      <input type="text" id="edit-palabrasClave" name="palabrasClave" value={editFormData.palabrasClave} onChange={handleEditInputChange} onClick={handleEditInputClick} placeholder="Separadas por coma o guion" />
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                      <label htmlFor="edit-descripcion">Descripción</label>
                      <textarea id="edit-descripcion" name="descripcion" value={editFormData.descripcion} onChange={handleEditInputChange} onClick={handleEditInputClick} rows="4" />
                    </div>
                  </div>

                  <div className="libros-form-actions">
                    <button type="submit" className="submit-button"><CheckCircle size={16} /> Guardar cambios</button>
                    <button type="button" className="cancel-button" onClick={() => setShowEditModal(false)}>Cancelar</button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* Modal de vista previa / impresión de las 3 fichas catalográficas */}
        {showFichasModal && selectedObra && (
          <FichasModal
            key={`${selectedObra.id}-${fichasModo}-${fichaEjemplarSel || 'sin'}`}
            obra={selectedObra}
            modo={fichasModo}
            ejemplarInicialId={fichaEjemplarSel}
            onClose={() => { setShowFichasModal(false); setFichaEjemplarSel(null); }}
          />
        )}
      </main>
    </>
  );
}