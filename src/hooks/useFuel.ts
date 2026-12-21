import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

export interface FuelMovement {
  id: string;
  kind: 'ingreso' | 'carga' | 'ajuste';
  direction?: number | null;
  liters: number;
  vehicle_id: string | null;
  vehicle_label: string | null;
  odometer_km: number | null;
  full_tank?: boolean | null;
  moved_at: string;
  note: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
}

/** Capacidad de referencia del estanque (se cargan 1000 litros). */
export const TANK_CAPACITY = 1000;

/** Litros que suma (+) o resta (−) un movimiento al estanque. */
export const fuelDelta = (m: Pick<FuelMovement, 'kind' | 'liters' | 'direction'>) =>
  m.kind === 'ingreso' ? m.liters : m.kind === 'carga' ? -m.liters : (m.direction ?? 1) * m.liters;

export const tankLevel = (moves: FuelMovement[]) => moves.reduce((s, m) => s + fuelDelta(m), 0);

export function useSetTankLevel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { level: number; movedAt?: string; note?: string }) => {
      const { error } = await supabase.rpc('set_tank_level' as never, {
        p_level: p.level,
        p_moved_at: p.movedAt ?? new Date().toISOString(),
        p_note: p.note ?? null,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-movements'] });
      toast.success('Nivel del estanque actualizado');
    },
    onError: (e: unknown) => toast.error('No se pudo guardar: ' + ((e as { message?: string })?.message || '')),
  });
}

export function useFuelMovements() {
  return useQuery({
    queryKey: ['fuel-movements'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fuel_movements' as never)
        .select('*')
        .order('moved_at', { ascending: false });
      if (error) throw error;
      return ((data || []) as unknown as FuelMovement[]).map(m => ({
        ...m,
        liters: Number(m.liters),
        odometer_km: m.odometer_km == null ? null : Number(m.odometer_km),
      }));
    },
  });
}

export function useRegisterFuel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: {
      kind: 'ingreso' | 'carga';
      liters: number;
      vehicleId?: string | null;
      odometer?: number | null;
      movedAt?: string;
      note?: string;
      full?: boolean;
    }) => {
      const { error } = await supabase.rpc('register_fuel' as never, {
        p_kind: p.kind,
        p_liters: p.liters,
        p_vehicle_id: p.vehicleId ?? null,
        p_odometer: p.odometer ?? null,
        p_moved_at: p.movedAt ?? new Date().toISOString(),
        p_note: p.note ?? null,
        p_full: p.full ?? true,
      } as never);
      if (error) throw error;
    },
    onSuccess: (_d, p) => {
      qc.invalidateQueries({ queryKey: ['fuel-movements'] });
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success(p.kind === 'ingreso' ? 'Ingreso al estanque registrado' : 'Carga registrada');
    },
    onError: (e: unknown) => toast.error('No se pudo guardar: ' + ((e as { message?: string })?.message || '')),
  });
}

export function useDeleteFuel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('fuel_movements' as never).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-movements'] });
      toast.success('Movimiento eliminado');
    },
    onError: (e: unknown) => toast.error('No se pudo eliminar: ' + ((e as { message?: string })?.message || '')),
  });
}

export interface VehicleFuelStats {
  vehicleId: string;
  loads: number;
  fullLoads: number;          // cargas con kilometraje que llenaron el estanque
  liters: number;
  km: number | null;          // km entre la primera y la última carga completa
  kmPerLiter: number | null;  // rendimiento
  lastOdometer: number | null;
  lastAt: string | null;
}

const isFull = (m: FuelMovement) => m.full_tank !== false;

/**
 * Rendimiento "de estanque lleno a estanque lleno": entre la primera y la última carga que llenó el estanque,
 * km recorridos / litros cargados después de la primera (incluye las cargas parciales de en medio).
 */
export function vehicleStats(vehicleId: string, moves: FuelMovement[]): VehicleFuelStats {
  const loads = moves.filter(m => m.kind === 'carga' && m.vehicle_id === vehicleId);
  const withKm = loads.filter(m => m.odometer_km != null).sort((a, b) => a.odometer_km! - b.odometer_km!);
  const fulls = withKm.filter(isFull);
  let km: number | null = null;
  let kmPerLiter: number | null = null;
  if (fulls.length >= 2) {
    const first = fulls[0].odometer_km!;
    const last = fulls[fulls.length - 1].odometer_km!;
    km = last - first;
    const liters = withKm.filter(m => m.odometer_km! > first && m.odometer_km! <= last).reduce((s, m) => s + m.liters, 0);
    if (km > 0 && liters > 0) kmPerLiter = km / liters;
  }
  const latest = [...loads].sort((a, b) => b.moved_at.localeCompare(a.moved_at))[0];
  return {
    vehicleId,
    loads: loads.length,
    fullLoads: fulls.length,
    liters: loads.reduce((s, m) => s + m.liters, 0),
    km,
    kmPerLiter,
    lastOdometer: withKm.length ? withKm[withKm.length - 1].odometer_km : null,
    lastAt: latest?.moved_at ?? null,
  };
}

/** Rendimiento desde la carga completa anterior hasta una carga completa con este km y litros. */
export function efficiencyTo(vehicleId: string, km: number, liters: number, moves: FuelMovement[], skipId?: string): number | null {
  const loads = moves.filter(x => x.kind === 'carga' && x.vehicle_id === vehicleId && x.odometer_km != null && x.id !== skipId);
  const prev = loads.filter(x => isFull(x) && x.odometer_km! < km).sort((a, b) => b.odometer_km! - a.odometer_km!)[0];
  if (!prev) return null;
  const between = loads.filter(x => x.odometer_km! > prev.odometer_km! && x.odometer_km! < km).reduce((s, x) => s + x.liters, 0);
  const total = between + liters;
  return total > 0 && km > prev.odometer_km! ? (km - prev.odometer_km!) / total : null;
}

