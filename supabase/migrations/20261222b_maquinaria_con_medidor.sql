-- Vehículos y también maquinaria (alzahombre, Yale/grúa horquilla, otros) con su medidor en km u horas.
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'vehicle';
ALTER TABLE public.vehicles ADD COLUMN IF NOT EXISTS meter_unit text NOT NULL DEFAULT 'km';
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_vehicle_type_check;
ALTER TABLE public.vehicles ADD CONSTRAINT vehicles_vehicle_type_check CHECK (vehicle_type IN ('vehicle','alzahombre','yale','otro'));
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_meter_unit_check;
ALTER TABLE public.vehicles ADD CONSTRAINT vehicles_meter_unit_check CHECK (meter_unit IN ('km','hrs'));
