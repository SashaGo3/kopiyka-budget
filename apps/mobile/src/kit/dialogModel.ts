export interface DialogButton {
  text?: string;
  style?: "default" | "cancel" | "destructive";
  onPress?: (value?: string) => void;
  isPreferred?: boolean;
}

export interface AlertRequest {
  kind: "alert";
  title: string;
  message?: string;
  buttons: DialogButton[];
}

export interface SheetRequest {
  kind: "sheet";
  title?: string;
  message?: string;
  options: string[];
  cancelIndex?: number;
  destructive: number[];
  disabled: number[];
  onPick: (index: number) => void;
}

export type DialogRequest = (AlertRequest | SheetRequest) & { id: number };

export function alertLayout(buttons: DialogButton[], longest: number): { order: DialogButton[]; stacked: boolean; main: DialogButton | undefined } {
  const cancel = buttons.filter((b) => b.style === "cancel");
  const rest = buttons.filter((b) => b.style !== "cancel");
  const stacked = buttons.length > 2 || longest > STACK_AFTER_CHARS;
  const main = rest.find((b) => b.isPreferred) ?? rest[rest.length - 1];
  return { order: stacked ? [...rest, ...cancel] : [...cancel, ...rest], stacked, main };
}

export const STACK_AFTER_CHARS = 14;

export function scrimAction(req: DialogRequest): (() => void) | null {
  if (req.kind === "sheet") return req.cancelIndex == null ? null : () => req.onPick(req.cancelIndex!);
  const cancel = req.buttons.find((b) => b.style === "cancel");
  return cancel ? () => cancel.onPress?.() : null;
}

export function sheetRows(req: SheetRequest): { index: number; text: string; destructive: boolean; disabled: boolean }[] {
  return req.options.flatMap((text, index) => (index === req.cancelIndex ? [] : [{ index, text, destructive: req.destructive.includes(index), disabled: req.disabled.includes(index) }]));
}

export function createQueue() {
  let items: DialogRequest[] = [];
  let next = 1;
  const listeners = new Set<(top: DialogRequest | undefined) => void>();
  const emit = () => { for (const l of listeners) l(items[0]); };
  return {
    push(req: AlertRequest | SheetRequest): number { const id = next++; items = [...items, { ...req, id }]; emit(); return id; },
    close(id: number): void { items = items.filter((r) => r.id !== id); emit(); },
    top(): DialogRequest | undefined { return items[0]; },
    subscribe(fn: (top: DialogRequest | undefined) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
