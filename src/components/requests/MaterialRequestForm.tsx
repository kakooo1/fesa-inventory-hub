import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MaterialPicker } from './MaterialPicker';
import { KiloInput } from './KiloInput';
import { isRefrigerant } from '@/lib/refrigerant';
import { LoanOrExchange } from './LoanOrExchange';
import { Plus, Trash2, Check } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useInventoryItems, useCreateMaterialRequest, useEditMaterialRequest, type MaterialRequestWithItems } from '@/hooks/useDatabase';

interface RequestItem {
  material_id: string;
  quantity_requested: number;
  notes?: string;
  is_exchange?: boolean;
}

interface MaterialRequestFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requesterId: string;
  onSuccess?: () => void;
  /** 'material': cosas que se consumen. 'tool': herramientas y cosas que se devuelven (préstamo). */
  mode?: 'material' | 'tool';
  /** Si viene una solicitud pendiente, el formulario sirve para corregirla en vez de crear otra. */
  editing?: MaterialRequestWithItems | null;
}

export const MaterialRequestForm: React.FC<MaterialRequestFormProps> = ({
  open,
  onOpenChange,
  requesterId,
  onSuccess,
  mode = 'material',
  editing = null,
}) => {
  const emptyRow = (): RequestItem => ({ material_id: '', quantity_requested: 1 });
  const [items, setItems] = useState<RequestItem[]>([emptyRow()]);
  const [notes, setNotes] = useState('');
  const [taskNumber, setTaskNumber] = useState('');
  const todayStr = () => new Date().toLocaleDateString('en-CA');
  const plusDaysStr = (d: number) => new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA');
  const [neededBy, setNeededBy] = useState(todayStr());
  const [expectedReturn, setExpectedReturn] = useState(plusDaysStr(7));
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState<{ folio: number | null } | null>(null);
  const navigate = useNavigate();
  const closeAll = (o: boolean) => { if (!o) setSent(null); onOpenChange(o); };
  
  const { data: allItems = [] } = useInventoryItems();
  const isTool = mode === 'tool';
  const materials = allItems.filter(m => (m.category === 'tool' || m.returnable) === isTool);
  const isGas = (item: RequestItem) => isRefrigerant(allItems.find(m => m.id === item.material_id)?.name);
  const createRequest = useCreateMaterialRequest();
  const editRequest = useEditMaterialRequest();

  // Los cambios por desgaste no se devuelven: la fecha solo se pide si hay algún préstamo
  const hasReturnable = isTool && items.some(i => !i.is_exchange);

  useEffect(() => {
    if (open && editing) {
      setItems((editing.material_request_items || []).map(i => ({ material_id: i.material_id, quantity_requested: Number(i.quantity_requested) || 1, notes: i.notes || undefined, is_exchange: !!i.is_exchange })));
      setNotes(editing.notes || '');
      setTaskNumber((editing as { task_number?: string | null }).task_number || '');
      setNeededBy(editing.needed_by || todayStr());
      setExpectedReturn(editing.expected_return || plusDaysStr(7));
    } else if (open) { setItems([emptyRow()]); setNotes(''); setTaskNumber(''); setNeededBy(todayStr()); setExpectedReturn(plusDaysStr(7)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, editing?.id]);

  const addItem = () => {
    setItems([...items, { material_id: '', quantity_requested: 1 }]);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, updates: Partial<RequestItem>) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], ...updates };
    setItems(newItems);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Las filas que quedaron vacías simplemente se ignoran
    const chosen = items.filter(item => item.material_id);
    if (chosen.length === 0) {
      alert('Busca y elige al menos un material');
      return;
    }
    if (chosen.some(item => isGas(item) && !(item.quantity_requested > 0))) {
      alert('Anota cuántos kilos de refrigerante necesitas. Por ejemplo: 2,5');
      return;
    }
    if (chosen.some(item => !isGas(item) && !(item.quantity_requested >= 1))) {
      alert('La cantidad debe ser 1 o más');
      return;
    }

    if (hasReturnable && !expectedReturn) {
      alert('Indica hasta cuándo necesitas la herramienta (fecha de devolución)');
      return;
    }
    if (hasReturnable && expectedReturn && neededBy && expectedReturn < neededBy) {
      alert('La fecha de devolución no puede ser anterior a la fecha en que lo necesitas');
      return;
    }

    setIsLoading(true);
    try {
      if (editing) {
        await editRequest.mutateAsync({
          request_id: editing.id,
          items: chosen,
          notes: notes.trim() || undefined,
          needed_by: neededBy || null,
          expected_return: hasReturnable ? expectedReturn || null : null,
          task_number: taskNumber.trim() || null,
        });
        onOpenChange(false);
        onSuccess?.();
        return;
      }
      const created = await createRequest.mutateAsync({
        requester_id: requesterId,
        items: chosen,
        notes: notes.trim() || undefined,
        needed_by: neededBy || null,
        expected_return: hasReturnable ? expectedReturn || null : null,
        task_number: taskNumber.trim() || null,
      });
      
      // Reset form
      setItems([emptyRow()]);
      setNotes('');
      setTaskNumber('');
      setNeededBy(todayStr());
      setExpectedReturn(plusDaysStr(7));
      setSent({ folio: (created as { folio?: number | null } | null)?.folio ?? null });
      onSuccess?.();
    } catch (error) {
      console.error('Error al crear solicitud:', error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={closeAll}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        {sent ? (
          <div className="text-center py-4" role="status" aria-live="polite">
            <div className="mx-auto mb-4 h-20 w-20 rounded-full bg-green-100 text-green-700 flex items-center justify-center">
              <Check className="h-12 w-12" aria-hidden="true" />
            </div>
            <DialogTitle className="text-2xl">Solicitud enviada</DialogTitle>
            {sent.folio != null && <p className="text-xl mt-2">Tu solicitud es la N° {sent.folio}</p>}
            <p className="text-lg text-muted-foreground mt-2 mb-6">
              Ahora espera la aprobación. Te llegará un aviso al celular cuando avance.
            </p>
            <div className="flex flex-col gap-3">
              <Button size="lg" onClick={() => { closeAll(false); navigate('/material-requests'); }}>Ver mi solicitud</Button>
              <Button size="lg" variant="outline" onClick={() => closeAll(false)}>Volver al inicio</Button>
            </div>
          </div>
        ) : (<>
        <DialogHeader>
          <DialogTitle>{editing ? `Modificar solicitud N° ${editing.folio ?? ''}` : isTool ? 'Pedir herramientas' : 'Pedir materiales'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Items List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="block text-sm font-medium">{isTool ? 'Herramientas que necesitas' : 'Materiales que necesitas'}</label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addItem}
                className="gap-1"
              >
                <Plus className="h-4 w-4" />
                {isTool ? 'Agregar herramienta' : 'Agregar material'}
              </Button>
            </div>

            {items.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground bg-muted/30 rounded-lg">
                Pulsa “{isTool ? 'Agregar herramienta' : 'Agregar material'}” para comenzar.
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((item, index) => (
                  <div key={index} className={isTool ? 'rounded-lg border p-2 space-y-2' : ''}>
                  <div className="flex gap-2 items-end">
                    <div className="flex-1">
                      <MaterialPicker
                        items={materials}
                        value={item.material_id}
                        onChange={(id) => updateItem(index, {
                          material_id: id,
                          // Al pasar de refrigerante (decimales) a otra cosa, volver a un entero
                          ...(isGas(item) && !isGas({ ...item, material_id: id }) ? { quantity_requested: Math.max(1, Math.round(item.quantity_requested) || 1) } : {}),
                        })}
                        takenIds={items.map(i => i.material_id).filter(Boolean)}
                        placeholder={isTool ? 'Buscar herramienta…' : 'Buscar material…'}
                      />
                    </div>
                    <div className={isGas(item) ? 'w-28' : 'w-24'}>
                      {isGas(item) ? (
                        <KiloInput
                          key={`${editing?.id || 'nueva'}-${item.material_id}`}
                          aria-label="Kilos"
                          value={item.quantity_requested}
                          onChange={(kg) => updateItem(index, { quantity_requested: kg })}
                        />
                      ) : (
                      <Input
                        type="number"
                        min={1}
                        value={item.quantity_requested}
                        onChange={(e) => updateItem(index, { quantity_requested: parseInt(e.target.value) || 1 })}
                        placeholder="Cantidad"
                        aria-label="Cantidad"
                        className="h-11 text-base"
                      />
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeItem(index)}
                      className="h-11 w-11 p-0 text-destructive"
                      aria-label="Quitar"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {isGas(item) && (
                    <p className="mt-1 rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-sm text-sky-950">
                      Anota los kilos que crees que vas a usar. Bodega pesa la bombona al salir y al volver.
                    </p>
                  )}
                  {isTool && (
                    <LoanOrExchange
                      value={!!item.is_exchange}
                      onChange={(v) => updateItem(index, { is_exchange: v })}
                      name={materials.find(m => m.id === item.material_id)?.name}
                    />
                  )}
                  </div>
                ))}
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              {isTool ? 'Marca “Es cambio” si te la cambian por una gastada que tienes a cargo. Lleva la gastada a bodega.' : items.some(isGas) ? 'La bombona de refrigerante se devuelve a bodega para pesarla.' : 'Los materiales se gastan: no hay que devolverlos.'}
            </p>
          </div>

          {/* Tarea 2Workers */}
          <div>
            <label className="block text-sm font-medium mb-2" htmlFor="task-2w">N° de tarea 2Workers</label>
            <Input
              id="task-2w"
              inputMode="numeric"
              placeholder="Ej: 15432"
              value={taskNumber}
              onChange={(e) => setTaskNumber(e.target.value)}
              className="h-11 max-w-[260px]"
            />
            <p className="text-sm text-muted-foreground mt-1">El número de la tarea en 2Workers para la que pides el material.</p>
          </div>

          {/* Fechas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium mb-2">¿Para cuándo lo necesitas?</label>
              <Input
                type="date"
                value={neededBy}
                min={todayStr()}
                onChange={(e) => setNeededBy(e.target.value)}
              />
              <p className="text-sm text-muted-foreground mt-1">El día en que necesitas tenerlo en tus manos.</p>
            </div>
            {hasReturnable && (
              <div>
                <label className="block text-sm font-medium mb-2">Fecha de devolución <span className="text-red-600">*</span></label>
                <Input
                  type="date"
                  value={expectedReturn}
                  min={neededBy || todayStr()}
                  onChange={(e) => setExpectedReturn(e.target.value)}
                />
                <p className="text-sm text-muted-foreground mt-1">Las herramientas se prestan: indica cuándo las devuelves.</p>
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-sm font-medium mb-2">Notas (opcional)</label>
            <Textarea
              placeholder="Agrega notas adicionales sobre la solicitud..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => closeAll(false)}
              disabled={isLoading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="lg"
              disabled={isLoading || !items.some(i => i.material_id)}
            >
              {isLoading ? 'Guardando...' : editing ? 'Guardar cambios' : 'Enviar solicitud'}
            </Button>
          </div>
        </form>
        </>)}
      </DialogContent>
    </Dialog>
  );
};
