import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Droplet, Fuel as FuelIcon, Gauge, Loader2, Plus, Trash2, Truck } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useVehicles, type Vehicle } from '@/hooks/useDatabase';
import {
  efficiencyTo, fmtL, fuelDelta, loadEfficiency, TANK_CAPACITY, tankLevel, useDeleteFuel, useSetTankLevel, useFuelMovements, useRegisterFuel, vehicleStats,
  useFuelRequests, useDeliverFuelRequest, useRejectFuelRequest, FUEL_REQUEST_STATUS,
  useFuelRestocks, useRequestRestock, useDecideRestock, RESTOCK_STATUS,
  type FuelMovement, type FuelRequest,
} from '@/hooks/useFuel';
import { Badge } from '@/components/ui/badge';

const nowLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const num = (s: string) => Number(s.replace(',', '.'));
const isHrs = (v?: Vehicle) => v?.meter_unit === 'hrs';
// Autos y camionetas rinden en km por litro; las máquinas (alzahombre, Yale) en litros por hora.
const effText = (kmPerL: number, v?: Vehicle) => (isHrs(v) ? `${(1 / kmPerL).toFixed(1).replace('.', ',')} L/h` : `${kmPerL.toFixed(1).replace('.', ',')} km/L`);
const vLabel = (v?: Vehicle) => (v ? `${v.plate}${v.brand || v.model ? ` · ${[v.brand, v.model].filter(Boolean).join(' ')}` : ''}` : '');

/* ---------------- Diálogos ---------------- */

