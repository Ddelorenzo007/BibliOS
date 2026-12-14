const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseLocalDateStart(dateStr) {
  if (!dateStr || !DATE_INPUT_RE.test(dateStr)) return null;
  const date = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseLocalDateEnd(dateStr) {
  if (!dateStr || !DATE_INPUT_RE.test(dateStr)) return null;
  const date = new Date(`${dateStr}T23:59:59.999`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function toLocalRangeISO(fechaDesde, fechaHasta) {
  const start = parseLocalDateStart(fechaDesde);
  const end = parseLocalDateEnd(fechaHasta);
  return {
    fechaDesde: start ? start.toISOString() : undefined,
    fechaHasta: end ? end.toISOString() : undefined,
  };
}

export function isWithinDateRange(value, fechaDesde, fechaHasta) {
  const start = parseLocalDateStart(fechaDesde);
  const end = parseLocalDateEnd(fechaHasta);
  if (!start && !end) return true;
  if (!value) return false;

  const target = new Date(value);
  if (Number.isNaN(target.getTime())) return false;

  if (start && target < start) return false;
  if (end && target > end) return false;
  return true;
}
