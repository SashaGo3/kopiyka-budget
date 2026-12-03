import { useCallback, useEffect, useMemo, useRef } from "react";
import { ScrollView, SectionList, StyleSheet, Text, View } from "react-native";
import Reanimated, { FadeOut } from "react-native-reanimated";
import { Alert } from "@/kit/Dialog";
import { Stack, router, useIsFocused } from "expo-router";
import { SymbolView } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import { approvePending, getRow, listRows, quickCategories, remove, save, shopName, type Category } from "@kopiyka/core";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { groupByDay, rowCategory, useTransactions, type TxRow } from "@/components/TransactionList";
import { BarButton, BottomBar } from "@/components/BottomBar";
import { AmountPill, ButtonText, CategoryIcon, Empty, Money, Tap, CardAction } from "@/components/ui";
import { C, R, S, Type, themed, Fonts } from "@/constants/theme";
import { timeLabel } from "@/lib/dates";
import { Trans, t } from "@/i18n";
import { acctName, catName } from "@/lib/names";
import { rowText } from "@/lib/rowText";
import { shopParams } from "@/lib/shopPick";

export default function PendingScreen() {
  const legs = useTransactions("t.pending=1", [], 500);
  const { rows, partners } = useMemo(() => {
    const partners = new Map<string, TxRow>();
    const shown = new Set<string>();
    const rows: TxRow[] = [];
    for (const tx of legs) {
      if (!tx.transfer_id) { rows.push(tx); continue; }
      if (shown.has(tx.transfer_id)) { partners.set(tx.transfer_id, tx); continue; }
      shown.add(tx.transfer_id);
      rows.push(tx);
    }
    return { rows, partners };
  }, [legs]);
  const sections = useMemo(() => groupByDay(rows), [rows]);
  const base = rows[0]?.currency ?? "";
  const focused = useIsFocused();
  const had = useRef(false);
  useEffect(() => {
    if (rows.length) { had.current = true; return; }
    if (had.current && focused && router.canGoBack()) router.back();
  }, [rows.length, focused]);
  const catKey = useMemo(() => newPickKey("pendingcat"), []);
  const editing = useRef<string | null>(null);
  usePickResult<string | null>(catKey, useCallback((id: string | null) => {
    const rowId = editing.current;
    editing.current = null;
    if (rowId) mutate((d) => {
      const tx = getRow(d, "transactions", rowId);
      if (!tx) return;
      save(d, "transactions", { ...tx, category_id: id });
      if (id) approvePending(d, [rowId]);
    });
  }, []));

  const quick = useQuery((d) => {
    const cats = new Map(listRows(d, "categories", "deleted=0").map((c) => [c.id, c]));
    const pick = (income: boolean) => quickCategories(d, income).map((id) => cats.get(id)).filter((c): c is Category => !!c);
    return { expense: pick(false), income: pick(true) };
  });
  const file = (tx: TxRow, categoryId: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    mutate((d) => {
      const row = getRow(d, "transactions", tx.id);
      if (!row) return;
      save(d, "transactions", { ...row, category_id: categoryId });
      approvePending(d, [tx.id]);
    });
  };

  const approve = (ids: string[]) => mutate((d) => { approvePending(d, ids); });
  const approveAll = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); approve(rows.map((tx) => tx.id)); };
  const pickCategory = (tx: TxRow) => {
    editing.current = tx.id;
    router.push({ pathname: "/pick/category", params: { key: catKey, kind: tx.amount_minor > 0 ? "income" : "expense", selected: tx.category_id ?? "", ...shopParams(tx.payee, tx.notes || tx.bank_note, tx.id) } });
  };
  const del = (tx: TxRow) => Alert.alert(tx.transfer_id ? t("transfer.deleteTitle") : t("pending.deleteTitle"), tx.transfer_id ? undefined : tx.payee ?? undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("common.delete"), style: "destructive", onPress: () => mutate((d) => {
      const ids = tx.transfer_id ? listRows(d, "transactions", "deleted=0 AND transfer_id=?", [tx.transfer_id]).map((l) => l.id) : [tx.id];
      for (const id of ids) remove(d, "transactions", id);
    }) },
  ]);

  const total = rows.reduce((a, tx) => (tx.currency === base && !tx.transfer_id ? a + tx.amount_minor : a), 0);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t("pending.title"), headerLargeTitle: true, headerBackTitle: t("common.back") }} />
      <SectionList
        sections={sections}
        keyExtractor={(tx) => tx.id}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 200 }}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={rows.length ? (
          <Text style={styles.intro}>
            {total
              ? <Trans k="pending.introSum" vars={{ count: rows.length }} tags={{ sum: () => <Money minor={Math.abs(total)} currency={base} style={styles.introSum} /> }} />
              : t("pending.intro", { count: rows.length })}
          </Text>
        ) : null}
        ListEmptyComponent={<Empty title={t("pending.emptyTitle")} hint={t("pending.emptyHint")} />}
        renderSectionHeader={({ section }) => <Text style={styles.sh}>{section.title}</Text>}
        renderItem={({ item, index, section }) => (
          <Reanimated.View exiting={FadeOut.duration(180)}>
          <PendingItem tx={item} partner={item.transfer_id ? partners.get(item.transfer_id) ?? null : null} first={index === 0} last={index === section.data.length - 1}
            onApprove={() => approve([item.id])} onCategory={() => pickCategory(item)} onDelete={() => del(item)}
            quick={item.amount_minor > 0 ? quick.income : quick.expense} onFile={(id) => file(item, id)} />
          </Reanimated.View>
        )}
      />
      {rows.length ? (
        <BottomBar>
          <BarButton primary icon="checkmark.circle" label={t("pending.approveAll", { count: rows.length })} active wide onPress={approveAll} a11y={t("pending.approveAllA11y", { count: rows.length })} />
        </BottomBar>
      ) : null}
    </GestureHandlerRootView>
  );
}

