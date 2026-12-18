-- N° de tarea de 2Workers en cada solicitud de materiales
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS task_number text;