/** Rendimiento de una carga completa respecto a la carga completa anterior (las parciales dan "—"). */
export function loadEfficiency(m: FuelMovement, moves: FuelMovement[]): number | null {
  if (m.kind !== 'carga' || m.odometer_km == null || !m.vehicle_id || !isFull(m)) return null;
  return efficiencyTo(m.vehicle_id, m.odometer_km, m.liters, moves, m.id);
}

export const fmtL = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 1 });

/* ---------------- Pedidos de petróleo ---------------- */

export interface FuelRequest {
  id: string;
  folio: number;
  requester_id: string;
  requester_name: string;
  vehicle_id: string | null;
  vehicle_label: string;
  odometer_km: number;
  liters_requested: number | null;
  note: string | null;
  status: 'pending' | 'delivered' | 'rejected' | 'cancelled';
  delivered_liters: number | null;
  handled_by_name: string | null;
  handled_at: string | null;
  reject_reason: string | null;
  created_at: string;
}

export const FUEL_REQUEST_STATUS: Record<FuelRequest['status'], { label: string; cls: string }> = {
  pending: { label: 'Esperando a bodega', cls: 'bg-amber-100 text-amber-900' },
  delivered: { label: 'Cargado', cls: 'bg-green-100 text-green-800' },
  rejected: { label: 'Rechazado', cls: 'bg-red-100 text-red-800' },
  cancelled: { label: 'Anulado', cls: 'bg-slate-100 text-slate-700' },
};

/** Pedidos: cada uno ve los suyos; bodega y administración ven todos (lo filtra la base). */
export function useFuelRequests() {
  return useQuery({
    queryKey: ['fuel-requests'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fuel_requests' as never)
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return ((data || []) as unknown as FuelRequest[]).map(r => ({
        ...r,
        odometer_km: Number(r.odometer_km),
        liters_requested: r.liters_requested == null ? null : Number(r.liters_requested),
        delivered_liters: r.delivered_liters == null ? null : Number(r.delivered_liters),
      }));
    },
    refetchInterval: 60_000,
  });
}

const errMsg = (e: unknown) => (e as { message?: string })?.message || '';

export function useRequestFuel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { vehicleId: string; odometer: number; liters?: number | null; note?: string }) => {
      const { error } = await supabase.rpc('request_fuel' as never, {
        p_vehicle_id: p.vehicleId,
        p_odometer: p.odometer,
        p_liters: p.liters ?? null,
        p_note: p.note ?? null,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-requests'] });
      toast.success('Pedido enviado. Bodega te avisará cuando esté cargado.');
    },
    onError: (e: unknown) => toast.error('No se pudo enviar: ' + errMsg(e)),
  });
}

export function useDeliverFuelRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; liters: number; odometer?: number | null; full?: boolean }) => {
      const { error } = await supabase.rpc('deliver_fuel_request' as never, {
        p_request_id: p.id,
        p_liters: p.liters,
        p_odometer: p.odometer ?? null,
        p_full: p.full ?? true,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-requests'] });
      qc.invalidateQueries({ queryKey: ['fuel-movements'] });
      qc.invalidateQueries({ queryKey: ['vehicles'] });
      toast.success('Carga registrada');
    },
    onError: (e: unknown) => toast.error('No se pudo registrar: ' + errMsg(e)),
  });
}

export function useRejectFuelRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; reason?: string }) => {
      const { error } = await supabase.rpc('reject_fuel_request' as never, {
        p_request_id: p.id,
        p_reason: p.reason ?? null,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-requests'] });
      toast.success('Pedido actualizado');
    },
    onError: (e: unknown) => toast.error('Error: ' + errMsg(e)),
  });
}

// ── Pedidos de compra de petróleo (bodega pide, el administrador aprueba) ──
export interface FuelRestock {
  id: string;
  folio: number;
  liters: number;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  requested_by_name: string | null;
  created_at: string;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
}

export const RESTOCK_STATUS: Record<FuelRestock['status'], { label: string; cls: string }> = {
  pending: { label: 'Esperando al administrador', cls: 'bg-amber-100 text-amber-900' },
  approved: { label: 'Aprobado', cls: 'bg-green-100 text-green-800' },
  rejected: { label: 'Rechazado', cls: 'bg-red-100 text-red-800' },
};

export function useFuelRestocks() {
  return useQuery({
    queryKey: ['fuel-restocks'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fuel_restock_requests' as never)
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return ((data || []) as unknown as FuelRestock[]).map(r => ({ ...r, liters: Number(r.liters) }));
    },
    refetchInterval: 60_000,
  });
}

export function useRequestRestock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { liters: number; note?: string }) => {
      const { error } = await supabase.rpc('request_fuel_restock' as never, { p_liters: p.liters, p_note: p.note ?? null } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel-restocks'] });
      toast.success('Pedido enviado al administrador');
    },
    onError: (e: unknown) => toast.error('No se pudo enviar: ' + errMsg(e)),
  });
}

export function useDecideRestock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id: string; approve: boolean; note?: string }) => {
      const { error } = await supabase.rpc('decide_fuel_restock' as never, { p_id: p.id, p_approve: p.approve, p_note: p.note ?? null } as never);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['fuel-restocks'] });
      toast.success(v.approve ? 'Pedido aprobado' : 'Pedido rechazado');
    },
    onError: (e: unknown) => toast.error('No se pudo guardar: ' + errMsg(e)),
  });
}
