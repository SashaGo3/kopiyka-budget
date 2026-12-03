import { useEffect, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SymbolView, type SFSymbol } from "expo-symbols";
import { formatMinor, getRow, jsonIds, shopName } from "@kopiyka/core";
import { BigButton, CategoryIcon, SheetFrame, TagPill, Tap } from "@/components/ui";
import { ButtonText } from "@/kit/ButtonText";
import { C, Fonts, R, S, Type, textDepth, themed } from "@/constants/theme";
import { useQuery } from "@/store";
import { acctName, catName } from "@/lib/names";
import { rowText } from "@/lib/rowText";
import { dayLabel, timeLabel } from "@/lib/dates";
import { photoUri } from "@/lib/photos";
import { t } from "@/i18n";

/**
 * A saved entry, read like the receipt it stands for: what, where and when on top, the details in
 * lines, the total at the foot, on a slip of paper with a torn edge. Nothing on it can be changed by
 * accident; Edit opens the entry sheet over it, and coming back shows what was saved.
 *
 * Pending entries skip this and open the entry sheet straight away: they are there to be dealt with.
 */
export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useQuery((db) => {
    const tx = getRow(db, "transactions", id);
    if (!tx || tx.deleted) return null;
    const account = getRow(db, "accounts", tx.account_id);
    const cat = tx.category_id ? getRow(db, "categories", tx.category_id) : undefined;
    const parent = cat?.parent_id ? getRow(db, "categories", cat.parent_id) : undefined;
    const tags = jsonIds(tx.tag_ids).map((tid) => getRow(db, "tags", tid)).filter((x): x is NonNullable<typeof x> => !!x && !x.deleted);
    return { tx, account, cat, parent, tags };
  }, [id]);
  // Deleted from the entry sheet opened over it: nothing left to show.
  useEffect(() => { if (data === null) router.back(); }, [data]);
  if (!data) return null;
  const { tx, account, cat, parent, tags } = data;
  const currency = account?.currency ?? "";
  const text = rowText(tx);
  const title = text.title ? shopName(text.title) : cat ? catName(cat) : t("common.noCategory");
  const note = tx.notes?.trim() && text.title !== tx.notes.trim().split("\n")[0] ? tx.notes.trim() : null;
  // Your note took the title: the shop it was bought at goes right under it, so a note never hides
  // where the money went (2026-12-03). The bank's full words stay in their own block below.
  const titledByNote = !!tx.notes?.trim() && text.title === tx.notes.trim().split("\n")[0];
  const shop = titledByNote && tx.payee?.trim() ? shopName(tx.payee.trim()) : null;
  // A category named like its folder ("Shopping" in "Shopping") is said once.
  const catLine = !cat ? t("common.noCategory")
    : parent && catName(parent).toLocaleLowerCase() !== catName(cat).toLocaleLowerCase() ? `${catName(parent)} · ${catName(cat)}` : catName(cat);
  const income = tx.amount_minor > 0;
  const original = tx.entered_currency && tx.entered_currency !== currency && tx.entered_amount_minor
    ? `${formatMinor(Math.abs(tx.entered_amount_minor), tx.entered_currency)} ${tx.entered_currency}${tx.exchange_rate ? ` · 1 ${tx.entered_currency} = ${trimRate(1 / tx.exchange_rate)} ${currency}` : ""}` : null;
  const edit = () => router.push({ pathname: "/transaction/[id]", params: { id: tx.id } });

  return (
    <SheetFrame
      top={
        <View style={styles.wrap}>
          <View style={styles.paper}>
            <View style={styles.head}>
              <CategoryIcon name={cat ? catName(cat) : title} icon={cat?.icon ?? parent?.icon} color={cat?.color ?? parent?.color} size={48} />
              <Text style={styles.title} accessibilityRole="header">{title}</Text>
              {shop ? <Text style={styles.shop}>{shop}</Text> : null}
              <Text style={styles.when}>{[dayLabel(tx.date.slice(0, 10)), timeLabel(tx.date)].filter(Boolean).join(" · ")}</Text>
              {tx.place ? <Text style={styles.when}>{tx.place}</Text> : null}
            </View>
            <Perforation />
            <Line label={t("transaction.receipt.category")}>{catLine}</Line>
            <Line label={t("transaction.receipt.account")}>{acctName(account) ?? ""}</Line>
            {original ? <Line label={t("transaction.receipt.charged")}>{original}</Line> : null}
            {tags.length ? (
              <View style={styles.line}>
                <Text style={styles.label}>{t("transaction.receipt.tags")}</Text>
                <View style={styles.tags}>{tags.map((g) => <TagPill key={g.id} name={g.name} color={g.color} />)}</View>
              </View>
            ) : null}
            {note ? <Block label={t("transaction.receipt.note")}>{note}</Block> : null}
            {tx.bank_note?.trim() ? <Block label={t("transaction.receipt.bank")} mono>{tx.bank_note.trim()}</Block> : null}
            <Perforation />
            <View style={styles.totalRow} accessible accessibilityLabel={`${t("transaction.receipt.total")}, ${formatMinor(tx.amount_minor, currency)} ${currency}`}>
              <Text style={styles.totalLabel}>{t("transaction.receipt.total")}</Text>
              <Text style={[styles.total, { color: income ? C.green : C.label }]} maxFontSizeMultiplier={1.4} adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={1}>
                {income ? "+" : tx.amount_minor < 0 ? "−" : ""}{formatMinor(Math.abs(tx.amount_minor), currency)}
                <Text style={styles.totalCurrency}> {currency}</Text>
              </Text>
            </View>
            {tx.pending || tx.recurring_id || tx.photo ? (
              <View style={styles.marks}>
                {tx.pending ? <Mark icon="clock" color={C.orange}>{t("transaction.receipt.pending")}</Mark> : null}
                {tx.recurring_id ? <Mark icon="repeat">{t("transaction.receipt.recurring")}</Mark> : null}
                {tx.photo ? (
                  <Tap onPress={() => router.push({ pathname: "/photo/view", params: { uri: photoUri(tx.photo!), date: tx.date.slice(0, 10) } })} hitSlop={8}
                    accessibilityRole="button" accessibilityLabel={t("transaction.receipt.photo")}>
                    <Mark icon="camera" color={C.tint}>{t("transaction.receipt.photo")}</Mark>
                  </Tap>
                ) : null}
              </View>
            ) : null}
          </View>
          <Teeth />
        </View>
      }
      bottom={<View style={styles.actions}><BigButton label={t("common.edit")} onPress={edit} /></View>}
    />
  );
}

