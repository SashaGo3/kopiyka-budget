import { activeTrip, budgetPeople, listPeople, type SqlDriver } from "@kopiyka/core";
import { ActionSheetIOS } from "@/kit/Dialog";
import { t } from "@/i18n";

export type FriendsChoice = { with?: "friends" | "later"; people?: string[] };

export function askFriends(db: SqlDriver, answer: (c: FriendsChoice) => void): void {
  const trip = activeTrip(db);
  const live = new Map(listPeople(db).map((x) => [x.id, x.name]));
  if (!live.size) { answer({}); return; }
  const people = budgetPeople(trip?.people).filter((id) => live.has(id));
  const choices: { label: string; pick: FriendsChoice }[] = [
    ...(people.length ? [{ label: t("people.ask.withEvent", { names: people.map((id) => live.get(id)!).join(", ") }), pick: { with: "friends" as const, people } }] : []),
    { label: t("people.ask.friends"), pick: { with: "friends" } },
    { label: t("people.ask.justMe"), pick: {} },
    { label: t("people.ask.later"), pick: { with: "later" } },
  ];
  ActionSheetIOS.showActionSheetWithOptions(
    { title: t("people.ask.title"), message: t("people.ask.body"), options: [...choices.map((c) => c.label), t("common.cancel")], cancelButtonIndex: choices.length },
    (i) => { const c = choices[i]; if (c) answer(c.pick); });
}
