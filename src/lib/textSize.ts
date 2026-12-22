const KEY = 'fesa-text-size';
export const TEXT_SIZES = [17, 19, 21] as const;

export function readTextSize(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return (TEXT_SIZES as readonly number[]).includes(v) ? v : TEXT_SIZES[0];
  } catch {
    return TEXT_SIZES[0];
  }
}

export function applyTextSize(px: number) {
  document.documentElement.style.setProperty('--app-font-size', `${px}px`);
}

export function saveTextSize(px: number) {
  try { localStorage.setItem(KEY, String(px)); } catch { /* sin almacenamiento */ }
  applyTextSize(px);
}

export function nextTextSize(current: number): number {
  const i = (TEXT_SIZES as readonly number[]).indexOf(current);
  return TEXT_SIZES[(i + 1) % TEXT_SIZES.length];
}
