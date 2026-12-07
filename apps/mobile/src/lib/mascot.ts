import { todayLocal } from "@/lib/dates";

export type Moment = "hello" | "ready" | "coin" | "salary" | "proud" | "worried" | "sleep" | "debt" | "oops";

type Listener = (moment: Moment) => void;
const listeners = new Set<Listener>();

export function onCheer(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function cheer(moment: Moment): void {
  for (const fn of listeners) fn(moment);
}

let lastCoinDay: string | null = null;

export function cheerNewEntry(kind: "expense" | "income"): void {
  if (kind === "income") return cheer("salary");
  const today = todayLocal();
  if (lastCoinDay === today) return;
  lastCoinDay = today;
  cheer("coin");
}