const sourceLabel = (source: string | null): string | undefined => {
  switch (source) {
    case "shortcut": case "shortcut-guess": case "shortcut-transfer": return t("pending.source.shortcut");
    case "receipt": return t("pending.source.receipt");
    case "watch": return t("pending.source.watch");
    case "siri": return t("pending.source.siri");
    default: return undefined;
  }
};

const GUESSED = "shortcut-guess";

function PendingItem({ tx, partner, first, last, onApprove, onCategory, onDelete, quick, onFile }: {
  tx: TxRow; partner: TxRow | null; first: boolean; last: boolean; onApprove: () => void; onCategory: () => void; onDelete: () => void;
  quick: Category[]; onFile: (categoryId: string) => void;
}) {
  if (tx.transfer_id) return <PendingTransfer tx={tx} partner={partner} first={first} last={last} onApprove={onApprove} onDelete={onDelete} />;
  const names = rowCategory(tx);
  const catLabel = names.name ?? names.parent;
  const raw = rowText(tx).title;
  const title = (raw ? shopName(raw) : null) || catLabel || t("common.noCategory");
  const origin = sourceLabel(tx.source);
  const where = [acctName({ name: tx.account_name }), tx.place, origin].filter(Boolean).join(" · ");
  const categorised = !!(tx.category_name || tx.parent_name);
  const guessed = categorised && tx.source === GUESSED;
  return (
    <SwipeToApprove onApprove={onApprove} first={first} last={last}>
      <Tap style={styles.head} accessibilityRole="button" accessibilityLabel={t("pending.editA11y", { title })}
        onPress={() => router.push({ pathname: "/transaction/[id]", params: { id: tx.id } })}>
        <CategoryIcon name={tx.category_name ?? tx.parent_name ?? "?"} icon={tx.cat_icon ?? tx.parent_icon} color={tx.cat_color ?? tx.parent_color} size={34} />
        <View style={styles.text}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sub}>{where}{where ? " · " : ""}{timeLabel(tx.date)}</Text>
        </View>
        <AmountPill minor={tx.amount_minor} currency={tx.currency} />
        <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
      </Tap>
      {(!categorised || guessed) && (quick.length || guessed) ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quick}>
          {guessed ? (
            <Tap onPress={onApprove} style={[styles.quickChip, styles.quickOn]} accessibilityRole="button" accessibilityState={{ selected: true }}
              accessibilityLabel={t("pending.guessChipA11y", { category: catLabel ?? "" })}>
              <CategoryIcon name={catLabel ?? "?"} icon={tx.cat_icon ?? tx.parent_icon} color={tx.cat_color ?? tx.parent_color} size={22} />
              <ButtonText style={[styles.quickText, styles.quickOnText]} maxFontSizeMultiplier={1.4}>{t("pending.guess", { category: catLabel ?? "" })}</ButtonText>
              <SymbolView name="checkmark" size={12} weight="bold" tintColor={C.onTint} />
            </Tap>
          ) : null}
          {quick.filter((c) => c.id !== tx.category_id).map((c) => (
            <Tap key={c.id} onPress={() => onFile(c.id)} style={styles.quickChip} accessibilityRole="button" accessibilityLabel={t("pending.fileA11y", { category: catName(c) })}>
              <CategoryIcon name={catName(c)} icon={c.icon} color={c.color} size={22} />
              <ButtonText style={styles.quickText} maxFontSizeMultiplier={1.4}>{catName(c)}</ButtonText>
            </Tap>
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.actions}>
        <CardAction icon="checkmark.circle.fill" label={t("pending.approve")} color={C.green} onPress={onApprove} grow />
        <CardAction icon={categorised && !guessed ? "folder.fill" : "folder.badge.plus"} color={categorised && !guessed ? C.secondary : C.tint} onPress={onCategory}
          label={guessed ? t("pending.otherCategory") : catLabel ?? t("pending.category")}
          a11y={guessed ? t("pending.guessA11y", { category: catLabel ?? "" }) : categorised ? t("pending.changeA11y", { category: catLabel ?? "" }) : t("pending.setCategory")} grow />
        <CardAction icon="trash" label={t("common.delete")} color={C.red} onPress={onDelete} />
      </View>
    </SwipeToApprove>
  );
}

function SwipeToApprove({ onApprove, first, last, disabled, children }: { onApprove: () => void; first: boolean; last: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <View style={[styles.cardShape, first && styles.first, last && styles.last, !first && styles.divider]}>
      <ReanimatedSwipeable enabled={!disabled} friction={1.4} leftThreshold={90} overshootLeft={false}
        renderLeftActions={() => (
          <View style={styles.swipeAction} importantForAccessibility="no-hide-descendants">
            <SymbolView name="checkmark.circle.fill" size={20} tintColor={C.onTint} />
            <Text style={styles.swipeText}>{t("pending.approve")}</Text>
          </View>
        )}
        onSwipeableWillOpen={() => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }}
        onSwipeableOpen={onApprove}>
        <View style={styles.cardFace}>{children}</View>
      </ReanimatedSwipeable>
    </View>
  );
}

