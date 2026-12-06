import * as Notifications from "expo-notifications";
import { getRow, listRows, listDebts, plannedNotifications, plannedDebtNotifications, plannedDepositNotifications, depositOf, postDueRecurring, formatMinor, DEFAULT_DEBT_NOTIFY_TIME, type RecurringRule } from "@kopiyka/core";
import { mutate } from "@/store";
import { pendingCount } from "./nativeWrites";
import { db } from "@/db";
import { humanDayTime, todayLocal } from "./dates";
import { getPendingReminder, waitDefaultDays } from "./settings";
import { acctName, catName } from "./names";
import { t } from "@/i18n";
import { recurringNotice, recurringNoticeSettled } from "./recurringNotice";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: false, shouldSetBadge: true, shouldShowBanner: true, shouldShowList: true }),
});

export async function syncBadge(): Promise<void> {
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await Notifications.setBadgeCountAsync(pendingCount());
  } catch { }
}

function noticeRow(data: Record<string, unknown> | undefined): string | null {
  if (typeof data?.transaction_id === "string") return data.transaction_id;
  const m = typeof data?.url === "string" ? /^kopiyka:\/\/transaction\/([^/?#]+)$/.exec(data.url) : null;
  return m?.[1] ?? null;
}

export async function dismissSettledPaymentNotices(opened?: string): Promise<void> {
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    const empty = pendingCount() === 0;
    for (const n of shown) {
      if (n.request.content.data?.kind === PENDING_EVENING) { if (empty) await Notifications.dismissNotificationAsync(n.request.identifier); continue; }
      const due = recurringNotice(n.request.content.data);
      if (due) { if (recurringNoticeSettled(due, getRow(db, "recurring_rules", due.rule))) await Notifications.dismissNotificationAsync(n.request.identifier); continue; }
      const many = n.request.content.data?.transaction_ids;
      const ids = Array.isArray(many) ? many.filter((x): x is string => typeof x === "string") : [noticeRow(n.request.content.data)].filter((x): x is string => !!x);
      if (!ids.length) continue;
      const settled = (id: string) => {
        const row = getRow(db, "transactions", id);
        return !row || row.deleted === 1 || row.pending !== 1;
      };
      const openedOne = !!opened && ids.some((id) => id === opened || getRow(db, "transactions", id)?.transfer_id === opened);
      if (openedOne || ids.every(settled)) await Notifications.dismissNotificationAsync(n.request.identifier);
    }
  } catch { }
}

export async function rescheduleRecurringNotifications(): Promise<number> {
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) return 0;
  const rules = listRows(db, "recurring_rules", "deleted=0 AND active=1 AND notify=1") as RecurringRule[];
  const accounts = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a]));
  const cats = new Map(listRows(db, "categories", "1=1").map((c) => [c.id, c]));
  await Notifications.cancelAllScheduledNotificationsAsync();
  const today = todayLocal();
  const plan = plannedNotifications(rules, today, 60, waitDefaultDays()).slice(0, 48);
  let n = 0;
  for (const p of plan) {
    const rule = rules.find((r) => r.id === p.rule_id)!;
    const acc = accounts.get(rule.account_id);
    const cat = rule.category_id ? cats.get(rule.category_id) : undefined;
    const title = rule.payee || (cat ? catName(cat) : null) || t("notify.recurring.fallbackName");
    const amount = acc ? `${formatMinor(Math.abs(rule.amount_minor), acc.currency)} ${acc.currency}` : "";
    const [y, m, d] = p.fire_day.split("-").map(Number) as [number, number, number];
    const [hh, mm] = (rule.time_of_day || "09:00").split(":").map(Number) as [number, number];
    const fireAt = new Date(y, m - 1, d, hh, mm, 0);
    if (fireAt.getTime() < Date.now()) continue;
    const tomorrow = rule.notify_days_before === 1;
    const date = humanDayTime(p.occurrence);
    const body = p.kind === "reminder"
      ? (rule.auto_post
        ? (tomorrow ? t("notify.recurring.willPostTomorrow", { amount }) : t("notify.recurring.willPostOn", { amount, date }))
        : (tomorrow ? t("notify.recurring.dueTomorrow", { amount }) : t("notify.recurring.dueOn", { amount, date })))
      : p.kind === "late"
        ? (rule.auto_post ? t("notify.recurring.lateAuto", { date, amount }) : t("notify.recurring.lateManual", { date }))
        : (rule.auto_post
          ? (acc ? t("notify.recurring.postedTo", { amount, account: acctName(acc) }) : t("notify.recurring.postedToYours", { amount }))
          : t("notify.recurring.dueToday", { amount }));
    const settled = p.kind === "due" || p.kind === "late";
    const url = settled && !rule.auto_post ? `kopiyka://recurring/confirm?id=${rule.id}&occurrence=${p.occurrence}` : settled ? "kopiyka://transactions" : "kopiyka://settings/recurring";
    await Notifications.scheduleNotificationAsync({
      content: { title: t(p.kind === "reminder" ? "notify.recurring.upcoming" : p.kind === "late" ? "notify.recurring.notSeen" : rule.auto_post ? "notify.recurring.posted" : "notify.recurring.due", { name: title }), body, data: { url, ...(rule.auto_post ? null : { rule_id: rule.id, occurrence: p.occurrence }) } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt },
    });
    n++;
  }
  n += await schedulePendingEvenings();
  const debts = listDebts(db, { settled: false });
  const debtPlan = plannedDebtNotifications(debts, today, 60).slice(0, 12);
  for (const p of debtPlan) {
    const debt = debts.find((deb) => deb.id === p.debt_id)!;
    const [y, m, d] = p.fire_day.split("-").map(Number) as [number, number, number];
    const [hh, mm] = (debt.notify_time || DEFAULT_DEBT_NOTIFY_TIME).split(":").map(Number) as [number, number];
    const fireAt = new Date(y, m - 1, d, hh, mm, 0);
    if (fireAt.getTime() < Date.now()) continue;
    const tomorrow = p.kind === "reminder";
    const amount = `${formatMinor(debt.amount_minor, debt.currency)} ${debt.currency}`;
    const person = debt.person;
    const body = debt.direction === "owed_to_me"
      ? t(tomorrow ? "notify.debt.backTomorrow" : "notify.debt.backToday", { amount })
      : t(tomorrow ? "notify.debt.oweTomorrow" : "notify.debt.oweToday", { person, amount });
    await Notifications.scheduleNotificationAsync({
      content: { title: t(tomorrow ? "notify.debt.tomorrowTitle" : "notify.debt.todayTitle", { person }), body, data: { url: "kopiyka://settings/debts" } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt },
    });
    n++;
  }
  const deposits = listRows(db, "accounts", "deleted=0 AND archived=0 AND type='deposit'");
  for (const p of plannedDepositNotifications(deposits, today, 60).slice(0, 4)) {
    const acc = deposits.find((a) => a.id === p.account_id)!;
    const [y, m, d] = p.fire_day.split("-").map(Number) as [number, number, number];
    const fireAt = new Date(y, m - 1, d, 10, 0, 0);
    if (fireAt.getTime() < Date.now()) continue;
    const terms = depositOf(acc)!;
    const name = acctName(acc);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: t(p.kind === "soon" ? "notify.deposit.soonTitle" : "notify.deposit.endsTitle", { name }),
        body: p.kind === "soon" ? t("notify.deposit.soonBody", { date: humanDayTime(terms.ends!) }) : t("notify.deposit.endsBody"),
        data: { url: `kopiyka://accounts/${acc.id}` },
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt },
    });
    n++;
  }
  return n;
}

