import type { MaterialRequestWithItems } from '@/hooks/useDatabase';

type Item = NonNullable<MaterialRequestWithItems['material_request_items']>[number];

/** Refrigerantes (410A, R22, R32…): van por kilos y se pesa la bombona. Misma regla que is_refrigerant() en la base. */
export const isRefrigerant = (name?: string | null) => /^\s*refrigerante(?![\p{L}\p{N}_])/iu.test(name || '');

/** Bombona entregada que todavía no vuelve a pesarse. */
export const cylinderOut = (it: Item) => it.weight_out != null && it.used_kg == null;

/** "2,5" o "2.5" → 2.5. Vacío o inválido → NaN. */
export const parseKg = (s: string) => (s.trim() === '' ? NaN : Math.round(Number(s.trim().replace(',', '.')) * 1000) / 1000);
