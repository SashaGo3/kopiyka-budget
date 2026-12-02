/**
 * What the kit's dialogs and action sheets decide, with no React Native in it (test/kit/dialog.test.ts).
 * `kit/Dialog.tsx` draws them; `Alert` and `ActionSheetIOS` there keep React Native's signatures, so a
 * call site changes only its import.
 */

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

/**
 * The buttons as drawn. Two sit side by side with Cancel on the left, as iOS does; more, or any
 * label too long to share a row, stack with Cancel last (and apart from the rest). The main action —
 * the one marked preferred, else the last that is not Cancel — is the one drawn filled.
 */
export function alertLayout(buttons: DialogButton[], longest: number): { order: DialogButton[]; stacked: boolean; main: DialogButton | undefined } {
  const cancel = buttons.filter((b) => b.style === "cancel");
  const rest = buttons.filter((b) => b.style !== "cancel");
  const stacked = buttons.length > 2 || longest > STACK_AFTER_CHARS;
  const main = rest.find((b) => b.isPreferred) ?? rest[rest.length - 1];
  return { order: stacked ? [...rest, ...cancel] : [...cancel, ...rest], stacked, main };
}

/** A label longer than this does not share a row with another one (Ukrainian runs ~30 % longer). */
export const STACK_AFTER_CHARS = 14;

/** What tapping outside does: the Cancel button's action, or nothing when there is no Cancel. */
export function scrimAction(req: DialogRequest): (() => void) | null {
  if (req.kind === "sheet") return req.cancelIndex == null ? null : () => req.onPick(req.cancelIndex!);
  const cancel = req.buttons.find((b) => b.style === "cancel");
  return cancel ? () => cancel.onPress?.() : null;
}

/** The action sheet's rows: every option but Cancel, which is drawn apart below them. */
export function sheetRows(req: SheetRequest): { index: number; text: string; destructive: boolean; disabled: boolean }[] {
  return req.options.flatMap((text, index) => (index === req.cancelIndex ? [] : [{ index, text, destructive: req.destructive.includes(index), disabled: req.disabled.includes(index) }]));
}

/**
 * One dialog at a time, in the order they were asked for, as iOS does: an alert raised while
 * another is up waits for it.
 */
export function createQueue() {
  let items: DialogRequest[] = [];
  let next = 1;
  const listeners = new Set<(top: DialogRequest | undefined) => void>();
  const emit = () => { for (const l of listeners) l(items[0]); };
  return {
    push(req: AlertRequest | SheetRequest): number { const id = next++; items = [...items, { ...req, id }]; emit(); return id; },
    /** Takes the request off the queue; the caller runs its action once the dialog has gone. */
    close(id: number): void { items = items.filter((r) => r.id !== id); emit(); },
    top(): DialogRequest | undefined { return items[0]; },
    subscribe(fn: (top: DialogRequest | undefined) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
