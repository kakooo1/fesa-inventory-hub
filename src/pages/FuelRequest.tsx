import { useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Fuel, Loader2, Send } from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/contexts/AuthContext';
import { useVehicles } from '@/hooks/useDatabase';
import { FUEL_REQUEST_STATUS, fmtL, useFuelRequests, useRejectFuelRequest, useRequestFuel } from '@/hooks/useFuel';

const num = (s: string) => Number(s.replace(',', '.'));

/** Técnicos y supervisores piden petróleo a bodega. */
export default function FuelRequestPage() {
  const { userProfile } = useAuth();
  const { data: vehicles = [] } = useVehicles();
  const { data: requests = [] } = useFuelRequests();
  const send = useRequestFuel();
  const cancel = useRejectFuelRequest();

  const [vehicleId, setVehicleId] = useState('');
  const [km, setKm] = useState('');
  const [liters, setLiters] = useState('');
  const [note, setNote] = useState('');

  const mine = requests.filter(r => r.requester_id === userProfile?.user_id);
  const vehicle = vehicles.find(v => v.id === vehicleId);
  const kmVal = km === '' ? NaN : num(km);
  const lowKm = vehicle && !isNaN(kmVal) && vehicle.current_km && kmVal < Number(vehicle.current_km);
  const ok = !!vehicleId && !isNaN(kmVal) && kmVal >= 0 && (liters === '' || num(liters) > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    await send.mutateAsync({ vehicleId, odometer: kmVal, liters: liters === '' ? null : num(liters), note });
    setVehicleId(''); setKm(''); setLiters(''); setNote('');
  };

  return (
    <MainLayout>
      <PageHeader title="Pedir petróleo" description="Pide a bodega que cargue petróleo a tu vehículo" />

      <form onSubmit={submit} className="rounded-xl border-2 border-primary/30 bg-card p-4 sm:p-6 mb-8 max-w-2xl space-y-4">
        <div>
          <Label>Vehículo</Label>
          <Select value={vehicleId} onValueChange={setVehicleId}>
            <SelectTrigger className="h-12 text-base"><SelectValue placeholder="Elige la camioneta" /></SelectTrigger>
            <SelectContent>
              {vehicles.map(v => (
                <SelectItem key={v.id} value={v.id}>
                  {v.plate}{v.brand || v.model ? ` · ${[v.brand, v.model].filter(Boolean).join(' ')}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label htmlFor="fr-km">{vehicle?.meter_unit === 'hrs' ? 'Horas actuales (horómetro)' : 'Kilometraje actual (odómetro)'}</Label>
            <Input id="fr-km" type="number" inputMode="numeric" min={0} step="any" value={km} onChange={(e) => setKm(e.target.value)} className="h-12 text-lg" placeholder="Ej: 125430" />
            {vehicle?.current_km ? <p className="text-xs text-muted-foreground mt-1">Último registrado: {fmtL(Number(vehicle.current_km))} {vehicle.meter_unit === 'hrs' ? 'horas' : 'km'}</p> : null}
          </div>
          <div>
            <Label htmlFor="fr-l">Litros que necesitas (opcional)</Label>
            <Input id="fr-l" type="number" inputMode="decimal" min={0} step="any" value={liters} onChange={(e) => setLiters(e.target.value)} className="h-12 text-lg" placeholder="Estanque lleno" />
          </div>
        </div>
        {lowKm && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            El kilometraje es menor que el último registrado. Revisa el número del odómetro.
          </p>
        )}
        <div>
          <Label htmlFor="fr-n">Comentario (opcional)</Label>
          <Input id="fr-n" value={note} onChange={(e) => setNote(e.target.value)} className="h-11" placeholder="Ej: salgo a terreno a las 8:00" />
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
          <p className="text-sm text-muted-foreground">Lo pide: <strong>{userProfile?.name}</strong></p>
          <Button type="submit" size="lg" className="h-12 gap-2 text-base" disabled={!ok || send.isPending}>
            {send.isPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            Pedir petróleo
          </Button>
        </div>
      </form>

      <h2 className="text-xl font-bold mb-3 flex items-center gap-2"><Fuel className="h-5 w-5" /> Mis pedidos</h2>
      {mine.length === 0 ? (
        <p className="text-muted-foreground">Aún no has pedido petróleo.</p>
      ) : (
        <div className="rounded-xl border bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 border-b">
              <tr>
                <th className="px-3 py-2.5 text-left font-medium">N°</th>
                <th className="px-3 py-2.5 text-left font-medium">Fecha</th>
                <th className="px-3 py-2.5 text-left font-medium">Vehículo</th>
                <th className="px-3 py-2.5 text-right font-medium">Km</th>
                <th className="px-3 py-2.5 text-right font-medium">Litros</th>
                <th className="px-3 py-2.5 text-left font-medium">Estado</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {mine.map(r => (
                <tr key={r.id} className="border-b last:border-0">
                  <td className="px-3 py-2.5 font-semibold">{r.folio}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm', { locale: es })}</td>
                  <td className="px-3 py-2.5 font-medium">{r.vehicle_label}</td>
                  <td className="px-3 py-2.5 text-right">{fmtL(r.odometer_km)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {r.status === 'delivered' ? <strong>{fmtL(r.delivered_liters || 0)} L</strong> : r.liters_requested ? `${fmtL(r.liters_requested)} L (pedido)` : 'Lleno'}
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge className={FUEL_REQUEST_STATUS[r.status].cls}>{FUEL_REQUEST_STATUS[r.status].label}</Badge>
                    {r.reject_reason && <p className="text-xs text-muted-foreground mt-1">{r.reject_reason}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {r.status === 'pending' && (
                      <Button variant="ghost" size="sm" disabled={cancel.isPending} onClick={() => { if (confirm('¿Anular este pedido?')) cancel.mutate({ id: r.id }); }}>
                        Anular
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </MainLayout>
  );
}
