export interface Created { id: string; date: string }

const listeners = new Set<(c: Created) => void>();

export function announceCreated(c: Created): void {
  for (const l of listeners) l(c);
}

export function onCreated(l: (c: Created) => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
