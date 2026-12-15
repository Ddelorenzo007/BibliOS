// ============================================================================
// Regla de Horario de Verano (receso diciembre – inicio de clases).
// Refleja la regla de negocio del backend (server/db/queries.js ->
// calcularFechaDevolucionPrevista):
// - Receso de verano: del 15 de diciembre al último día de febrero.
// - Préstamos creados en el receso vencen el 1 de marzo (23:59): del año
//   siguiente si se crean en diciembre, o del mismo año si es enero/febrero.
// - Préstamos creados antes del 14 de diciembre cuyo vencimiento (+14 días)
//   caería entre el 15 y el 31 de diciembre se topa al 14 de diciembre (23:59).
// ============================================================================

export const DIA_CORTE_DICIEMBRE = 14;

export function calcularFechaDevolucionPrevista(fecha = new Date()) {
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

// Info para mostrar avisos en el formulario de Nuevo Préstamo
export function obtenerInfoHorarioVerano(fecha = new Date()) {
  const anio = fecha.getFullYear();
  const mes = fecha.getMonth();
  const dia = fecha.getDate();
  const enReceso = (mes === 11 && dia > DIA_CORTE_DICIEMBRE) || mes === 0 || mes === 1;

  const limite = new Date(fecha);
  limite.setDate(limite.getDate() + 14);
  const topadoDiciembre = !enReceso && mes === 11 && dia <= DIA_CORTE_DICIEMBRE
    && limite.getMonth() === 11 && limite.getDate() > DIA_CORTE_DICIEMBRE;

  return {
    enReceso,
    topadoDiciembre,
    fechaDevolucionPrevista: calcularFechaDevolucionPrevista(fecha),
  };
}