const PENDING_EVENING = "pending_evening";
const PENDING_EVENINGS = 3;

async function schedulePendingEvenings(): Promise<number> {
  const time = getPendingReminder();
  const count = pendingCount();
  if (!time || !count) return 0;
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  const now = new Date();
  let n = 0;
  for (let day = 0; n < PENDING_EVENINGS; day++) {
    const fireAt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hh, mm, 0);
    if (fireAt.getTime() <= now.getTime()) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `kopiyka.pending.evening.${todayLocal(fireAt)}`,
      content: { title: t("notify.pending.title"), body: t("notify.pending.body", { count }), badge: count, data: { url: "kopiyka://pending", kind: PENDING_EVENING } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: fireAt },
    });
    n++;
  }
  return n;
}

export async function notificationStatus(): Promise<"granted" | "denied" | "undetermined"> {
  const cur = await Notifications.getPermissionsAsync();
  return cur.granted ? "granted" : cur.canAskAgain ? "undetermined" : "denied";
}

export async function ensureNotificationPermission(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const r = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: true } });
  return r.granted;
}

export async function runAutoPosting(): Promise<number> {
  const today = todayLocal();
  const posted = mutate((d) => postDueRecurring(d, today, waitDefaultDays()));
  const n = posted.reduce((a, p) => a + p.days.length, 0);
  const missed = posted.map((p) => ({ ...p, days: p.waited ? p.days : p.days.filter((day) => day < today) })).filter((p) => p.days.length);
  const m = missed.reduce((a, p) => a + p.days.length, 0);
  if (m && (await Notifications.getPermissionsAsync()).granted) {
    const accounts = new Map(listRows(db, "accounts", "1=1").map((a) => [a.id, a]));
    const lines = missed.map((p) => { const a = accounts.get(p.rule.account_id); return `${p.rule.payee ?? t("notify.recurring.missedFallback")} ${a ? formatMinor(Math.abs(p.rule.amount_minor), a.currency) + " " + a.currency : ""}${p.days.length > 1 ? ` ×${p.days.length}` : ""}`; });
    const waited = missed.every((p) => p.waited);
    const title = waited ? t("notify.recurring.neverArrived", { count: m }) : t("notify.recurring.postedMissed", { count: m });
    const body = waited ? t("notify.recurring.neverArrivedBody", { list: lines.join(", ") }) : lines.join(", ");
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url: "kopiyka://transactions" } }, trigger: null });
  }
  return n;
}