function PendingTransfer({ tx, partner, first, last, onApprove, onDelete }: {
  tx: TxRow; partner: TxRow | null; first: boolean; last: boolean; onApprove: () => void; onDelete: () => void;
}) {
  const out = tx.amount_minor < 0 ? tx : partner ?? tx;
  const inn = out === tx ? partner : tx;
  const route = [acctName({ name: out.account_name }), inn ? acctName({ name: inn.account_name }) : "?"].join(" → ");
  const unknown = !inn || inn.amount_minor === 0 || out.amount_minor === 0;
  const edit = () => router.push({ pathname: "/transfer/[id]", params: { id: tx.transfer_id! } });
  return (
    <SwipeToApprove onApprove={onApprove} disabled={unknown} first={first} last={last}>
      <Tap style={styles.head} accessibilityRole="button" accessibilityLabel={t("pending.transfer.editA11y", { route })} onPress={edit}>
        <View style={styles.transferIcon}><SymbolView name="arrow.left.arrow.right" size={15} tintColor={C.secondary} /></View>
        <View style={styles.text}>
          <Text style={styles.title}>{t("pending.transfer.title")}</Text>
          <Text style={styles.sub}>{route} · {timeLabel(tx.date)}</Text>
        </View>
        <View style={styles.amounts}>
          <AmountPill minor={out.amount_minor} currency={out.currency} neutral />
          {inn && inn.currency !== out.currency ? <AmountPill minor={inn.amount_minor} currency={inn.currency} neutral /> : null}
        </View>
        <SymbolView name="chevron.right" size={12} tintColor={C.tertiary} />
      </Tap>
      <View style={styles.actions}>
        {unknown
          ? <CardAction icon="pencil" label={t("pending.transfer.fill")} color={C.tint} onPress={edit} grow />
          : <CardAction icon="checkmark.circle.fill" label={t("pending.approve")} color={C.green} onPress={onApprove} grow />}
        <CardAction icon="pencil" label={t("pending.transfer.edit")} color={C.secondary} onPress={edit} />
        <CardAction icon="trash" label={t("common.delete")} color={C.red} onPress={onDelete} />
      </View>
    </SwipeToApprove>
  );
}

const styles = themed(() => StyleSheet.create({
  quick: { flexDirection: "row", gap: S.sm, paddingHorizontal: S.lg, paddingBottom: S.sm },
  quickChip: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 36, paddingLeft: S.xs, paddingRight: S.md, borderRadius: R.pill, backgroundColor: C.fill },
  quickText: { ...Type.footnote, fontFamily: Fonts.rounded, fontWeight: "600", color: C.label },
  quickOn: { backgroundColor: C.tint, paddingRight: S.md },
  quickOnText: { color: C.onTint },
  intro: { color: C.secondary, fontSize: 15, lineHeight: 20, paddingHorizontal: S.xl, paddingTop: S.sm, paddingBottom: S.md },
  introSum: { fontFamily: Fonts.rounded, color: C.label, fontSize: 15, fontWeight: "700" },
  sh: { fontFamily: Fonts.rounded, fontSize: 20, fontWeight: "700", color: C.label, paddingHorizontal: S.xl, paddingTop: S.lg, paddingBottom: S.sm },
  cardShape: { marginHorizontal: S.lg, backgroundColor: C.tint, overflow: "hidden" },
  cardFace: { backgroundColor: C.card },
  swipeAction: { flex: 1, flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.lg },
  swipeText: { ...Type.callout, color: C.onTint },
  first: { borderTopLeftRadius: R.card, borderTopRightRadius: R.card },
  last: { borderBottomLeftRadius: R.card, borderBottomRightRadius: R.card },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  head: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingHorizontal: S.md, paddingTop: 10, paddingBottom: 8 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 17, color: C.label },
  sub: { fontSize: 13, color: C.secondary },
  actions: { flexDirection: "row", alignItems: "stretch", gap: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  transferIcon: { width: 34, height: 34, borderRadius: R.pill, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  amounts: { alignItems: "flex-end", gap: 4 },
}));
