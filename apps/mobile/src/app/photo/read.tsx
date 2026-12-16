import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { askFriends } from "@/lib/askFriends";
import { OrderToggle } from "@/components/OrderToggle";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { archivedCategoryIds, inOrder, cachedRateFor, type ItemOrder, folderIds, formatMinor, fromMinor, listRows, payAccountFor, rateOrFallback, receiptPlan, toMinor } from "@kopiyka/core";
import { db } from "@/db";
import { Tap, accountIcon, ButtonText, cardCell } from "@/components/ui";
import { Segmented } from "@/kit/Segmented";
import { Raised } from "@/kit/Raised";
import { useQuery } from "@/store";
import { newPickKey, resolvePick, usePickResult } from "@/store/pick";
import { rereadPhoto, usePhotoReading } from "@/lib/photoText";
import { setReadSheetUp, useShownPhoto } from "@/lib/photoShown";
import { copyToClipboard } from "@/lib/device";
import { acctName, catName } from "@/lib/names";
import { itemsNote } from "@/lib/receiptFill";
import { dayChipLabel, todayLocal } from "@/lib/dates";
import { DISMISS_MS } from "@/lib/nav";
import { C, Extrude, Fonts, R, S, Type, themed } from "@/constants/theme";
import { t } from "@/i18n";
import type { AmountPick } from "@/app/pick/amount";
import type { PhotoSplit } from "@/app/photo/view";

type ItemEdit = { name?: string; price?: number; category_id?: string | null; tag_ids?: string[]; note?: string | null; removed?: boolean };

