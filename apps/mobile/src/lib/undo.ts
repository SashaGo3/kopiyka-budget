export interface UndoOffer { label: string; undo: () => void; commit?: () => void }

let current: (UndoOffer & { id: number }) | null = null;
let seq = 0;
const listeners = new Set<(o: (UndoOffer & { id: number }) | null) => void>();
const emit = () => { for (const l of listeners) l(current); };

export function offerUndo(o: UndoOffer): void {
  current?.commit?.();
  current = { ...o, id: ++seq };
  emit();
}

export function settleUndo(id: number): void {
  if (current?.id !== id) return;
  current.commit?.();
  current = null;
  emit();
}

export function takeUndo(id: number): void {
  if (current?.id !== id) return;
  const o = current;
  current = null;
  emit();
  o.undo();
}

export function onUndoOffer(l: (o: (UndoOffer & { id: number }) | null) => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
