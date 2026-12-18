import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Droplet, Fuel as FuelIcon, Gauge, Loader2, Plus, Trash2, Truck } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useVehicles, type Vehicle } from '@/hooks/useDatabase';
import {
  fmtL, loadEfficiency, TANK_CAPACITY, useDeleteFuel, useFuelMovements, useRegisterFuel, vehicleStats,
  type FuelMovement,
} from '@/hooks/useFuel';

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const num = (s: string) => Number(s.replace(',', '.'));
const vLabel = (v?: Vehicle) => (v ? `${v.plate}${v.brand || v.model ? ` · ${[v.brand, v.model].filter(Boolean).join(' ')}` : ''}` : '');

/* ---------------- Diálogos ---------------- */

function IngresoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const reg = useRegisterFuel();
  const [liters, setLiters] = useState(String(TANK_CAPACITY));
  const [when, setWhen] = useState(nowLocal());
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setLiters(String(TANK_CAPACITY)); setWhen(nowLocal()); setNote(''); } }, [open]);
  const ok = num(liters) > 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !reg.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Ingreso de petróleo al estanque</DialogTitle>
          <DialogDescription>Registra cuando llega el camión y se carga el estanque.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="in-l">Litros</Label>
            <Input id="in-l" type="number" inputMode="decimal" min={0} step="any" value={liters} onChange={(e) => setLiters(e.target.value)} className="h-12 text-lg" />
          </div>
          <div>
            <Label htmlFor="in-d">Fecha y hora</Label>
            <Input id="in-d" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-11" />
          </div>
          <div>
            <Label htmlFor="in-n">Nota (opcional)</Label>
            <Input id="in-n" placeholder="Proveedor, N° de guía o factura…" value={note} onChange={(e) => setNote(e.target.value)} className="h-11" />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={reg.isPending}>Cancelar</Button>
            <Button
              className="h-11 gap-2"
              disabled={!ok || reg.isPending}
              onClick={async () => {
                await reg.mutateAsync({ kind: 'ingreso', liters: num(liters), movedAt: new Date(when).toISOString(), note });
                onOpenChange(false);
              }}
            >
              {reg.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar ingreso
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CargaDialog({
  open, onOpenChange, vehicles, moves, tank,
}: { open: boolean; onOpenChange: (o: boolean) => void; vehicles: Vehicle[]; moves: FuelMovement[]; tank: number }) {
  const reg = useRegisterFuel();
  const [vehicleId, setVehicleId] = useState('');
  const [liters, setLiters] = useState('');
  const [odo, setOdo] = useState('');
  const [when, setWhen] = useState(nowLocal());
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setVehicleId(''); setLiters(''); setOdo(''); setWhen(nowLocal()); setNote(''); } }, [open]);

  const vehicle = vehicles.find(v => v.id === vehicleId);
  const lastOdo = vehicleId ? vehicleStats(vehicleId, moves).lastOdometer ?? (vehicle?.current_km || null) : null;
  const l = num(liters);
  const k = odo === '' ? null : num(odo);
  const ok = !!vehicleId && l > 0 && (k == null || k >= 0);
  const odoLow = k != null && lastOdo != null && k < lastOdo;
  const preview = k != null && lastOdo != null && k > lastOdo && l > 0 ? (k - lastOdo) / l : null;

  return (
    <Dialog open={open} onOpenChange={(o) => !reg.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Cargar petróleo a un vehículo</DialogTitle>
          <DialogDescription>Quedan {fmtL(tank)} L en el estanque.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Vehículo</Label>
            <Select value={vehicleId} onValueChange={setVehicleId}>
              <SelectTrigger className="h-12"><SelectValue placeholder="Elige la camioneta" /></SelectTrigger>
              <SelectContent>
                {vehicles.map(v => <SelectItem key={v.id} value={v.id}>{vLabel(v)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="c-l">Litros cargados</Label>
              <Input id="c-l" type="number" inputMode="decimal" min={0} step="any" value={liters} onChange={(e) => setLiters(e.target.value)} className="h-12 text-lg" />
            </div>
            <div>
              <Label htmlFor="c-k">Kilometraje (odómetro)</Label>
              <Input id="c-k" type="number" inputMode="numeric" min={0} step="any" value={odo} onChange={(e) => setOdo(e.target.value)} className="h-12 text-lg" />
            </div>
          </div>
          {vehicleId && (
            <p className="text-xs text-muted-foreground -mt-2">
              {lastOdo != null ? `Último kilometraje registrado: ${fmtL(lastOdo)} km.` : 'Primera carga de este vehículo.'}
              {' '}Anota el kilometraje para poder calcular el rendimiento.
            </p>
          )}
          {odoLow && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">El kilometraje es menor que el último registrado. Revisa el número.</p>}
          {l > tank && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Es más de lo que queda en el estanque según el sistema. ¿Falta registrar un ingreso?</p>}
          {preview != null && <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">Rendimiento desde la carga anterior: <strong>{preview.toFixed(1).replace('.', ',')} km/L</strong></p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="c-d">Fecha y hora</Label>
              <Input id="c-d" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="h-11" />
            </div>
            <div>
              <Label htmlFor="c-n">Conductor / nota</Label>
              <Input id="c-n" value={note} onChange={(e) => setNote(e.target.value)} className="h-11" placeholder="Opcional" />
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={reg.isPending}>Cancelar</Button>
            <Button
              className="h-11 gap-2"
              disabled={!ok || reg.isPending}
              onClick={async () => {
                await reg.mutateAsync({ kind: 'carga', liters: l, vehicleId, odometer: k, movedAt: new Date(when).toISOString(), note });
                onOpenChange(false);
              }}
            >
              {reg.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar carga
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Página ---------------- */

export default function FuelPage() {
  const { userProfile } = useAuth();
  const role = userProfile?.role;
  const canIngreso = (role === 'admin' || role === 'secretaria') || role === 'bodeguero';
  const isAdmin = (role === 'admin' || role === 'secretaria');

  const { data: moves = [], isLoading } = useFuelMovements();
  const { data: vehicles = [] } = useVehicles();
  const del = useDeleteFuel();

  const [ingresoOpen, setIngresoOpen] = useState(false);
  const [cargaOpen, setCargaOpen] = useState(false);
  const [filterVehicle, setFilterVehicle] = useState('all');
  const [tab, setTab] = useState('rendimiento');

  const tank = useMemo(
    () => moves.reduce((s, m) => s + (m.kind === 'ingreso' ? m.liters : -m.liters), 0),
    [moves]
  );
  const monthKey = new Date().toISOString().slice(0, 7);
  const monthLoads = moves.filter(m => m.kind === 'carga' && m.moved_at.slice(0, 7) === monthKey).reduce((s, m) => s + m.liters, 0);
  const lastIngreso = moves.find(m => m.kind === 'ingreso');

  const stats = useMemo(
    () => vehicles.map(v => ({ v, s: vehicleStats(v.id, moves) }))
      .sort((a, b) => b.s.liters - a.s.liters || a.v.plate.localeCompare(b.v.plate)),
    [vehicles, moves]
  );
  const vehicleById = new Map(vehicles.map(v => [v.id, v]));
  const shown = filterVehicle === 'all' ? moves : moves.filter(m => m.vehicle_id === filterVehicle);
  const pct = Math.max(0, Math.min(100, (tank / TANK_CAPACITY) * 100));

  return (
    <MainLayout>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-6">
        <PageHeader title="Petróleo" description="Estanque, cargas a vehículos y rendimiento" />
        <div className="flex flex-col sm:flex-row gap-2">
          {canIngreso && (
            <Button variant="outline" size="lg" className="h-12 gap-2" onClick={() => setIngresoOpen(true)}>
              <Droplet className="h-5 w-5" /> Ingreso al estanque
            </Button>
          )}
          <Button size="lg" className="h-12 gap-2 text-base" onClick={() => setCargaOpen(true)}>
            <Plus className="h-5 w-5" /> Cargar vehículo
          </Button>
        </div>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
        <div className={cn('rounded-xl border-2 p-4', tank < TANK_CAPACITY * 0.15 ? 'border-red-300 bg-red-50' : 'border-primary/30 bg-primary/5')}>
          <p className="text-sm font-semibold flex items-center gap-2"><FuelIcon className="h-4 w-4" /> En el estanque</p>
          <p className="text-4xl font-bold mt-1">{fmtL(tank)} <span className="text-lg font-medium">L</span></p>
          <div className="h-3 rounded-full bg-muted mt-2 overflow-hidden">
            <div className={cn('h-full rounded-full', tank < TANK_CAPACITY * 0.15 ? 'bg-red-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {lastIngreso ? `Último ingreso: ${fmtL(lastIngreso.liters)} L el ${format(new Date(lastIngreso.moved_at), 'dd/MM/yyyy', { locale: es })}` : 'Aún no hay ingresos registrados'}
          </p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-sm font-semibold flex items-center gap-2"><Truck className="h-4 w-4" /> Cargado este mes</p>
          <p className="text-4xl font-bold mt-1">{fmtL(monthLoads)} <span className="text-lg font-medium">L</span></p>
          <p className="text-xs text-muted-foreground">{moves.filter(m => m.kind === 'carga' && m.moved_at.slice(0, 7) === monthKey).length} cargas</p>
        </div>
        <div className="rounded-xl border p-4">
          <p className="text-sm font-semibold flex items-center gap-2"><Gauge className="h-4 w-4" /> Rendimiento promedio</p>
          {(() => {
            const withEff = stats.filter(x => x.s.kmPerLiter != null);
            const km = withEff.reduce((s, x) => s + (x.s.km || 0), 0);
            const l = withEff.reduce((s, x) => s + (x.s.kmPerLiter ? (x.s.km || 0) / x.s.kmPerLiter : 0), 0);
            return (
              <>
                <p className="text-4xl font-bold mt-1">{l > 0 ? (km / l).toFixed(1).replace('.', ',') : '—'} <span className="text-lg font-medium">km/L</span></p>
                <p className="text-xs text-muted-foreground">{withEff.length ? `${withEff.length} vehículo(s) con datos` : 'Se calcula desde la 2ª carga con kilometraje'}</p>
              </>
            );
          })()}
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4">
            <TabsTrigger value="rendimiento">Rendimiento por vehículo</TabsTrigger>
            <TabsTrigger value="movimientos">Movimientos</TabsTrigger>
          </TabsList>

          <TabsContent value="rendimiento">
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">Vehículo</th>
                    <th className="px-3 py-2.5 text-right font-medium">Cargas</th>
                    <th className="px-3 py-2.5 text-right font-medium">Litros</th>
                    <th className="px-3 py-2.5 text-right font-medium">Km recorridos</th>
                    <th className="px-3 py-2.5 text-right font-medium">Rendimiento</th>
                    <th className="px-3 py-2.5 text-right font-medium">Último km</th>
                    <th className="px-3 py-2.5 text-left font-medium">Última carga</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.map(({ v, s }) => (
                    <tr
                      key={v.id}
                      className="border-b last:border-0 hover:bg-muted/30 cursor-pointer"
                      onClick={() => { setFilterVehicle(v.id); setTab('movimientos'); }}
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-semibold">{v.plate}</p>
                        <p className="text-xs text-muted-foreground">{[v.brand, v.model].filter(Boolean).join(' ')}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right">{s.loads}</td>
                      <td className="px-3 py-2.5 text-right">{fmtL(s.liters)}</td>
                      <td className="px-3 py-2.5 text-right">{s.km != null ? fmtL(s.km) : '—'}</td>
                      <td className="px-3 py-2.5 text-right">
                        {s.kmPerLiter != null
                          ? <span className="font-bold text-base">{s.kmPerLiter.toFixed(1).replace('.', ',')} <span className="text-xs font-normal">km/L</span></span>
                          : <span className="text-muted-foreground text-xs">{s.loads ? 'falta otra carga con km' : 'sin cargas'}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right">{s.lastOdometer != null ? fmtL(s.lastOdometer) : '—'}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{s.lastAt ? format(new Date(s.lastAt), 'dd/MM/yyyy HH:mm', { locale: es }) : '—'}</td>
                    </tr>
                  ))}
                  {stats.length === 0 && (
                    <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">No hay vehículos registrados.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              El rendimiento se calcula con el método de estanque lleno: kilómetros entre la primera y la última carga ÷ litros cargados después de la primera.
              Para que sea exacto, llena el estanque de la camioneta en cada carga y anota el kilometraje.
            </p>
          </TabsContent>

          <TabsContent value="movimientos">
            <div className="mb-3 max-w-xs">
              <Select value={filterVehicle} onValueChange={setFilterVehicle}>
                <SelectTrigger className="h-11"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos los movimientos</SelectItem>
                  {vehicles.map(v => <SelectItem key={v.id} value={v.id}>{vLabel(v)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">Fecha</th>
                    <th className="px-3 py-2.5 text-left font-medium">Movimiento</th>
                    <th className="px-3 py-2.5 text-right font-medium">Litros</th>
                    <th className="px-3 py-2.5 text-right font-medium">Kilometraje</th>
                    <th className="px-3 py-2.5 text-right font-medium">km/L</th>
                    <th className="px-3 py-2.5 text-left font-medium">Registró</th>
                    {isAdmin && <th className="px-3 py-2.5" />}
                  </tr>
                </thead>
                <tbody>
                  {shown.map(m => {
                    const eff = loadEfficiency(m, moves);
                    const v = m.vehicle_id ? vehicleById.get(m.vehicle_id) : undefined;
                    return (
                      <tr key={m.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 whitespace-nowrap">{format(new Date(m.moved_at), 'dd/MM/yyyy HH:mm', { locale: es })}</td>
                        <td className="px-3 py-2.5 min-w-[180px]">
                          {m.kind === 'ingreso'
                            ? <span className="font-medium text-green-700">Ingreso al estanque</span>
                            : <span className="font-medium">Carga a {v?.plate || m.vehicle_label || 'vehículo'}</span>}
                          {m.note && <p className="text-xs text-muted-foreground">{m.note}</p>}
                        </td>
                        <td className={cn('px-3 py-2.5 text-right font-semibold', m.kind === 'ingreso' ? 'text-green-700' : '')}>
                          {m.kind === 'ingreso' ? '+' : '−'}{fmtL(m.liters)}
                        </td>
                        <td className="px-3 py-2.5 text-right">{m.odometer_km != null ? fmtL(m.odometer_km) : '—'}</td>
                        <td className="px-3 py-2.5 text-right">{eff != null ? eff.toFixed(1).replace('.', ',') : '—'}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{m.created_by_name || '—'}</td>
                        {isAdmin && (
                          <td className="px-3 py-2.5 text-right">
                            <Button
                              variant="ghost" size="sm" className="text-destructive" aria-label="Eliminar"
                              disabled={del.isPending}
                              onClick={() => { if (confirm('¿Eliminar este movimiento? Se recalcula el estanque y el rendimiento.')) del.mutate(m.id); }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {shown.length === 0 && (
                    <tr><td colSpan={isAdmin ? 7 : 6} className="px-3 py-8 text-center text-muted-foreground">Aún no hay movimientos.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>
        </Tabs>
      )}

      <IngresoDialog open={ingresoOpen} onOpenChange={setIngresoOpen} />
      <CargaDialog open={cargaOpen} onOpenChange={setCargaOpen} vehicles={vehicles} moves={moves} tank={tank} />
    </MainLayout>
  );
}