/** A rate as people write it: four decimals at most, no trailing zeros. */
function trimRate(r: number): string { return String(Number(r.toFixed(4))); }

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.line}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{children}</Text>
    </View>
  );
}

function Block({ label, children, mono }: { label: string; children: string; mono?: boolean }) {
  return (
    <View style={styles.block}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.blockText, mono && styles.mono]} selectable>{children}</Text>
    </View>
  );
}

function Mark({ icon, color, children }: { icon: SFSymbol; color?: unknown; children: string }) {
  const tint = (color ?? C.secondary) as string;
  return (
    <View style={styles.mark}>
      <SymbolView name={icon} size={13} tintColor={tint} />
      <ButtonText style={[styles.markText, { color: tint }]} maxFontSizeMultiplier={1.4}>{children}</ButtonText>
    </View>
  );
}

/** The dashed line a till prints between parts of a receipt. */
function Perforation() {
  return (
    <View style={styles.perf} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 60 }, (_, i) => <View key={i} style={styles.dash} />)}
    </View>
  );
}

/** The torn foot of the slip: the paper's own colour in teeth pointing down. */
function Teeth() {
  return (
    <View style={styles.teeth} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 48 }, (_, i) => <View key={i} style={styles.tooth} />)}
    </View>
  );
}

const TOOTH = 12;
const styles = themed(() => StyleSheet.create({
  wrap: { paddingHorizontal: S.lg, paddingTop: S.xl },
  paper: { backgroundColor: C.card, borderTopLeftRadius: R.card, borderTopRightRadius: R.card, paddingHorizontal: S.lg, paddingTop: S.xl, paddingBottom: S.md },
  head: { alignItems: "center", gap: S.xs, paddingBottom: S.md },
  title: { ...Type.title, color: C.label, textAlign: "center", marginTop: S.sm, ...textDepth() },
  shop: { ...Type.body, color: C.label, textAlign: "center" },
  when: { ...Type.footnote, color: C.secondary, textAlign: "center" },
  perf: { flexDirection: "row", overflow: "hidden", gap: 4, marginVertical: S.md, height: 1 },
  dash: { width: 6, height: 1, backgroundColor: C.separator },
  line: { flexDirection: "row", alignItems: "flex-start", gap: S.md, paddingVertical: 6, minHeight: 32 },
  label: { ...Type.footnote, color: C.secondary, minWidth: 88 },
  value: { ...Type.body, color: C.label, flex: 1, textAlign: "right" },
  tags: { flex: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: S.xs },
  block: { paddingVertical: 6, gap: 2 },
  blockText: { ...Type.footnote, color: C.label },
  mono: { fontFamily: Fonts.mono, color: C.secondary },
  totalRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: S.md, minHeight: 44 },
  totalLabel: { ...Type.caption, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.5 },
  total: { ...Type.largeTitle, flexShrink: 1, fontVariant: ["tabular-nums"], ...textDepth("hero") },
  totalCurrency: { ...Type.headline, color: C.secondary, textShadowRadius: 0, textShadowOffset: { width: 0, height: 0 } },
  marks: { flexDirection: "row", flexWrap: "wrap", gap: S.md, paddingTop: S.md },
  mark: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 28 },
  markText: { ...Type.footnote, fontFamily: Fonts.rounded, fontWeight: "600" },
  teeth: { flexDirection: "row", height: TOOTH / 2 + 1, overflow: "hidden", justifyContent: "center" },
  tooth: { width: TOOTH, height: TOOTH, backgroundColor: C.card, transform: [{ rotate: "45deg" }], marginTop: -TOOTH / 2 - 1, marginHorizontal: (TOOTH * 1.414 - TOOTH) / 2 },
  actions: { paddingHorizontal: S.lg },
}));
