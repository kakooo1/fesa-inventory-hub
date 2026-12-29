-- El stock es uno solo: lo que queda en bodega. "quantity" (el antiguo máximo) pasa a ser siempre igual a available_quantity.
CREATE OR REPLACE FUNCTION public.single_stock() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.quantity := NEW.available_quantity;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS single_stock ON public.inventory_items;
CREATE TRIGGER single_stock BEFORE INSERT OR UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.single_stock();
UPDATE public.inventory_items SET quantity = available_quantity WHERE quantity <> available_quantity;
