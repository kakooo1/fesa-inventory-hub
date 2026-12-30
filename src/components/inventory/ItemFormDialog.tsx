import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useCreateInventoryItem, useInventoryItems, useUpdateInventoryItem, InventoryItem } from '@/hooks/useDatabase';

const NEW = '__nueva__';
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().toUpperCase();
const plain = (s: string) => clean(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const formSchema = z.object({
  name: z.string().min(1, 'El nombre es requerido').max(100),
  quantity: z.coerce.number().min(0, 'La cantidad no puede ser negativa'),
  unit: z.string().min(1, 'La unidad es requerida'),
  min_stock: z.coerce.number().min(0, 'El stock mínimo debe ser 0 o más'),
  location: z.string().optional().default(''),
  description: z.string().max(500).optional(),
  returnable: z.boolean().default(false),
});

type FormData = z.infer<typeof formSchema>;

interface ItemFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  category: 'material' | 'tool' | 'clothing' | 'epp';
  item?: InventoryItem | null;
}

export function ItemFormDialog({ open, onOpenChange, category, item }: ItemFormDialogProps) {
  const createItem = useCreateInventoryItem();
  const updateItem = useUpdateInventoryItem();
  const isEditing = !!item;

  // Categoría (Ferretería, Gasfitería…): se elige una que ya existe o se escribe una nueva
  const { data: siblings = [] } = useInventoryItems(category);
  const current = item?.subcategory || '';
  const subcats = useMemo(
    () => [...new Set([...siblings.map(i => i.subcategory || ''), current].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [siblings, current],
  );
  const [subcat, setSubcat] = useState('');
  const [newSubcat, setNewSubcat] = useState('');
  const [subcatError, setSubcatError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubcat(current);
    setNewSubcat('');
    setSubcatError(false);
  }, [open, current]);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      quantity: 1,
      unit: 'unidad',
      min_stock: 1,
      location: '',
      description: '',
      returnable: (category as string) === 'tool',
    },
  });

  useEffect(() => {
    if (item) {
      form.reset({
        name: item.name,
        quantity: Number(item.available_quantity),
        unit: item.unit,
        min_stock: item.min_stock,
        location: item.location,
        description: item.description || '',
        returnable: item.returnable ?? (category as string) === 'tool',
      });
    } else {
      form.reset({
        name: '',
        quantity: 1,
        unit: 'unidad',
        min_stock: 1,
        location: '',
        description: '',
        returnable: (category as string) === 'tool',
      });
    }
  }, [item, form, open]);

  const onSubmit = (data: FormData) => {
    let subcategory: string | null = subcat || null;
    if (subcat === NEW) {
      const typed = clean(newSubcat);
      if (!typed) { setSubcatError(true); return; }
      // Si ya existe (aunque la escriban con o sin tilde) se usa esa, para no repetirla
      subcategory = subcats.find(s => plain(s) === plain(typed)) ?? typed;
    }

    if (isEditing && item) {
      const { quantity, ...rest } = data;
      updateItem.mutate({
        id: item.id,
        ...rest,
        subcategory,
        category,
        // Solo si lo cambiaron: así no se pisa una entrega hecha mientras tanto
        ...(quantity !== Number(item.available_quantity) ? { available_quantity: quantity } : {}),
      });
    } else {
      createItem.mutate({
        name: data.name,
        quantity: data.quantity,
        available_quantity: data.quantity,
        unit: data.unit,
        min_stock: data.min_stock,
        location: data.location || '',
        description: data.description || null,
        returnable: data.returnable,
        subcategory,
        category,
      } as never);
    }
    onOpenChange(false);
  };

  const getCategoryLabel = (cat: string) => {
    switch (cat) {
      case 'material': return 'Material';
      case 'tool': return 'Herramienta';
      case 'clothing': return 'Prenda';
      case 'epp': return 'EPP';
      default: return 'Item';
    }
  };

  const title = isEditing 
    ? `Editar ${getCategoryLabel(category)}`
    : `Agregar ${getCategoryLabel(category)}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px] max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre</FormLabel>
                  <FormControl>
                    <Input placeholder="Nombre del artículo" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="space-y-2">
              <label htmlFor="item-subcat" className="text-sm font-medium leading-none">Categoría</label>
              <select
                id="item-subcat"
                value={subcat}
                onChange={(e) => { setSubcat(e.target.value); setSubcatError(false); }}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Sin categoría</option>
                {subcats.map(s => <option key={s} value={s}>{s}</option>)}
                <option value={NEW}>+ Crear categoría nueva…</option>
              </select>
              {subcat === NEW && (
                <Input
                  autoFocus
                  aria-label="Nombre de la categoría nueva"
                  aria-invalid={subcatError}
                  placeholder="Escribe el nombre. Ej: ELECTRICIDAD"
                  maxLength={60}
                  className="h-11 text-base"
                  value={newSubcat}
                  onChange={(e) => { setNewSubcat(e.target.value); setSubcatError(false); }}
                />
              )}
              {subcatError && <p className="text-sm font-medium text-destructive" role="alert">Escribe el nombre de la categoría nueva</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Stock en bodega</FormLabel>
                    <FormControl>
                      <Input type="number" min="0" step="any" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="unit"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Unidad</FormLabel>
                    <FormControl>
                      <Input placeholder="kg, metros, unidad..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <FormField
                control={form.control}
                name="min_stock"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Stock mínimo</FormLabel>
                    <FormControl>
                      <Input type="number" min="0" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="location"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ubicación</FormLabel>
                    <FormControl>
                      <Input placeholder="Bodega A, Estante 1..." {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descripción (opcional)</FormLabel>
                  <FormControl>
                    <Textarea 
                      placeholder="Descripción del artículo..."
                      className="resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="returnable"
              render={({ field }) => (
                <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3">
                  <div>
                    <FormLabel className="text-base">Se devuelve</FormLabel>
                    <p className="text-sm text-muted-foreground">
                      Actívalo si el trabajador debe devolverlo (o devolver lo que sobre) después de usarlo.
                    </p>
                  </div>
                  <FormControl>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </FormControl>
                </FormItem>
              )}
            />

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={createItem.isPending || updateItem.isPending}>
                {isEditing ? 'Guardar cambios' : 'Agregar'}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
