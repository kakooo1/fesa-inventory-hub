/** N° visible de una solicitud: correlativo (1, 2, 3…) o, si es antigua, el código corto. */
export function requestNo(r: { id: string; folio?: number | null }): string {
  return r.folio != null ? String(r.folio) : r.id.slice(0, 8).toUpperCase();
}
