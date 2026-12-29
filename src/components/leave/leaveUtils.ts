// Tipos y cálculos de permisos y vacaciones

export type LeaveKind = 'permiso' | 'vacaciones';
export type LeaveDiscount = 'remuneraciones' | 'horas_extras' | 'vacaciones';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveRequest {
  id: string;
  folio: number;
  requester_id: string | null;
  requester_name: string;
  requester_rut: string | null;
  kind: LeaveKind;
  permit_date: string | null;
  reason: string | null;
  hour_from: string | null;
  hour_to: string | null;
  discount: LeaveDiscount | null;
  vacation_from: string | null;
  vacation_to: string | null;
  days: number;
  status: LeaveStatus;
  worker_signature: string | null;
  admin_signature: string | null;
  admin_comment: string | null;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface WorkerData {
  user_id: string;
  name: string;
  username?: string | null;
  rut?: string | null;
  hire_date?: string | null;
  vacation_days_per_year?: number | null;
  vacation_adjustment?: number | null;
  vacation_adjustment_set_on?: string | null;
  active?: boolean;
}

export const DISCOUNT_LABELS: Record<LeaveDiscount, string> = {
  remuneraciones: 'Descontar remuneraciones',
  horas_extras: 'Descontar horas extras',
  vacaciones: 'Descontar vacaciones',
};

export const STATUS_INFO: Record<LeaveStatus, { label: string; cls: string }> = {
  pending: { label: 'Esperando aprobación', cls: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Aprobado', cls: 'bg-green-100 text-green-800' },
  rejected: { label: 'Rechazado', cls: 'bg-red-100 text-red-800' },
  cancelled: { label: 'Anulado', cls: 'bg-slate-100 text-slate-700' },
};

/** Jornada usada para convertir horas de permiso en días de vacaciones. */
export const WORKDAY_HOURS = 9;

export const folioText = (n: number) => String(n).padStart(6, '0');

export const ymdToDate = (ymd: string) => new Date(`${ymd}T12:00:00`);
export const todayYmd = () => new Date().toLocaleDateString('en-CA');

/** Días hábiles (lunes a viernes) entre dos fechas, ambas incluidas. No descuenta feriados. */
export function businessDays(fromYmd: string, toYmd: string) {
  if (!fromYmd || !toYmd || toYmd < fromYmd) return 0;
  let n = 0;
  const d = ymdToDate(fromYmd);
  const end = ymdToDate(toYmd);
  while (d <= end) {
    const wd = d.getDay();
    if (wd !== 0 && wd !== 6) n++;
    d.setDate(d.getDate() + 1);
  }
  return n;
}

/** Horas entre "HH:MM" y "HH:MM". */
export function hoursBetween(from?: string | null, to?: string | null) {
  if (!from || !to) return 0;
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  const h = (th * 60 + tm - (fh * 60 + fm)) / 60;
  return h > 0 ? h : 0;
}

/** Días de vacaciones que descuenta un permiso con "descontar vacaciones". */
export function permitDaysFromHours(from?: string | null, to?: string | null) {
  const h = hoursBetween(from, to);
  if (h <= 0) return 1; // día completo
  return Math.min(1, Math.round((h / WORKDAY_HOURS) * 100) / 100);
}

/** Meses completos trabajados desde la fecha de ingreso. */
export function fullMonthsSince(hireYmd?: string | null, at = new Date()) {
  if (!hireYmd) return 0;
  const h = ymdToDate(hireYmd);
  let months = (at.getFullYear() - h.getFullYear()) * 12 + (at.getMonth() - h.getMonth());
  if (at.getDate() < h.getDate()) months -= 1;
  return Math.max(0, months);
}

export function seniorityText(hireYmd?: string | null) {
  if (!hireYmd) return 'Sin fecha de ingreso';
  const m = fullMonthsSince(hireYmd);
  const y = Math.floor(m / 12);
  const r = m % 12;
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? 'año' : 'años'}`);
  if (r || !y) parts.push(`${r} ${r === 1 ? 'mes' : 'meses'}`);
  return parts.join(' y ');
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Balance {
  earned: number;     // días de este año laboral (incluye ajuste vigente)
  used: number;       // aprobados en este año laboral
  pending: number;    // por aprobar en este año laboral
  available: number;  // earned - used
  hasHireDate: boolean;
  oneYear: boolean;   // cumple antigüedad mínima de 1 año
  renewsOn: string | null; // próximo aniversario: la cuenta parte de nuevo
}

const toYmd = (d: Date) => d.toLocaleDateString('en-CA');

/** Año laboral que contiene la fecha: desde el último aniversario de ingreso hasta el siguiente. */
export function workYear(hireYmd: string, at = new Date()) {
  const h = ymdToDate(hireYmd);
  const years = Math.floor(fullMonthsSince(hireYmd, at) / 12);
  const anniversary = (n: number) => toYmd(new Date(h.getFullYear() + n, h.getMonth(), h.getDate(), 12));
  return { years, start: anniversary(years), end: anniversary(years + 1) };
}

/** Día en que empieza el permiso o las vacaciones: define a qué año laboral se descuenta. */
export const leaveStart = (r: Pick<LeaveRequest, 'kind' | 'vacation_from' | 'permit_date' | 'created_at'>) =>
  (r.kind === 'vacaciones' ? r.vacation_from : r.permit_date) || r.created_at.slice(0, 10);

/** Ajuste manual vigente en ese año laboral (los de años anteriores no cuentan). */
export function currentAdjustment(worker?: WorkerData, at = new Date()) {
  if (!worker?.hire_date || !worker.vacation_adjustment_set_on) return 0;
  const { start, end } = workYear(worker.hire_date, at);
  const on = worker.vacation_adjustment_set_on;
  return on >= start && on < end ? Number(worker.vacation_adjustment ?? 0) : 0;
}

/**
 * Saldo de vacaciones del año laboral que contiene `at`.
 * En cada aniversario la cuenta vuelve a los días del año (15) y lo no usado no se acumula.
 * Antes de cumplir el primer año se muestra lo proporcional (1,25 por mes).
 */
export function computeBalance(worker: WorkerData | undefined, requests: LeaveRequest[], at = new Date()): Balance {
  const perYear = Number(worker?.vacation_days_per_year ?? 15);
  const year = worker?.hire_date ? workYear(worker.hire_date, at) : null;
  const base = !year ? 0 : year.years >= 1 ? perYear : fullMonthsSince(worker?.hire_date, at) * (perYear / 12);
  const earned = round2(base + currentAdjustment(worker, at));
  const mine = requests.filter(r => {
    if (r.requester_id !== worker?.user_id || !(Number(r.days) > 0)) return false;
    const d = leaveStart(r);
    return !year || (d >= year.start && d < year.end);
  });
  const sum = (s: LeaveStatus) => round2(mine.filter(r => r.status === s).reduce((n, r) => n + Number(r.days), 0));
  const used = sum('approved');
  return {
    earned,
    used,
    pending: sum('pending'),
    available: round2(earned - used),
    hasHireDate: !!year,
    oneYear: !!year && year.years >= 1,
    renewsOn: year?.end ?? null,
  };
}

export const fmtYmd = (ymd: string) => ymdToDate(ymd).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const fmtDays = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return `${String(v).replace('.', ',')} ${Math.abs(v) === 1 ? 'día' : 'días'}`;
};

/** Valida el dígito verificador de un RUT chileno (acepta puntos y guion). */
export function isValidRut(rut: string) {
  const clean = rut.replace(/[.\s-]/g, '').toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(clean)) return false;
  const body = clean.slice(0, -1);
  const dv = clean.slice(-1);
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const res = 11 - (sum % 11);
  const expected = res === 11 ? '0' : res === 10 ? 'K' : String(res);
  return dv === expected;
}

/** 12345678k -> 12.345.678-K */
export function formatRut(rut: string) {
  const clean = rut.replace(/[.\s-]/g, '').toUpperCase();
  if (clean.length < 2) return rut;
  const body = clean.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${body}-${clean.slice(-1)}`;
}

/** Descripción corta de lo pedido, para listas y alertas. */
export function describeLeave(r: Pick<LeaveRequest, 'kind' | 'permit_date' | 'hour_from' | 'hour_to' | 'vacation_from' | 'vacation_to' | 'days'>) {
  const f = (ymd: string) => ymdToDate(ymd).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  if (r.kind === 'vacaciones' && r.vacation_from && r.vacation_to) {
    return `Vacaciones del ${f(r.vacation_from)} al ${f(r.vacation_to)} (${fmtDays(Number(r.days))})`;
  }
  const hours = r.hour_from && r.hour_to ? ` de ${r.hour_from.slice(0, 5)} a ${r.hour_to.slice(0, 5)}` : ' (día completo)';
  return `Permiso el ${r.permit_date ? f(r.permit_date) : '-'}${hours}`;
}
