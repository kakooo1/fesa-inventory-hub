export type VehicleType = 'vehicle' | 'alzahombre' | 'yale' | 'otro';
export type MeterUnit = 'km' | 'hrs';

export const VEHICLE_TYPES: { value: VehicleType; label: string; unit: MeterUnit }[] = [
  { value: 'vehicle', label: 'Vehículo (camioneta, camión…)', unit: 'km' },
  { value: 'alzahombre', label: 'Alzahombre', unit: 'hrs' },
  { value: 'yale', label: 'Yale / grúa horquilla', unit: 'hrs' },
  { value: 'otro', label: 'Otra maquinaria', unit: 'hrs' },
];

export const typeLabel = (t?: string | null) => VEHICLE_TYPES.find(v => v.value === t)?.label.split(' (')[0] ?? 'Vehículo';
export const unitFor = (t?: string | null): MeterUnit => VEHICLE_TYPES.find(v => v.value === t)?.unit ?? 'km';
export const unitName = (u?: string | null) => (u === 'hrs' ? 'horas' : 'km');
export const unitShort = (u?: string | null) => (u === 'hrs' ? 'h' : 'km');