export default function PhotoRead() {
  const p = useLocalSearchParams<{ uri: string; split?: string; total?: string; currency?: string; category?: string; date?: string; account?: string }>();
  const uri = useShownPhoto(p.uri);
  const reading = usePhotoReading(uri);
  const insets = useSafeAreaInsets();
  useEffect(() => { setReadSheetUp(true); return () => setReadSheetUp(false); }, []);

  const parse = reading.parse && reading.parse.total > 0 ? reading.parse : null;
  const [added, setAdded] = useState<{ name: string; price: number }[]>([]);
  const items = useMemo(() => [...(reading.parse?.items ?? []), ...added], [reading.parse, added]);
  const [tabChoice, setTab] = useState<"text" | "items" | null>(null);
  const tab = tabChoice ?? (items.length ? "items" : "text");
  const busy = reading.status === "reading" || reading.status === "text" || reading.status === "items";

  const cats = useQuery((d) => listRows(d, "categories", "deleted=0"), []);
  const byId = useMemo(() => new Map(cats.map((c) => [c.id, c])), [cats]);
  const pickable = useMemo(() => {
    const folders = folderIds(cats), archived = archivedCategoryIds(cats);
    return new Set(cats.filter((c) => c.kind === "expense" && !folders.has(c.id) && !archived.has(c.id)).map((c) => c.id));
  }, [cats]);
  const tagRows = useQuery((d) => new Map(listRows(d, "tags", "deleted=0").map((x) => [x.id, x])), []);

  const [edits, setEdits] = useState<Map<number, ItemEdit>>(new Map());
  const [day, setDay] = useState<string | null>(null);
  const [totalFix, setTotalFix] = useState<number | null>(null);
  const [order, setOrder] = useState<ItemOrder>("receipt");
  const [keptAt, setKeptAt] = useState<string | null>(null);
  const [readFor, setReadFor] = useState(uri);
  if (readFor !== uri) { setReadFor(uri); setEdits(new Map()); setAdded([]); setDay(null); setTab(null); setTotalFix(null); }
  const edit = (indices: number[], change: ItemEdit) => setEdits((cur) => {
    const n = new Map(cur);
    for (const i of indices) n.set(i, { ...n.get(i), ...change });
    return n;
  });

  const nameOf = (i: number) => edits.get(i)?.name ?? items[i]?.name ?? "";
  const price = (i: number) => edits.get(i)?.price ?? items[i]?.price ?? 0;
  const gone = (i: number) => !!edits.get(i)?.removed;
  const total = totalFix ?? parse?.total ?? 0;
  const itemsSum = items.reduce((a, _, i) => a + (gone(i) ? 0 : price(i)), 0);
  const missing = items.length ? Math.round((total - itemsSum) * 100) / 100 : 0;
  const adds = !items.length || Math.abs(itemsSum - total) < 0.005;
  const assigned = useMemo(() => items.map((_, i) => {
    const e = edits.get(i);
    if (e && "category_id" in e) return e.category_id ?? null;
    const id = reading.cats[i];
    return id && pickable.has(id) ? id : null;
  }), [items, edits, reading.cats, pickable]);

  const groups = useMemo(() => {
    const by = new Map<string | null, number[]>();
    items.forEach((_, i) => { const k = assigned[i] ?? null; by.set(k, [...(by.get(k) ?? []), i]); });
    const keys: (string | null)[] = [...by.keys()].filter((k) => k !== null);
    if (by.has(null)) keys.push(null);
    return keys.map((k) => {
      const indices = by.get(k)!;
      const c = k ? byId.get(k) : undefined;
      return {
        cat: k, indices, color: c?.color ?? "#8e8e93",
        header: keys.length === 1 && k === null ? null : c ? catName(c) : t("photo.read.uncategorized"),
        sum: indices.reduce((a, i) => a + (edits.get(i)?.removed ? 0 : edits.get(i)?.price ?? items[i]?.price ?? 0), 0),
      };
    });
  }, [items, assigned, byId, edits]);

  const mainCat = groups.filter((g) => g.cat !== null).sort((a, b) => b.sum - a.sum)[0]?.cat ?? null;
  const itemCurrency = parse?.currency ?? p.currency ?? "EUR";
  const money = (major: number) => formatMinor(toMinor(major, itemCurrency), itemCurrency);

  const accounts = useQuery((d) => listRows(d, "accounts", "deleted=0 AND archived=0", [], "sort"), []);
  const [payWith, setPayWith] = useState<string | null>(null);
  const suggestedPay = useMemo(() => (parse && itemCurrency !== p.currency ? payAccountFor(db, itemCurrency, p.account ?? null) : p.account ?? null), [parse, itemCurrency, p.currency, p.account]);
  const payId = payWith ?? suggestedPay;
  const payAccount = accounts.find((a) => a.id === payId) ?? null;
  const askAccount = !!parse && !!p.split && accounts.length > 1 && (itemCurrency !== p.currency || payId !== p.account);
  const payCurrency = payAccount?.currency ?? p.currency ?? itemCurrency;
  const cross = payCurrency !== itemCurrency;
  const [fetched, setFetched] = useState<number | null>(null);
  const cachedPayRate = cross ? cachedRateFor(db)(itemCurrency, payCurrency) : 1;
  useEffect(() => {
    if (!askAccount || !cross || cachedPayRate !== null) return;
    let alive = true;
    void rateOrFallback(db, itemCurrency, payCurrency).then((r) => { if (alive) setFetched(r?.rate ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [askAccount, cross, cachedPayRate, itemCurrency, payCurrency]);
  const payRate = cachedPayRate ?? fetched;
  const [payKey] = useState(() => newPickKey("receiptpay"));
  usePickResult<string>(payKey, (v: string) => setPayWith(v));
  const openPay = () => router.push({ pathname: "/pick/account", params: { key: payKey, ...(payId ? { selected: payId } : {}) } });

  const editing = useRef<number[]>([]);
  const [itemKey] = useState(() => newPickKey("receiptitem"));
  usePickResult<AmountPick>(itemKey, (v: AmountPick) => {
    edit(editing.current, { price: fromMinor(v.minor, itemCurrency), category_id: v.category_id, tag_ids: v.tag_ids, note: v.note ?? null });
  });
  const openItem = (i: number, name = nameOf(i), major = price(i)) => {
    editing.current = [i];
    router.push({ pathname: "/pick/amount", params: {
      key: itemKey, title: name, currency: itemCurrency, value: String(toMinor(major, itemCurrency)), kind: "expense",
      category: assigned[i] ?? "", tags: (edits.get(i)?.tag_ids ?? []).join(","), note: edits.get(i)?.note ?? "",
    } });
  };
  const [nameKey] = useState(() => newPickKey("receiptname"));
  const naming = useRef<number | "new" | null>(null);
  usePickResult<string>(nameKey, (v: string) => {
    const target = naming.current;
    naming.current = null;
    if (target === null || !v) return;
    if (target !== "new") { edit([target], { name: v }); return; }
    const index = items.length;
    setAdded((list) => [...list, { name: v, price: 0 }]);
    if (mainCat) edit([index], { category_id: mainCat });
    setTab("items");
    setTimeout(() => openItem(index, v, 0), DISMISS_MS);
  });
  const rename = (i: number | "new") => {
    naming.current = i;
    router.push({ pathname: "/pick/text", params: { key: nameKey, title: t("photo.read.lineName"), value: i === "new" ? "" : nameOf(i) } });
  };
  const [groupKey] = useState(() => newPickKey("receiptgroup"));
  usePickResult<string | null>(groupKey, (v: string | null) => { if (!v?.startsWith("debt:")) edit(editing.current, { category_id: v }); });
  const openGroup = (cat: string | null, indices: number[]) => {
    editing.current = indices;
    router.push({ pathname: "/pick/category", params: { key: groupKey, kind: "expense", selected: cat ?? "" } });
  };

  const readDay = parse?.date && /^\d{4}-\d{2}-\d{2}$/.test(parse.date) ? parse.date : null;
  const shownDay = day ?? readDay ?? p.date ?? todayLocal();
  const [dayKey] = useState(() => newPickKey("receiptday"));
  usePickResult<string>(dayKey, (v: string) => setDay(v));
  const openDay = () => router.push({ pathname: "/pick/date", params: { key: dayKey, selected: shownDay } });

  const [totalKey] = useState(() => newPickKey("receipttotal"));
  usePickResult<number>(totalKey, (v: number) => setTotalFix(fromMinor(v, itemCurrency)));
  const openTotal = () => router.push({ pathname: "/pick/amount", params: { key: totalKey, title: t("photo.read.totalTitle"), currency: itemCurrency, value: String(toMinor(total, itemCurrency)) } });
  const entryTotal = Number(p.total) > 0 ? Number(p.total)
    : parse && p.currency && (!parse.currency || parse.currency === p.currency) ? toMinor(total, p.currency) : 0;
  const canContinue = !!p.split && !!parse;
  const go = () => {
    if (!p.split || !parse) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const kept = items.map((_, i) => i).filter((i) => !gone(i));
    const sorted = kept.map((i) => ({ price: price(i), category_id: assigned[i] ?? null }));
    const plan = receiptPlan(sorted, total, entryTotal, p.category || null);
    const rowOf = new Map(kept.map((i, k) => [i, plan.rowOf[k]]));
    const inGroup = (cat: string | null) => kept.filter((i) => rowOf.get(i) === cat);
    const noteOf = (cat: string | null) => itemsNote(inGroup(cat).map((i) => {
      const n = edits.get(i)?.note;
      return { name: n ? `${nameOf(i)} (${n})` : nameOf(i), price: price(i) };
    }), itemCurrency);
    const tagsOf = (cat: string | null) => [...new Set(inGroup(cat).flatMap((i) => edits.get(i)?.tag_ids ?? []))];
    const linesOf = (cat: string | null) => inGroup(cat).map((i) => ({ name: nameOf(i), price: price(i) }));
    const send = (choice: Pick<PhotoSplit, "with" | "people">) => resolvePick(p.split!, {
      ...choice,
      ...(choice.with === "friends" ? { bill: kept.map((i) => ({ name: nameOf(i), price: price(i) })), receiptTotal: total } : {}),
      category_id: plan.category_id, note: noteOf(plan.category_id), tag_ids: tagsOf(plan.category_id), date: shownDay, basis: plan.basis,
      lines: linesOf(plan.category_id), currency: itemCurrency,
      ...(askAccount && payId ? { account_id: payId } : {}),
      parts: plan.parts.map((x) => ({ ...x, note: noteOf(x.category_id), tag_ids: tagsOf(x.category_id), lines: linesOf(x.category_id) })),
    } satisfies PhotoSplit);
    askFriends(db, send);
  };

  const addLine = () => {
    if (missing < 0.005) { rename("new"); return; }
    const index = items.length;
    setAdded((list) => [...list, { name: t("photo.read.missingName"), price: missing }]);
    if (mainCat) edit([index], { category_id: mainCat });
    setTab("items");
    void Haptics.selectionAsync();
    naming.current = index;
    router.push({ pathname: "/pick/text", params: { key: nameKey, title: t("photo.read.lineName"), value: "" } });
  };
  const addRow = parse ? (
    <Tap onPress={addLine} style={styles.add} accessibilityRole="button"
      accessibilityLabel={missing >= 0.005 ? t("photo.read.addMissing", { amount: `${money(missing)} ${itemCurrency}` }) : t("photo.read.addLine")}>
      <SymbolView name="plus.circle.fill" size={22} tintColor={C.tint} />
      <ButtonText style={styles.addText}>{missing >= 0.005 ? t("photo.read.addMissing", { amount: `${money(missing)} ${itemCurrency}` }) : t("photo.read.addLine")}</ButtonText>
    </Tap>
  ) : null;
  const [copied, setCopied] = useState(false);
  const copyAll = () => {
    if (!copyToClipboard(reading.lines.join("\n"))) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const reread = () => { rereadPhoto(uri); setEdits(new Map()); setAdded([]); setDay(null); setTab(null); setTotalFix(null); };
  const rereadButton = busy ? null : (
    <Tap onPress={reread} style={styles.copy} accessibilityRole="button" accessibilityLabel={t("photo.read.reread")}>
      <SymbolView name="arrow.clockwise" size={14} tintColor={C.tint} />
      <ButtonText style={styles.copyText}>{t("photo.read.reread")}</ButtonText>
    </Tap>
  );

  const nothing = reading.status === "failed" || (reading.status === "done" && !reading.lines.length);
  return (
    <ScrollView style={styles.sheet} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, S.lg) + S.lg }} stickyHeaderIndices={[0]}>
      <View style={styles.head}>
        {parse ? (
          <View style={styles.shopText}>
            <View style={styles.shop}>
              <Text style={styles.shopName}>{parse.merchant}</Text>
              {canContinue ? (
                <View style={styles.goSlot}>
                <Raised onPress={go} tone="accent" size="control" radius={R.pill} haptic="light" style={styles.go} accessibilityRole="button" accessibilityLabel={t("photo.read.continue")}>
                  <ButtonText fit={1} style={styles.goText} maxFontSizeMultiplier={1.3}>{t("photo.read.continue")}</ButtonText>
                </Raised>
                </View>
              ) : null}
            </View>
            <View style={styles.pair}>
              <Tap onPress={openDay} style={[styles.day, styles.half]} accessibilityRole="button" accessibilityLabel={t("photo.read.dayA11y", { day: dayChipLabel(shownDay) })}>
                <SymbolView name="calendar" size={15} tintColor={C.tint} />
                <Text style={styles.dayText}>{dayChipLabel(shownDay)}</Text>
              </Tap>
              <Tap onPress={openTotal} style={[styles.day, styles.half]} accessibilityRole="button" accessibilityLabel={t("photo.read.totalA11y", { amount: `${money(total)} ${itemCurrency}` })}>
                <Text style={[styles.totalText, totalFix !== null && { color: C.tint }]}>{money(total)} {itemCurrency}</Text>
                <SymbolView name="pencil" size={15} tintColor={C.tint} />
              </Tap>
            </View>
            {!adds && keptAt !== `${money(itemsSum)}|${money(total)}` ? (
              <View style={styles.warnBox}>
                <View style={styles.warn}>
                  <SymbolView name="exclamationmark.triangle.fill" size={13} tintColor={C.orange} />
                  <Text style={styles.warnText}>{t("photo.read.itemsSum", { lines: `${money(itemsSum)} ${itemCurrency}`, total: `${money(total)} ${itemCurrency}` })}</Text>
                </View>
                <View style={styles.warnActions}>
                  <Tap onPress={() => setTotalFix(Math.round(itemsSum * 100) / 100)} style={styles.warnButton} accessibilityRole="button" accessibilityLabel={t("photo.read.useLines", { amount: money(itemsSum) })}>
                    <ButtonText style={styles.warnButtonText}>{t("photo.read.useLines", { amount: money(itemsSum) })}</ButtonText>
                  </Tap>
                  <Tap onPress={() => setKeptAt(`${money(itemsSum)}|${money(total)}`)} style={styles.warnButton} accessibilityRole="button" accessibilityLabel={t("photo.read.keepTotal", { amount: money(total) })}>
                    <ButtonText style={styles.warnButtonText}>{t("photo.read.keepTotal", { amount: money(total) })}</ButtonText>
                  </Tap>
                </View>
              </View>
            ) : null}
            {askAccount ? (
              <View style={styles.meta}>
                <Tap onPress={openPay} style={styles.day} accessibilityRole="button" accessibilityLabel={t("photo.read.payA11y", { account: acctName(payAccount) ?? "" })}>
                  <SymbolView name={accountIcon(payAccount?.type ?? "bank")} size={13} tintColor={C.tint} />
                  <Text style={styles.dayText}>{acctName(payAccount)}</Text>
                  <SymbolView name="chevron.down" size={11} tintColor={C.tertiary} />
                </Tap>
                {cross ? <Text style={styles.total}>{payRate ? `≈ ${formatMinor(toMinor(total * payRate, payCurrency), payCurrency)} ${payCurrency}` : t("photo.read.noRate", { currency: payCurrency })}</Text> : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {items.length || (busy && reading.lines.length) ? (
          <View style={styles.tabs}>
            {items.length ? (
              <View style={{ flex: 1 }}>
                <Segmented value={tab} onChange={setTab} options={[
                  { value: "items", label: t("photo.read.items", { count: items.length }) },
                  { value: "text", label: t("photo.read.text") },
                ]} />
              </View>
            ) : <View style={{ flex: 1 }} />}
            {busy ? <ActivityIndicator size="small" /> : items.length && tab === "items" ? <OrderToggle value={order} onChange={setOrder} /> : null}
          </View>
        ) : null}
      </View>

      {nothing ? (
        <View><Text style={styles.empty}>{t("photo.read.noText")}</Text>{rereadButton}</View>
      ) : !reading.lines.length ? (
        <ActivityIndicator size="large" style={{ paddingVertical: S.xxl }} />
      ) : tab === "text" || !items.length ? (
        <View>
          <ReceiptText lines={reading.lines} />
          <View style={styles.actions}>
          <Tap onPress={copyAll} style={styles.copy} accessibilityRole="button" accessibilityLabel={copied ? t("photo.read.copied") : t("photo.read.copyAll")}>
            <SymbolView name={copied ? "checkmark" : "doc.on.doc"} size={14} tintColor={C.tint} />
            <ButtonText style={styles.copyText}>{copied ? t("photo.read.copied") : t("photo.read.copyAll")}</ButtonText>
          </Tap>
          {rereadButton}
          </View>
          {!items.length ? addRow : null}
        </View>
      ) : (
        <View>
          {groups.map((g) => (
            <View key={g.cat ?? "none"}>
              {g.header ? (
                <Tap onPress={() => openGroup(g.cat, g.indices)} style={styles.group} accessibilityRole="button" accessibilityLabel={`${g.header}, ${money(g.sum)} ${itemCurrency}`}>
                  <View style={[styles.dot, { backgroundColor: g.color }]} />
                  <Text style={styles.groupText}>{g.header}</Text>
                  <Text style={styles.groupSum}>{money(g.sum)}</Text>
                </Tap>
              ) : null}
              {inOrder(g.indices, order, price).map((i, n) => {
                const name = nameOf(i);
                const e = edits.get(i);
                const removed = gone(i);
                return (
                  <View key={i} style={[cardCell(n, g.indices.length), styles.itemRow]}>
                    <Tap onPress={() => openItem(i)} disabled={removed} style={[styles.item, removed && styles.removed]} accessibilityRole="button" accessibilityLabel={`${name}, ${money(price(i))} ${itemCurrency}`}
                      accessibilityHint={t("photo.read.priceHint")} accessibilityActions={[{ name: "rename", label: t("photo.read.rename") }]} onAccessibilityAction={() => rename(i)}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Tap onPress={() => rename(i)} disabled={removed} hitSlop={6} style={styles.nameTap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                          <Text style={[styles.itemName, removed && styles.struck, e?.name !== undefined && { color: C.tint }]}>{name}</Text>
                        </Tap>
                        {e?.tag_ids?.length ? <Text style={styles.itemMeta}>{e.tag_ids.map((x) => `#${tagRows.get(x)?.name ?? ""}`).join(" ")}</Text> : null}
                        {e?.note ? <Text style={styles.itemMeta}>{e.note}</Text> : null}
                      </View>
                      <Text style={[styles.price, e?.price !== undefined && { color: C.tint }, removed && styles.struck]}>{money(price(i))}{cross ? <Text style={styles.priceCur}> {itemCurrency}</Text> : null}</Text>
                    </Tap>
                    <Tap onPress={() => edit([i], { removed: !removed })} hitSlop={8} style={styles.remove} accessibilityRole="button"
                      accessibilityLabel={removed ? t("photo.read.restore", { name }) : t("photo.read.remove", { name })}>
                      <SymbolView name={removed ? "arrow.uturn.backward.circle.fill" : "minus.circle.fill"} size={22} tintColor={removed ? C.tint : C.tertiary} />
                    </Tap>
                  </View>
                );
              })}
            </View>
          ))}
          {addRow}
          {rereadButton}
        </View>
      )}
    </ScrollView>
  );
}

const PRICED = /^(.*\S)\s+(-?\d[\d ]*[.,]\d{2}\s?\p{L}?)$/u;
const RULE = /^[-=_*.·•~\s]{4,}$/;
const SUM = /^(suma(?!\s+ptu)|razem|do zap[lł]aty|total|итого|сума|разом)\b/i;
const HEADING = /^(paragon\s+(nie)?fiskalny|e-?paragon)\b/i;

function ReceiptText({ lines }: { lines: string[] }) {
  const heading = lines.findIndex((l) => HEADING.test(l.trim()));
  const headEnd = heading >= 0 ? heading : lines.findIndex((l) => PRICED.test(l.trim()));
  return (
    <View style={styles.paper}>
      {lines.map((raw, i) => {
        const l = raw.trim();
        if (RULE.test(l)) return <View key={i} style={styles.rule} />;
        const sum = SUM.test(l);
        const heading = i === headEnd && HEADING.test(l);
        const m = l.match(PRICED);
        const line = m ? (
          <View style={styles.row}>
            <Text style={[styles.mono, { flex: 1 }, sum && styles.bold]}>{m[1]}</Text>
            <Text style={[styles.mono, sum && styles.bold]}>{m[2]}</Text>
          </View>
        ) : (
          <Text style={[styles.mono, (heading || i < headEnd) && styles.center, (heading || sum) && styles.bold]}>{l}</Text>
        );
        return (
          <View key={i}>
            {heading || sum ? <View style={styles.rule} /> : null}
            {line}
          </View>
        );
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.bgGrouped },
  head: { backgroundColor: C.bgGrouped, paddingHorizontal: S.lg, paddingTop: S.xl, paddingBottom: S.md, gap: S.lg },
  shop: { flexDirection: "row", alignItems: "flex-start", gap: S.md },
  shopName: { fontFamily: Fonts.rounded, color: C.label, fontSize: 20, fontWeight: "700", flex: 1 },
  shopText: { gap: S.md, paddingBottom: S.md },
  meta: { flexDirection: "row", alignItems: "center", gap: S.md },
  pair: { flexDirection: "row", alignItems: "stretch", gap: S.md },
  half: { flex: 1, minHeight: 44, justifyContent: "center" },
  day: { flexDirection: "row", alignItems: "center", gap: S.xs + 2, paddingHorizontal: S.md, paddingVertical: S.xs + 2, minHeight: 32, flexShrink: 1, borderRadius: R.pill, backgroundColor: C.fill },
  dayText: { ...Type.callout, fontWeight: "600", color: C.tint, flexShrink: 1 },
  total: { ...Type.footnote, color: C.secondary, fontVariant: ["tabular-nums"], flexShrink: 1 },
  totalText: { ...Type.callout, color: C.label, fontVariant: ["tabular-nums"], flexShrink: 1 },
  warn: { flexDirection: "row", alignItems: "center", gap: S.xs + 2 },
  warnBox: { gap: S.sm },
  warnActions: { flexDirection: "row", flexWrap: "wrap", gap: S.sm },
  warnButton: { minHeight: 44, paddingHorizontal: S.md, borderRadius: R.md, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  warnButtonText: { ...Type.callout, color: C.tint },
  warnText: { ...Type.footnote, color: C.orange, flexShrink: 1 },
  itemRow: { flexDirection: "row", alignItems: "center", paddingRight: S.md },
  remove: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  removed: { opacity: 0.4 },
  struck: { textDecorationLine: "line-through" },
  priceCur: { ...Type.footnote, color: C.secondary },
  goSlot: { flexShrink: 0, alignSelf: "flex-start", flexDirection: "row", alignItems: "flex-start" },
  go: { paddingHorizontal: S.lg, paddingVertical: S.md, justifyContent: "center", marginRight: Extrude.control.x, marginBottom: Extrude.control.y },
  goText: { ...Type.headline, color: C.onTint },
  tabs: { flexDirection: "row", alignItems: "center", gap: S.md },
  empty: { ...Type.body, color: C.secondary, paddingVertical: S.xl, textAlign: "center" },
  group: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingTop: S.lg, paddingBottom: S.sm, paddingHorizontal: S.xl, minHeight: 44 },
  groupText: { ...Type.section, color: C.secondary, flex: 1 },
  groupSum: { ...Type.footnote, color: C.secondary, fontVariant: ["tabular-nums"] },
  dot: { width: 8, height: 8, borderRadius: 4 },
  item: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.md, paddingVertical: S.md, paddingLeft: S.lg, minHeight: 52 },
  itemName: { ...Type.body, fontFamily: Fonts.rounded, color: C.label },
  itemMeta: { ...Type.footnote, color: C.secondary },
  price: { ...Type.body, fontFamily: Fonts.rounded, fontWeight: "600", color: C.label, fontVariant: ["tabular-nums"] },
  paper: { marginHorizontal: S.lg, marginTop: S.sm, paddingVertical: S.lg, paddingHorizontal: S.lg, borderRadius: R.md, backgroundColor: C.card, gap: 2 },
  row: { flexDirection: "row", gap: S.md },
  mono: { color: C.label, fontFamily: Fonts.mono, fontSize: 13, lineHeight: 19 },
  center: { textAlign: "center" },
  bold: { fontFamily: Fonts.rounded, fontWeight: "700" },
  rule: { borderBottomWidth: 1, borderStyle: "dashed", borderColor: C.tertiary, marginVertical: 6 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: S.sm },
  copy: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, alignSelf: "center", paddingHorizontal: S.lg, paddingVertical: S.sm, minHeight: 36, borderRadius: R.pill, backgroundColor: C.fill, marginTop: S.md },
  nameTap: { alignSelf: "flex-start" },
  add: { flexDirection: "row", alignItems: "center", gap: S.md, minHeight: 52, marginHorizontal: S.lg, marginTop: S.md, paddingHorizontal: S.lg, borderRadius: R.card, backgroundColor: C.card },
  addText: { ...Type.headline, fontFamily: Fonts.rounded, color: C.tint, flexShrink: 1 },
  copyText: { ...Type.callout, fontFamily: Fonts.rounded, color: C.tint },
}));
