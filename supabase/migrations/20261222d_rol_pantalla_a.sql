-- Perfil "pantalla": usuario que solo muestra el estado de las solicitudes (para una TV). Se ejecuta aparte.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'pantalla';