function IngresoDialog({ open, onOpenChange, tank }: { open: boolean; onOpenChange: (o: boolean) => void; tank: number }) {
  const reg = useRegisterFuel();
  const suggested = () => String(Math.max(0, Math.round((TANK_CAPACITY - tank) * 100) / 100) || TANK_CAPACITY);
  const [liters, setLiters] = useState(String(TANK_CAPACITY));
  const [when, setWhen] = useState(nowLocal());
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setLiters(suggested()); setWhen(nowLocal()); setNote(''); } }, [open]);
  const ok = num(liters) > 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !reg.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Ingreso de petróleo al estanque</DialogTitle>
          <DialogDescription>Registra cuando llega el camión y se carga el estanque.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
            Ahora hay <b>{fmtL(tank)} L</b> en el estanque · quedará con <b>{fmtL(tank + (ok ? num(liters) : 0))} L</b>
            {tank + (ok ? num(liters) : 0) > TANK_CAPACITY && <span className="text-amber-700"> (pasa los {fmtL(TANK_CAPACITY)} L de capacidad)</span>}
          </div>
          <div>
            <Label htmlFor="in-l">Litros que ingresan</Label>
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
  const [full, setFull] = useState(true);
  useEffect(() => { if (open) { setVehicleId(''); setLiters(''); setOdo(''); setWhen(nowLocal()); setNote(''); setFull(true); } }, [open]);

  const vehicle = vehicles.find(v => v.id === vehicleId);
  const lastOdo = vehicleId ? vehicleStats(vehicleId, moves).lastOdometer ?? (vehicle?.current_km || null) : null;
  const l = num(liters);
  const k = odo === '' ? null : num(odo);
  const ok = !!vehicleId && l > 0 && (k == null || k >= 0);
  const odoLow = k != null && lastOdo != null && k < lastOdo;
  const preview = full && vehicleId && k != null && l > 0 ? efficiencyTo(vehicleId, k, l, moves) : null;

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
              <Label htmlFor="c-k">{isHrs(vehicle) ? 'Horas (horómetro)' : 'Kilometraje (odómetro)'}</Label>
              <Input id="c-k" type="number" inputMode="numeric" min={0} step="any" value={odo} onChange={(e) => setOdo(e.target.value)} className="h-12 text-lg" />
            </div>
          </div>
          {vehicleId && (
            <p className="text-xs text-muted-foreground -mt-2">
              {lastOdo != null ? `Último registrado: ${fmtL(lastOdo)} ${isHrs(vehicle) ? 'horas' : 'km'}.` : 'Primera carga de este equipo.'}
              {' '}Anota {isHrs(vehicle) ? 'las horas' : 'el kilometraje'} para poder calcular el rendimiento.
            </p>
          )}
          {odoLow && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">El valor es menor que el último registrado. Revisa el número.</p>}
          {l > tank && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Es más de lo que queda en el estanque según el sistema. ¿Falta registrar un ingreso?</p>}
          {preview != null && <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">Rendimiento desde la carga completa anterior: <strong>{effText(preview, vehicle)}</strong></p>}
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
            <div>
              <Label htmlFor="c-full" className="text-sm font-medium">¿Se llenó el estanque del vehículo?</Label>
              <p className="text-xs text-muted-foreground">Si no lo llenaron, apágalo: así el rendimiento sale correcto.</p>
            </div>
            <Switch id="c-full" checked={full} onCheckedChange={setFull} />
          </div>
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
                await reg.mutateAsync({ kind: 'carga', liters: l, vehicleId, odometer: k, movedAt: new Date(when).toISOString(), note, full });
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

function DeliverDialog({ req, onClose, tank }: { req: FuelRequest | null; onClose: () => void; tank: number }) {
  const deliver = useDeliverFuelRequest();
  const [liters, setLiters] = useState('');
  const [odo, setOdo] = useState('');
  const [full, setFull] = useState(true);
  useEffect(() => {
    if (req) { setLiters(req.liters_requested ? String(req.liters_requested) : ''); setOdo(String(req.odometer_km)); setFull(!req.liters_requested); }
  }, [req]);
  if (!req) return null;
  const l = num(liters);
  const k = odo === '' ? null : num(odo);
  const ok = l > 0 && (k == null || k >= 0);
  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && !deliver.isPending && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Cargar pedido N° {req.folio}</DialogTitle>
          <DialogDescription>{req.requester_name} · {req.vehicle_label} · quedan {fmtL(tank)} L en el estanque</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="d-l">Litros cargados</Label>
              <Input id="d-l" type="number" inputMode="decimal" min={0} step="any" value={liters} onChange={(e) => setLiters(e.target.value)} className="h-12 text-lg" autoFocus />
            </div>
            <div>
              <Label htmlFor="d-k">Kilometraje</Label>
              <Input id="d-k" type="number" inputMode="numeric" min={0} step="any" value={odo} onChange={(e) => setOdo(e.target.value)} className="h-12 text-lg" />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
            <div>
              <Label htmlFor="d-full" className="text-sm font-medium">¿Se llenó el estanque del vehículo?</Label>
              <p className="text-xs text-muted-foreground">Si no lo llenaron, apágalo: así el rendimiento sale correcto.</p>
            </div>
            <Switch id="d-full" checked={full} onCheckedChange={setFull} />
          </div>
          {req.note && <p className="text-sm text-muted-foreground">Comentario: {req.note}</p>}
          {l > tank && <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">Es más de lo que queda en el estanque según el sistema.</p>}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-11" onClick={onClose} disabled={deliver.isPending}>Cancelar</Button>
            <Button className="h-11 gap-2" disabled={!ok || deliver.isPending}
              onClick={async () => { await deliver.mutateAsync({ id: req.id, liters: l, odometer: k, full }); onClose(); }}>
              {deliver.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar carga
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RestockDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const req = useRequestRestock();
  const [liters, setLiters] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setLiters(''); setNote(''); } }, [open]);
  const n = parseFloat(liters.replace(',', '.'));
  const ok = !isNaN(n) && n > 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Pedir petróleo al administrador</DialogTitle>
          <DialogDescription>El administrador recibe el aviso y aprueba o rechaza la compra.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-base">¿Cuántos litros se necesitan?</Label>
            <Input inputMode="decimal" className="h-12 text-lg" placeholder="Ej: 1000" value={liters} onChange={e => setLiters(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Comentario (opcional)</Label>
            <Input className="h-11" placeholder="Ej: el estanque está bajo 150 L" value={note} onChange={e => setNote(e.target.value)} />
          </div>
          <Button className="w-full h-12 text-base" disabled={!ok || req.isPending}
            onClick={() => req.mutate({ liters: n, note }, { onSuccess: () => onOpenChange(false) })}>
            {req.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Enviar pedido'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NivelDialog({ open, onOpenChange, tank }: { open: boolean; onOpenChange: (o: boolean) => void; tank: number }) {
  const set = useSetTankLevel();
  const [level, setLevel] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (open) { setLevel(String(Math.round(tank * 100) / 100)); setNote(''); } }, [open, tank]);
  const valid = level.trim() !== '' && num(level) >= 0;
  const diff = valid ? num(level) - tank : 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !set.isPending && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>Nivel actual del estanque</DialogTitle>
          <DialogDescription>Escribe cuántos litros hay realmente (medición con varilla o lectura). El sistema guarda la diferencia como un ajuste.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor="lv-l">Litros que hay ahora</Label>
            <Input id="lv-l" type="number" inputMode="decimal" min={0} step="any" value={level} onChange={(e) => setLevel(e.target.value)} className="h-12 text-lg" />
            <p className="text-xs text-muted-foreground mt-1">
              El sistema calcula {fmtL(tank)} L.{' '}
              {valid && diff !== 0 && <b className={diff > 0 ? 'text-green-700' : 'text-red-700'}>Ajuste: {diff > 0 ? '+' : '−'}{fmtL(Math.abs(diff))} L</b>}
              {valid && diff === 0 && 'Coincide, no hay nada que ajustar.'}
            </p>
          </div>
          <div>
            <Label htmlFor="lv-n">Nota (opcional)</Label>
            <Input id="lv-n" placeholder="Ej: saldo inicial, medición con varilla…" value={note} onChange={(e) => setNote(e.target.value)} className="h-11" />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button variant="outline" className="h-11" onClick={() => onOpenChange(false)} disabled={set.isPending}>Cancelar</Button>
            <Button
              className="h-11 gap-2"
              disabled={!valid || diff === 0 || set.isPending}
              onClick={async () => { await set.mutateAsync({ level: num(level), note }); onOpenChange(false); }}
            >
              {set.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar nivel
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
  const isBoss = role === 'admin';

  const { data: moves = [], isLoading } = useFuelMovements();
  const { data: vehicles = [] } = useVehicles();
  const del = useDeleteFuel();
  const { data: fuelRequests = [] } = useFuelRequests();
  const reject = useRejectFuelRequest();
  const pendingReqs = fuelRequests.filter(r => r.status === 'pending');
  const { data: restocks = [] } = useFuelRestocks();
  const decide = useDecideRestock();
  const pendingRestocks = restocks.filter(r => r.status === 'pending');
  const [restockOpen, setRestockOpen] = useState(false);
  const [delivering, setDelivering] = useState<FuelRequest | null>(null);

  const [ingresoOpen, setIngresoOpen] = useState(false);
  const [nivelOpen, setNivelOpen] = useState(false);
  const [cargaOpen, setCargaOpen] = useState(false);
  const [filterVehicle, setFilterVehicle] = useState('all');
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get('tab') === 'compras' ? 'compras' : 'pedidos');

  const tank = useMemo(() => tankLevel(moves), [moves]);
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
            <Button variant="outline" size="lg" className="h-12 gap-2" onClick={() => setNivelOpen(true)}>
              <Gauge className="h-5 w-5" /> Nivel del estanque
            </Button>
          )}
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
            {`Capacidad ${fmtL(TANK_CAPACITY)} L · `}{lastIngreso ? `último ingreso ${fmtL(lastIngreso.liters)} L el ${format(new Date(lastIngreso.moved_at), 'dd/MM/yyyy', { locale: es })}` : 'aún no hay ingresos registrados'}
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
            const withEff = stats.filter(x => x.s.kmPerLiter != null && !isHrs(x.v));
            const km = withEff.reduce((s, x) => s + (x.s.km || 0), 0);
            const l = withEff.reduce((s, x) => s + (x.s.kmPerLiter ? (x.s.km || 0) / x.s.kmPerLiter : 0), 0);
            return (
              <>
                <p className="text-4xl font-bold mt-1">{l > 0 ? (km / l).toFixed(1).replace('.', ',') : '—'} <span className="text-lg font-medium">km/L</span></p>
                <p className="text-xs text-muted-foreground">{withEff.length ? `${withEff.length} vehículo(s) con datos` : 'Se calcula desde la 2ª carga con kilometraje (las máquinas con horómetro se ven aparte)'}</p>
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
            <TabsTrigger value="pedidos">
              Pedidos {pendingReqs.length > 0 && <span className="ml-1.5 rounded-full bg-amber-500 text-white text-xs px-1.5">{pendingReqs.length}</span>}
            </TabsTrigger>
            <TabsTrigger value="compras">
              Compra de petróleo {pendingRestocks.length > 0 && <span className="ml-1.5 rounded-full bg-amber-500 text-white text-xs px-1.5">{pendingRestocks.length}</span>}
            </TabsTrigger>
            <TabsTrigger value="rendimiento">Rendimiento por vehículo</TabsTrigger>
            <TabsTrigger value="movimientos">Movimientos</TabsTrigger>
          </TabsList>

          <TabsContent value="pedidos">
            {pendingReqs.length === 0 && (
              <div className="rounded-xl border-2 border-dashed p-8 text-center mb-4">
                <p className="text-lg font-medium">No hay pedidos de petróleo pendientes</p>
                <p className="text-sm text-muted-foreground">Los técnicos y supervisores piden desde "Pedir petróleo".</p>
              </div>
            )}
            <div className="grid gap-3 mb-6">
              {pendingReqs.map(r => (
                <div key={r.id} className="rounded-xl border-2 border-amber-300 bg-amber-50/50 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1">
                    <p className="font-bold text-lg">{r.vehicle_label} <span className="text-sm font-normal text-muted-foreground">· pedido N° {r.folio}</span></p>
                    <p className="text-sm">
                      Pide <strong>{r.requester_name}</strong> · {isHrs(vehicles.find(x => x.id === r.vehicle_id)) ? 'horas' : 'km'} <strong>{fmtL(r.odometer_km)}</strong> ·{' '}
                      {r.liters_requested ? <strong>{fmtL(r.liters_requested)} L</strong> : 'estanque lleno'}
                    </p>
                    <p className="text-xs text-muted-foreground">{format(new Date(r.created_at), "dd/MM/yyyy 'a las' HH:mm", { locale: es })}{r.note ? ` · ${r.note}` : ''}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" className="h-11" disabled={reject.isPending}
                      onClick={() => { const why = prompt('¿Por qué se rechaza? (opcional)'); if (why !== null) reject.mutate({ id: r.id, reason: why }); }}>
                      Rechazar
                    </Button>
                    <Button className="h-11 gap-2" onClick={() => setDelivering(r)}><FuelIcon className="h-4 w-4" /> Cargar</Button>
                  </div>
                </div>
              ))}
            </div>
            {fuelRequests.some(r => r.status !== 'pending') && (
              <div className="rounded-xl border bg-card overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 border-b">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-medium">N°</th>
                      <th className="px-3 py-2.5 text-left font-medium">Pedido</th>
                      <th className="px-3 py-2.5 text-left font-medium">Quién</th>
                      <th className="px-3 py-2.5 text-left font-medium">Vehículo</th>
                      <th className="px-3 py-2.5 text-right font-medium">Km</th>
                      <th className="px-3 py-2.5 text-right font-medium">Litros</th>
                      <th className="px-3 py-2.5 text-left font-medium">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fuelRequests.filter(r => r.status !== 'pending').slice(0, 50).map(r => (
                      <tr key={r.id} className="border-b last:border-0">
                        <td className="px-3 py-2.5 font-semibold">{r.folio}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm', { locale: es })}</td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{r.requester_name}</td>
                        <td className="px-3 py-2.5 font-medium">{r.vehicle_label}</td>
                        <td className="px-3 py-2.5 text-right">{fmtL(r.odometer_km)}</td>
                        <td className="px-3 py-2.5 text-right">{r.delivered_liters ? fmtL(r.delivered_liters) : '—'}</td>
                        <td className="px-3 py-2.5">
                          <Badge className={FUEL_REQUEST_STATUS[r.status].cls}>{FUEL_REQUEST_STATUS[r.status].label}</Badge>
                          {r.handled_by_name && <p className="text-xs text-muted-foreground mt-1">por {r.handled_by_name}</p>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          <TabsContent value="compras">
            <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
              <p className="text-sm text-muted-foreground">Bodega pide petróleo y el administrador aprueba la compra.</p>
              {(role === 'bodeguero' || isBoss) && (
                <Button className="h-11 gap-2" onClick={() => setRestockOpen(true)}><Plus className="h-4 w-4" /> Pedir petróleo</Button>
              )}
            </div>
            {restocks.length === 0 ? (
              <div className="rounded-xl border-2 border-dashed p-8 text-center">
                <p className="text-lg font-medium">Aún no hay pedidos de compra</p>
              </div>
            ) : (
              <div className="grid gap-3">
                {restocks.slice(0, 50).map(r => (
                  <div key={r.id} className={cn('rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center gap-3', r.status === 'pending' && 'border-2 border-amber-300 bg-amber-50/50')}>
                    <div className="flex-1">
                      <p className="font-bold text-lg">{fmtL(r.liters)} L <span className="text-sm font-normal text-muted-foreground">· pedido N° {r.folio}</span></p>
                      <p className="text-sm">Pide <strong>{r.requested_by_name || 'Bodega'}</strong> · {format(new Date(r.created_at), "dd/MM/yyyy 'a las' HH:mm", { locale: es })}</p>
                      {r.note && <p className="text-xs text-muted-foreground">{r.note}</p>}
                      {r.status !== 'pending' && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {r.decided_by_name ? `por ${r.decided_by_name}` : ''}{r.decided_at ? ` el ${format(new Date(r.decided_at), 'dd/MM/yyyy', { locale: es })}` : ''}{r.decision_note ? ` · ${r.decision_note}` : ''}
                        </p>
                      )}
                    </div>
                    {r.status === 'pending' && isBoss ? (
                      <div className="flex gap-2">
                        <Button variant="outline" className="h-11" disabled={decide.isPending}
                          onClick={() => { const why = prompt('¿Por qué se rechaza? (opcional)'); if (why !== null) decide.mutate({ id: r.id, approve: false, note: why }); }}>
                          Rechazar
                        </Button>
                        <Button className="h-11" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: true })}>Aprobar</Button>
                      </div>
                    ) : (
                      <Badge className={RESTOCK_STATUS[r.status].cls}>{RESTOCK_STATUS[r.status].label}</Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          <TabsContent value="rendimiento">
            <div className="rounded-xl border bg-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 border-b">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-medium">Vehículo</th>
                    <th className="px-3 py-2.5 text-right font-medium">Cargas</th>
                    <th className="px-3 py-2.5 text-right font-medium">Litros</th>
                    <th className="px-3 py-2.5 text-right font-medium">Km u horas</th>
                    <th className="px-3 py-2.5 text-right font-medium">Rendimiento</th>
                    <th className="px-3 py-2.5 text-right font-medium">Último km u horas</th>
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
                          ? <span className="font-bold text-base">{effText(s.kmPerLiter, v)}</span>
                          : <span className="text-muted-foreground text-xs">{s.loads ? 'faltan 2 cargas completas con km' : 'sin cargas'}</span>}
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
                    <th className="px-3 py-2.5 text-right font-medium">Rendimiento</th>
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
                            : m.kind === 'ajuste'
                              ? <span className="font-medium text-amber-700">Ajuste de nivel</span>
                              : <span className="font-medium">Carga a {v?.plate || m.vehicle_label || 'vehículo'}</span>}
                          {m.kind === 'carga' && <span className="ml-2 text-xs text-muted-foreground">{m.full_tank === false ? '(parcial)' : '(llenó)'}</span>}
                          {m.note && <p className="text-xs text-muted-foreground">{m.note}</p>}
                        </td>
                        <td className={cn('px-3 py-2.5 text-right font-semibold', fuelDelta(m) > 0 ? 'text-green-700' : '')}>
                          {fuelDelta(m) > 0 ? '+' : '−'}{fmtL(m.liters)}
                        </td>
                        <td className="px-3 py-2.5 text-right">{m.odometer_km != null ? fmtL(m.odometer_km) : '—'}</td>
                        <td className="px-3 py-2.5 text-right">{eff != null ? effText(eff, v) : '—'}</td>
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

      <IngresoDialog open={ingresoOpen} onOpenChange={setIngresoOpen} tank={tank} />
      <NivelDialog open={nivelOpen} onOpenChange={setNivelOpen} tank={tank} />
      <RestockDialog open={restockOpen} onOpenChange={setRestockOpen} />
      <DeliverDialog req={delivering} onClose={() => setDelivering(null)} tank={tank} />
      <CargaDialog open={cargaOpen} onOpenChange={setCargaOpen} vehicles={vehicles} moves={moves} tank={tank} />
    </MainLayout>
  );
}
