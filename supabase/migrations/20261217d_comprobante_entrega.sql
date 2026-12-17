-- =====================================================================
-- FESA Gestión — Comprobante de entrega con firmas
-- Guarda quién recibió y las firmas (imagen PNG en texto) para poder
-- volver a descargar el comprobante en PDF cuando se necesite.
-- =====================================================================
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS receiver_name TEXT;
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS receiver_signature TEXT;
ALTER TABLE public.material_requests ADD COLUMN IF NOT EXISTS deliverer_signature TEXT;
