import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useCardColour } from "@/components/PageFade";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { Alert } from "@/kit/Dialog";
import { linesRoom } from "@/lib/receiptFit";
import { DISMISS_MS, freshNonce } from "@/lib/nav";
import { nextDay } from "@/lib/filters";
import { SymbolView, type SFSymbol } from "expo-symbols";
import * as Haptics from "expo-haptics";
import { SELF, entryRoot, formatMinor, friendShares, fromMinor, getRow, listRows, jsonIds, listPeople, markSharePaid, purchaseBill, receiptParts, remove, save, shareItems, shopName, splitByReceipt, type Person, type ShareItem } from "@kopiyka/core";
import { partStatus } from "@/lib/shareWords";
import { TransferOrigin } from "@/components/TransferOrigin";
import { offerUndo } from "@/lib/undo";
import { BigButton, CategoryIcon, CategoryIconGrid, SheetFrame, TagPill, Tap } from "@/components/ui";
import { ButtonText } from "@/kit/ButtonText";
import { IconButton } from "@/kit/IconButton";
import { PersonAvatar } from "@/components/PersonAvatar";
import { C, Fonts, R, S, Type, textDepth, themed } from "@/constants/theme";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { acctName, catName } from "@/lib/names";
import { rowText } from "@/lib/rowText";
import { fullDayLabel, humanDayTime, timeLabel, todayLocal } from "@/lib/dates";
import { keepPhoto, photoUri } from "@/lib/photos";
import { takePhoto } from "@/lib/camera";
import { snapshotView } from "@/lib/bridge";
import { closePhotoViewer } from "@/lib/photoShown";
import type { PhotoSplit } from "@/app/photo/view";
import { t } from "@/i18n";

export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const root = useQuery((db) => entryRoot(db, id), [id]);
  const ids = useQuery((db) => receiptParts(db, root), [root]);
  const billId = useQuery((db) => { const b = purchaseBill(db, ids[0] ?? root); return b && b.parts.length > 1 ? b.key : null; }, [ids, root]);
  const [sharing, setSharing] = useState(false);
  const shown = ids.includes(root) ? root : ids[0] ?? root;
  const tx = useQuery((db) => { const r = getRow(db, "transactions", shown); return r && !r.deleted ? r : null; }, [shown]);
  useEffect(() => { if (tx === null) router.back(); }, [tx]);

  const splitKey = useMemo(() => newPickKey("rcptsplit"), []);
  const shot = useRef<string | null>(null);
  const target = useRef(shown);
  usePickResult<PhotoSplit>(splitKey, (r: PhotoSplit) => {
    let name: string | null = null;
    if (shot.current) { try { name = keepPhoto(shot.current); } catch { name = null; } }
    mutate((d) => splitByReceipt(d, target.current, {
      category_id: r.category_id, basis: r.basis, lines: r.lines ?? [], tag_ids: r.tag_ids, currency: r.currency ?? null,
      parts: r.parts.map((x) => ({ category_id: x.category_id, amount_minor: x.amount_minor, lines: x.lines ?? [], tag_ids: x.tag_ids })),
    }, name));
    closePhotoViewer();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (r.with === "later") mutate((d) => { const row = getRow(d, "transactions", target.current); if (row && !row.deleted) save(d, "transactions", { ...row, to_split: 1 }); });
    if (r.with === "friends") {
      const friends = JSON.stringify({ category_id: null, parts: [], people: r.people ?? [], bill: r.bill ?? [], receiptTotal: r.receiptTotal ?? 0 } satisfies PhotoSplit);
      setTimeout(() => router.push({ pathname: "/transaction/[id]", params: { id: target.current, friends } }), DISMISS_MS);
    }
  });
  if (!tx) return null;
  const currency = getRow(db, "accounts", tx.account_id)?.currency ?? "";
  const scannable = !shareItems(tx.items).length && tx.amount_minor < 0 && !tx.transfer_id && !tx.person_id && !tx.debt_id;
  const scan = async () => {
    const uri = tx.photo ? photoUri(tx.photo) : await takePhoto();
    if (!uri) return;
    shot.current = tx.photo ? null : uri;
    target.current = tx.id;
    router.push({ pathname: "/photo/view", params: { uri, split: splitKey, total: String(-tx.amount_minor), currency, category: tx.category_id ?? "", date: tx.date.slice(0, 10), account: tx.account_id } });
  };
  const edit = () => router.push(tx.transfer_id ? { pathname: "/transfer/[id]", params: { id: tx.transfer_id } } : { pathname: "/transaction/[id]", params: { id: tx.id } });
  const share = async () => {
    setSharing(true);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const url = await snapshotView(`receipt-${tx.id}`);
    setSharing(false);
    if (!url) { Alert.alert(t("transaction.receipt.shareFailed")); return; }
    void Share.share({ url });
  };

  return (
    <SheetFrame
      scroll={false}
      top={ids.length > 1 && !tx.transfer_id ? <SplitPage ids={ids} shot={shown} sharing={sharing} /> : <ReceiptPage id={shown} sharing={sharing} />}
      bottom={
        <View style={[styles.actions, styles.actionsRow]}>
          {billId ? <IconButton icon="pencil" label={t("people.share.editSplit")} size={52} onPress={edit} style={styles.side} />
            : <IconButton icon="square.and.arrow.up" label={t("transaction.receipt.share")} size={52} onPress={() => void share()} style={styles.side} />}
          {scannable ? <IconButton icon="doc.text.viewfinder" label={t("transaction.receipt.scan")} size={52} onPress={() => void scan()} style={styles.scan} /> : null}
          <View style={styles.grow}>{billId
            ? <BigButton label={t("people.share.withFriends")} onPress={() => router.push({ pathname: "/share/bill", params: { id: billId } })} />
            : <BigButton label={t("common.edit")} onPress={edit} />}</View>
        </View>
      }
    />
  );
}

function TransferPage({ transferId, sharing }: { transferId: string; sharing: boolean }) {
  const legs = useQuery((db) => {
    const rows = listRows(db, "transactions", "deleted=0 AND transfer_id=?", [transferId]);
    const out = rows.find((l) => l.amount_minor < 0) ?? rows[0];
    const into = rows.find((l) => l !== out);
    if (!out) return null;
    return { out, into, from: getRow(db, "accounts", out.account_id), to: into ? getRow(db, "accounts", into.account_id) : undefined };
  }, [transferId]);
  if (!legs) return null;
  const { out, into, from, to } = legs;
  const fromCur = from?.currency ?? "", toCur = to?.currency ?? fromCur;
  const sent = Math.abs(out.amount_minor), received = into ? Math.abs(into.amount_minor) : sent;
  const rate = fromCur !== toCur && sent > 0 ? fromMinor(received, toCur) / fromMinor(sent, fromCur) : null;
  const note = [out.notes, into?.notes].map((x) => x?.trim()).find(Boolean) ?? null;
  const bank = [out.bank_note, into?.bank_note].map((x) => x?.trim()).find(Boolean) ?? null;
  return (
    <View style={styles.wrap} testID={`receipt-${out.id}`} collapsable={false}>
      <View style={styles.paper}>
        <View style={styles.head}>
          <View style={styles.transferIcon}><SymbolView name="arrow.left.arrow.right" size={22} tintColor={C.tint} weight="semibold" /></View>
          <Text style={styles.title} accessibilityRole="header">{t("transfer.title")}</Text>
          <Text style={styles.when}>{[fullDayLabel(out.date.slice(0, 10)), timeLabel(out.date)].filter(Boolean).join(" · ")}</Text>
        </View>
        <Perforation />
        <Line label={t("transfer.from")}>{acctName(from) ?? ""}</Line>
        <Line label={t("transfer.sent")}>{`${formatMinor(sent, fromCur)} ${fromCur}`}</Line>
        <Perforation />
        <Line label={t("transfer.to")}>{acctName(to) ?? ""}</Line>
        <Line label={t("transfer.received")}>{`${formatMinor(received, toCur)} ${toCur}`}</Line>
        {rate ? <Line label={t("transfer.rate.label")}>{t("transfer.rate.line", { from: fromCur, to: toCur, rate: trimRate(rate) })}</Line> : null}
        {note && !sharing ? <Block label={t("transaction.receipt.note")}>{note}</Block> : null}
        {bank && !sharing ? <Block label={t("transaction.receipt.bank")} mono>{bank}</Block> : null}
        {!sharing ? <TransferOrigin transferId={transferId} onSeparated={() => undefined} /> : null}
        <Perforation />
        <View style={styles.totalRow} accessible accessibilityLabel={`${t("transaction.receipt.total")}, ${formatMinor(sent, fromCur)} ${fromCur}`}>
          <Text style={styles.totalLabel}>{t("transaction.receipt.total")}</Text>
          <Text style={styles.total} maxFontSizeMultiplier={1.4} adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={1}>
            {formatMinor(sent, fromCur)}<Text style={styles.totalCurrency}> {fromCur}</Text>
          </Text>
        </View>
        {out.pending && !sharing ? <View style={styles.marks}><Mark icon="clock" color={C.orange}>{t("transaction.receipt.pending")}</Mark></View> : null}
      </View>
      <Teeth />
    </View>
  );
}

function ReceiptPage({ id, sharing }: { id: string; sharing: boolean }) {
  const transferId = useQuery((db) => getRow(db, "transactions", id)?.transfer_id ?? null, [id]);
  if (transferId) return <TransferPage transferId={transferId} sharing={sharing} />;
  return <EntryPage id={id} sharing={sharing} />;
}

function EntryPage({ id, sharing }: { id: string; sharing: boolean }) {
  const data = useQuery((db) => {
    const tx = getRow(db, "transactions", id);
    if (!tx || tx.deleted) return null;
    const account = getRow(db, "accounts", tx.account_id);
    const cat = tx.category_id ? getRow(db, "categories", tx.category_id) : undefined;
    const parent = cat?.parent_id ? getRow(db, "categories", cat.parent_id) : undefined;
    const tags = jsonIds(tx.tag_ids).map((tid) => getRow(db, "tags", tid)).filter((x): x is NonNullable<typeof x> => !!x && !x.deleted);
    const people = new Map(listPeople(db, { archived: true }).map((x) => [x.id, x]));
    const bill = !tx.split_of ? purchaseBill(db, tx.id) : null;
    const shares = bill && bill.parts.length > 1 ? bill.parts.filter((x) => x.who !== SELF).map((x) => ({ part: x, person: people.get(x.who) })).filter((x) => !!x.person) : [];
    const owner = tx.person_id ? people.get(tx.person_id) ?? null : null;
    const debt = tx.debt_id ? getRow(db, "debts", tx.debt_id) : undefined;
    const debtPerson = debt ? people.get(debt.person_id ?? "") ?? { id: debt.id, name: debt.person, color: null } : null;
    return { tx, account, cat, parent, tags, shares, owner, debtPerson, whole: shares.length && bill ? bill.total_minor : null };
  }, [id]);
  const fit = useReceiptFit(!!data && !sharing && shareItems(data.tx.items).length > 0);
  if (!data) return null;
  const { tx, account, cat, parent, tags, shares, owner, debtPerson, whole } = data;
  const shownTotal = whole !== null ? -whole : tx.amount_minor;
  const currency = account?.currency ?? "";
  const text = rowText(tx);
  const title = text.title ? shopName(text.title) : cat ? catName(cat) : t("common.noCategory");
  const note = tx.notes?.trim() && text.title !== tx.notes.trim().split("\n")[0] ? tx.notes.trim() : null;
  const titledByNote = !!tx.notes?.trim() && text.title === tx.notes.trim().split("\n")[0];
  const shop = titledByNote && tx.payee?.trim() ? shopName(tx.payee.trim()) : null;
  const catLine = !cat ? t("common.noCategory")
    : parent && catName(parent).toLocaleLowerCase() !== catName(cat).toLocaleLowerCase() ? `${catName(parent)} · ${catName(cat)}` : catName(cat);
  const income = tx.amount_minor > 0;
  const original = tx.entered_currency && tx.entered_currency !== currency && tx.entered_amount_minor
    ? `${formatMinor(Math.abs(tx.entered_amount_minor), tx.entered_currency)} ${tx.entered_currency}${tx.exchange_rate ? ` · 1 ${tx.entered_currency} = ${trimRate(1 / tx.exchange_rate)} ${currency}` : ""}` : null;
  const items = shareItems(tx.items);
  const offer = (question: string, action: string, href: Href) => Alert.alert(question, undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: action, onPress: () => router.push(href) },
  ]);
  const payee = tx.payee?.trim() || null;
  const day = tx.date.slice(0, 10);
  const dayText = fullDayLabel(day);
  const showShop = payee ? () => offer(t("transaction.receipt.ask.shop", { name: shopName(payee) }), t("transaction.receipt.ask.shopAction"),
    { pathname: "/search", params: { q: payee, name: shopName(payee), back: "1", nonce: freshNonce() } }) : undefined;
  const showDay = () => offer(t("transaction.receipt.ask.day", { day: humanDayTime(day) }), t("transaction.receipt.ask.dayAction"),
    { pathname: "/search", params: { from: day, to: nextDay(day), back: "1", nonce: freshNonce() } });
  const untag = (keep: string[]) => {
    const before = tx;
    mutate((d) => save(d, "transactions", { ...before, tag_ids: JSON.stringify(keep) }));
    offerUndo({ label: t("transaction.receipt.ask.tagRemoved", { count: jsonIds(before.tag_ids).length - keep.length }), undo: () => mutate((d) => { const now = getRow(d, "transactions", before.id); if (now) save(d, "transactions", { ...now, tag_ids: before.tag_ids }); }) });
  };
  const showTag = (g: { id: string; name: string }) => Alert.alert(t("transaction.receipt.ask.tag", { name: g.name }), undefined, [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("transaction.receipt.ask.tagAction"), onPress: () => router.push({ pathname: "/search", params: { tag: g.id, name: g.name, back: "1", nonce: freshNonce() } }) },
    { text: t("transaction.receipt.ask.tagRemove"), style: "destructive", onPress: () => untag(jsonIds(tx.tag_ids).filter((x) => x !== g.id)) },
    ...(tags.length > 1 ? [{ text: t("transaction.receipt.ask.tagRemoveAll"), style: "destructive" as const, onPress: () => untag([]) }] : []),
  ]);
  const showCategory = cat ? () => offer(t("transaction.receipt.ask.category", { name: catName(cat) }), t("transaction.receipt.ask.categoryAction"),
    { pathname: "/search", params: { category: cat.id, name: catName(cat), back: "1", nonce: freshNonce() } }) : undefined;
  const showPlace = tx.lat != null && tx.lon != null
    ? () => router.push({ pathname: "/pick/location", params: { key: "", view: "1", lat: String(tx.lat), lon: String(tx.lon), ...(tx.place ? { place: tx.place } : null) } }) : undefined;


  return (
    <View style={styles.wrap} testID={`receipt-${id}`} collapsable={false}>
      <View style={styles.paper}>
        <ScrollView style={styles.shrink} bounces={false} scrollEnabled={fit.over} showsVerticalScrollIndicator={fit.over} keyboardShouldPersistTaps="always"
          onLayout={(e) => fit.measure({ frame: e.nativeEvent.layout.height })} onContentSizeChange={(_w, h) => fit.measure({ content: h })}>
        <View style={styles.head}>
          <CategoryIcon name={cat ? catName(cat) : title} icon={cat?.icon ?? parent?.icon} color={cat?.color ?? parent?.color} size={48} />
          <Quiet onPress={shop ? undefined : showShop} hint={t("transaction.receipt.ask.shopHint")}>
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
          </Quiet>
          {shop ? <Quiet onPress={showShop} hint={t("transaction.receipt.ask.shopHint")}><Text style={styles.shop}>{shop}</Text></Quiet> : null}
          <Quiet onPress={showDay} hint={t("transaction.receipt.ask.dayHint")}>
            <Text style={styles.when}>{[dayText, timeLabel(tx.date)].filter(Boolean).join(" · ")}</Text>
          </Quiet>
          {tx.place || showPlace ? (
            <Quiet onPress={showPlace} hint={t("transaction.receipt.ask.placeHint")}>
              <Text style={styles.when}>{tx.place || t("pick.location.viewTitle")}</Text>
            </Quiet>
          ) : null}
        </View>
        <Perforation />
        {shares.length ? (
          <>
            <Group lead={<SelfMark />} name={t("people.split.youName")} amount={Math.abs(tx.amount_minor)} currency={currency} items={items} />
            <FriendGroups purchaseId={tx.id} currency={currency} sharing={sharing} />
            <Perforation />
          </>
        ) : items.length ? (
          <>
            <Text style={[styles.label, styles.itemsLabel]}>{t("transaction.receipt.items", { count: items.length })}</Text>
            <Lines sharing={sharing} cap={fit.cap} onHeight={(h) => fit.measure({ lines: h })}>
              {items.map((it, i) => (
                <View key={`${i}:${it.name}`} style={styles.item} accessible accessibilityLabel={`${it.name}, ${formatMinor(it.amount_minor, currency)} ${currency}`}>
                  <Text style={styles.itemName}>{it.name}</Text>
                  <Text style={styles.itemAmount}>{formatMinor(it.amount_minor, currency)}</Text>
                </View>
              ))}
            </Lines>
            <Perforation />
          </>
        ) : null}
        {owner ? <Line label={t("transaction.receipt.whose")}>{owner.name}</Line> : null}
        {debtPerson ? <Line label={t("transaction.receipt.debt")}>{debtPerson.name}</Line> : null}
        <Quiet onPress={showCategory} hint={t("transaction.receipt.ask.categoryHint")}><Line label={t("transaction.receipt.category")}>{catLine}</Line></Quiet>
        {sharing ? null : <Line label={t("transaction.receipt.account")}>{acctName(account) ?? ""}</Line>}
        {original ? <Line label={t("transaction.receipt.charged")}>{original}</Line> : null}
        {tags.length ? (
          <View style={styles.line}>
            <Text style={styles.label}>{t("transaction.receipt.tags")}</Text>
            <View style={styles.tags}>{tags.map((g) => <Quiet key={g.id} onPress={() => showTag(g)} hint={t("transaction.receipt.ask.tagHint")}><TagPill name={g.name} color={g.color} /></Quiet>)}</View>
          </View>
        ) : null}
        {note && !sharing ? <Block label={t("transaction.receipt.note")}>{note}</Block> : null}
        {tx.bank_note?.trim() && !sharing ? <Block label={t("transaction.receipt.bank")} mono>{tx.bank_note.trim()}</Block> : null}
        <Perforation />
        {whole !== null ? <Line label={t("people.share.yours")}>{`${formatMinor(Math.abs(tx.amount_minor), currency)} ${currency}`}</Line> : null}
        <View style={styles.totalRow} accessible accessibilityLabel={`${t("transaction.receipt.total")}, ${formatMinor(shownTotal, currency)} ${currency}`}>
          <Text style={styles.totalLabel}>{t("transaction.receipt.total")}</Text>
          <Text style={[styles.total, { color: income ? C.green : C.label }]} maxFontSizeMultiplier={1.4} adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={1}>
            {income ? "+" : shownTotal < 0 ? "−" : ""}{formatMinor(Math.abs(shownTotal), currency)}
            <Text style={styles.totalCurrency}> {currency}</Text>
          </Text>
        </View>
        {!sharing && (tx.pending || tx.recurring_id || tx.photo) ? (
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
        </ScrollView>
      </View>
      <Teeth />
    </View>
  );
}

function SplitPage({ ids, shot, sharing }: { ids: string[]; shot: string; sharing: boolean }) {
  const data = useQuery((db) => {
    const rows = ids.map((x) => getRow(db, "transactions", x)).filter((r): r is NonNullable<typeof r> => !!r && !r.deleted);
    const lead = rows[0];
    if (!lead) return null;
    const parts = rows.map((r) => {
      const cat = r.category_id ? getRow(db, "categories", r.category_id) : undefined;
      const parent = cat?.parent_id ? getRow(db, "categories", cat.parent_id) : undefined;
      const tags = jsonIds(r.tag_ids).map((tid) => getRow(db, "tags", tid)).filter((x): x is NonNullable<typeof x> => !!x && !x.deleted);
      return { row: r, cat, parent, tags };
    });
    const friends = friendShares(db, lead.id).reduce((a, r) => a - r.amount_minor, 0);
    return { lead, parts, friends, account: getRow(db, "accounts", lead.account_id) };
  }, [ids]);
  if (!data) return null;
  const { lead, parts, friends, account } = data;
  const currency = account?.currency ?? "";
  const mine = parts.reduce((a, p) => a + p.row.amount_minor, 0);
  const total = mine - friends;
  const text = rowText(lead);
  const title = text.title ? shopName(text.title) : t("common.noCategory");
  const note = lead.notes?.trim() && text.title !== lead.notes.trim().split("\n")[0] ? lead.notes.trim() : null;
  const original = parts.reduce((a, p) => a + Math.abs(p.row.entered_amount_minor ?? 0), 0);
  const enteredCurrency = lead.entered_currency && lead.entered_currency !== currency ? lead.entered_currency : null;
  const pending = parts.some((p) => p.row.pending);
  return (
    <View style={styles.wrap} testID={`receipt-${shot}`} collapsable={false}>
      <View style={styles.paper}>
        <ScrollView style={styles.shrink} bounces={false} keyboardShouldPersistTaps="always">
          <View style={styles.head}>
            <CategoryIconGrid items={parts.map((p) => ({ name: p.cat ? catName(p.cat) : "?", icon: p.cat?.icon ?? p.parent?.icon, color: p.cat?.color ?? p.parent?.color }))} size={48} />
            <Text style={styles.title} accessibilityRole="header">{title}</Text>
            <Text style={styles.when}>{[fullDayLabel(lead.date.slice(0, 10)), timeLabel(lead.date)].filter(Boolean).join(" · ")}</Text>
            {lead.place ? <Text style={styles.when}>{lead.place}</Text> : null}
          </View>
          <Perforation />
          {parts.map((p) => (
            <Group key={p.row.id}
              lead={<CategoryIcon name={p.cat ? catName(p.cat) : "?"} icon={p.cat?.icon ?? p.parent?.icon} color={p.cat?.color ?? p.parent?.color} size={LEAD} />}
              name={p.cat ? catName(p.cat) : t("common.noCategory")} amount={Math.abs(p.row.amount_minor)} currency={currency} items={shareItems(p.row.items)}
              extra={p.tags.length ? <View style={styles.groupTags}>{p.tags.map((g) => <TagPill key={g.id} name={g.name} color={g.color} />)}</View> : null} />
          ))}
          {friends ? <FriendGroups purchaseId={lead.id} currency={currency} sharing={sharing} /> : null}
          <Perforation />
          {sharing ? null : <Line label={t("transaction.receipt.account")}>{acctName(account) ?? ""}</Line>}
          {enteredCurrency && original ? <Line label={t("transaction.receipt.charged")}>{`${formatMinor(original, enteredCurrency)} ${enteredCurrency}`}</Line> : null}
          {note && !sharing ? <Block label={t("transaction.receipt.note")}>{note}</Block> : null}
          {lead.bank_note?.trim() && !sharing ? <Block label={t("transaction.receipt.bank")} mono>{lead.bank_note.trim()}</Block> : null}
          <Perforation />
          {friends ? <Line label={t("people.share.yours")}>{`${formatMinor(Math.abs(mine), currency)} ${currency}`}</Line> : null}
          <View style={styles.totalRow} accessible accessibilityLabel={`${t("transaction.receipt.total")}, ${formatMinor(total, currency)} ${currency}`}>
            <Text style={styles.totalLabel}>{t("transaction.receipt.total")}</Text>
            <Text style={styles.total} maxFontSizeMultiplier={1.4} adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={1}>
              {total < 0 ? "−" : ""}{formatMinor(Math.abs(total), currency)}<Text style={styles.totalCurrency}> {currency}</Text>
            </Text>
          </View>
          {!sharing && (pending || lead.photo) ? (
            <View style={styles.marks}>
              {pending ? <Mark icon="clock" color={C.orange}>{t("transaction.receipt.pending")}</Mark> : null}
              {lead.photo ? (
                <Tap onPress={() => router.push({ pathname: "/photo/view", params: { uri: photoUri(lead.photo!), date: lead.date.slice(0, 10) } })} hitSlop={8}
                  accessibilityRole="button" accessibilityLabel={t("transaction.receipt.photo")}>
                  <Mark icon="camera" color={C.tint}>{t("transaction.receipt.photo")}</Mark>
                </Tap>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </View>
      <Teeth />
    </View>
  );
}

const LEAD = 26;

function SelfMark() {
  return <View style={styles.self}><SymbolView name="person.fill" size={14} tintColor={C.onTint} /></View>;
}

function Group({ lead, name, status, statusColor, amount, currency, items, extra, action }: {
  lead: ReactNode; name: string; status?: string | null; statusColor?: unknown; amount: number; currency: string; items: ShareItem[]; extra?: ReactNode; action?: ReactNode;
}) {
  return (
    <View style={styles.group}>
      <View style={styles.groupHead} accessible accessibilityLabel={[name, `${formatMinor(amount, currency)} ${currency}`, status].filter(Boolean).join(", ")}>
        {lead}
        <View style={styles.personText}>
          <Text style={styles.groupName}>{name}</Text>
          {status ? <Text style={[styles.when, styles.left, statusColor ? { color: statusColor as string } : null]}>{status}</Text> : null}
        </View>
        <Text style={styles.itemAmount}>{formatMinor(amount, currency)}</Text>
      </View>
      {extra ? <View style={styles.indent}>{extra}</View> : null}
      {items.map((it, i) => (
        <View key={`${i}:${it.name}`} style={[styles.groupItem, styles.indent]} accessible accessibilityLabel={`${it.name}, ${formatMinor(it.amount_minor, currency)} ${currency}`}>
          <Text style={styles.groupItemName}>{it.name}</Text>
          <Text style={styles.groupItemAmount}>{formatMinor(it.amount_minor, currency)}</Text>
        </View>
      ))}
      {action ? <View style={styles.indent}>{action}</View> : null}
    </View>
  );
}

function FriendGroups({ purchaseId, currency, sharing }: { purchaseId: string; currency: string; sharing: boolean }) {
  const groups = useQuery((db) => {
    const bill = purchaseBill(db, purchaseId);
    if (!bill) return [];
    const people = new Map<string, Person>(listPeople(db, { archived: true }).map((x) => [x.id, x]));
    const shareOf = new Map(friendShares(db, purchaseId).map((r) => [r.person_id!, r.id]));
    return bill.parts.filter((x) => x.who !== SELF).flatMap((part) => {
      const person = people.get(part.who);
      return person ? [{ part, person, shareId: shareOf.get(part.who) ?? null }] : [];
    });
  }, [purchaseId]);
  const mark = (shareId: string, name: string, amount: number) => {
    const id = mutate((d) => markSharePaid(d, shareId, todayLocal()));
    if (!id) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    offerUndo({ label: t("people.share.markedPaid", { name, amount: `${formatMinor(amount, currency)} ${currency}` }), undo: () => mutate((d) => remove(d, "transactions", id)) });
  };
  return (
    <>
      {groups.map(({ part, person, shareId }) => {
        const status = partStatus(part, SELF, currency) ?? t("people.share.owes");
        const open = part.open_minor > 0;
        return (
          <Group key={part.who} lead={<PersonAvatar person={person} size={LEAD} />} name={person.name} amount={part.amount_minor} currency={currency} items={part.items}
            status={status} statusColor={open ? C.orange : C.green}
            action={open && shareId && !sharing ? (
              <Tap onPress={() => mark(shareId, person.name, part.open_minor)} hitSlop={8} style={styles.markPaid}
                accessibilityRole="button" accessibilityLabel={`${t("people.share.markPaid")}, ${person.name}`}>
                <SymbolView name="checkmark.circle" size={15} tintColor={C.tint} />
                <ButtonText style={styles.markPaidText}>{t("people.share.markPaid")}</ButtonText>
              </Tap>
            ) : null} />
        );
      })}
    </>
  );
}

function useReceiptFit(hasLines: boolean): { cap: number | undefined; over: boolean; measure: (m: Partial<{ frame: number; content: number; lines: number }>) => void } {
  const sizes = useRef({ frame: 0, content: 0, lines: 0 });
  const [state, setState] = useState<{ cap: number | undefined; over: boolean }>({ cap: undefined, over: false });
  const measure = useCallback((m: Partial<{ frame: number; content: number; lines: number }>) => {
    Object.assign(sizes.current, m);
    const { frame, content, lines } = sizes.current;
    if (!frame || !content || (hasLines && !lines)) return;
    const cap = hasLines ? linesRoom(frame, content, lines) : undefined;
    const over = content > frame + 1;
    setState((was) => (was.cap === cap && was.over === over ? was : { cap, over }));
  }, [hasLines]);
  return { ...state, measure };
}

function Lines({ sharing, cap, onHeight, children }: { sharing: boolean; cap?: number; onHeight?: (h: number) => void; children: ReactNode }) {
  const card = useCardColour();
  const ref = useRef<ScrollView>(null);
  const size = useRef({ box: 0, content: 0 });
  const [edges, setEdges] = useState({ top: false, bottom: false });
  const update = (y: number) => {
    const { box, content } = size.current;
    const next = { top: y > 1, bottom: content - box - y > 4 };
    setEdges((was) => (was.top === next.top && was.bottom === next.bottom ? was : next));
  };
  useEffect(() => { const id = setTimeout(() => ref.current?.flashScrollIndicators(), 400); return () => clearTimeout(id); }, []);
  if (sharing) return <View>{children}</View>;
  return (
    <View style={[styles.linesBox, cap ? { maxHeight: cap } : null]} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}>
      <ScrollView ref={ref} style={styles.shrink} contentContainerStyle={styles.linesInner} bounces={false} keyboardShouldPersistTaps="always" scrollEventThrottle={32}
        onLayout={(e) => { size.current.box = e.nativeEvent.layout.height; update(0); }}
        onContentSizeChange={(_w, h) => { size.current.content = h; update(0); }}
        onScroll={(e) => update(e.nativeEvent.contentOffset.y)}
        onScrollEndDrag={(e) => update(e.nativeEvent.contentOffset.y)}
        onMomentumScrollEnd={(e) => update(e.nativeEvent.contentOffset.y)}>
        {children}
      </ScrollView>
      {edges.top ? <LinearGradient pointerEvents="none" colors={[card, card + "00"]} style={[styles.fade, styles.fadeTop]} /> : null}
      {edges.bottom ? <LinearGradient pointerEvents="none" colors={[card + "00", card]} style={[styles.fade, styles.fadeBottom]} /> : null}
    </View>
  );
}

function Quiet({ onPress, hint, children }: { onPress?: () => void; hint: string; children: ReactNode }) {
  if (!onPress) return <>{children}</>;
  return <Tap onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityHint={hint}>{children}</Tap>;
}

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

function Perforation() {
  return (
    <View style={styles.perf} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 60 }, (_, i) => <View key={i} style={styles.dash} />)}
    </View>
  );
}

function Teeth() {
  return (
    <View style={styles.teeth} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: 48 }, (_, i) => <View key={i} style={styles.tooth} />)}
    </View>
  );
}

const TOOTH = 12;
const styles = themed(() => StyleSheet.create({
  transferIcon: { width: 48, height: 48, borderRadius: R.md, backgroundColor: C.fill, alignItems: "center", justifyContent: "center" },
  shrink: { flexShrink: 1 },
  itemsLabel: { marginBottom: S.sm },
  linesBox: { flexShrink: 1, marginRight: -S.md },
  linesInner: { paddingBottom: S.xs, paddingRight: S.md },
  fade: { position: "absolute", left: 0, right: 0, height: S.xl },
  fadeTop: { top: 0 },
  fadeBottom: { bottom: 0 },
  wrap: { flexShrink: 1, paddingHorizontal: S.lg, paddingTop: S.xl, paddingBottom: S.sm, backgroundColor: C.bgGrouped },
  paper: { flexShrink: 1, backgroundColor: C.card, borderTopLeftRadius: R.card, borderTopRightRadius: R.card, paddingHorizontal: S.lg, paddingTop: S.xl, paddingBottom: S.md },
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
  person: { flexDirection: "row", alignItems: "center", gap: S.sm, paddingVertical: S.xs },
  personText: { flex: 1, gap: 2 },
  left: { textAlign: "left" },
  item: { flexDirection: "row", alignItems: "baseline", gap: S.md, paddingVertical: S.xs },
  itemName: { ...Type.body, color: C.label, flex: 1 },
  itemAmount: { ...Type.body, fontFamily: Fonts.mono, color: C.label, fontVariant: ["tabular-nums"] },
  blockText: { ...Type.footnote, color: C.label },
  mono: { fontFamily: Fonts.mono, color: C.secondary },
  totalRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: S.md, minHeight: 44 },
  totalLabel: { ...Type.caption, color: C.secondary, textTransform: "uppercase", letterSpacing: 0.5 },
  total: { ...Type.largeTitle, color: C.label, flexShrink: 1, fontVariant: ["tabular-nums"], ...textDepth("hero") },
  totalCurrency: { ...Type.headline, color: C.secondary, textShadowRadius: 0, textShadowOffset: { width: 0, height: 0 } },
  marks: { flexDirection: "row", flexWrap: "wrap", gap: S.md, paddingTop: S.md },
  mark: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 28 },
  markText: { ...Type.footnote, fontFamily: Fonts.rounded, fontWeight: "600" },
  teeth: { flexDirection: "row", height: TOOTH / 2 + 1, overflow: "hidden", justifyContent: "center" },
  tooth: { width: TOOTH, height: TOOTH, backgroundColor: C.card, transform: [{ rotate: "45deg" }], marginTop: -TOOTH / 2 - 1, marginHorizontal: (TOOTH * 1.414 - TOOTH) / 2 },
  group: { paddingVertical: S.sm, gap: S.xs },
  groupHead: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 32 },
  groupName: { ...Type.callout, fontFamily: Fonts.rounded, color: C.label },
  groupTags: { flexDirection: "row", flexWrap: "wrap", gap: S.xs },
  indent: { paddingLeft: LEAD + S.sm },
  groupItem: { flexDirection: "row", alignItems: "baseline", gap: S.md },
  groupItemName: { ...Type.footnote, color: C.secondary, flex: 1 },
  groupItemAmount: { ...Type.footnote, fontFamily: Fonts.mono, color: C.secondary, fontVariant: ["tabular-nums"] },
  self: { width: LEAD, height: LEAD, borderRadius: R.pill, backgroundColor: C.tint, alignItems: "center", justifyContent: "center" },
  markPaid: { flexDirection: "row", alignItems: "center", gap: S.xs, minHeight: 36, alignSelf: "flex-start" },
  markPaidText: { ...Type.footnote, fontFamily: Fonts.rounded, fontWeight: "600", color: C.tint },
  actions: { paddingHorizontal: S.lg },
  actionsRow: { flexDirection: "row", alignItems: "center" },
  scan: { marginRight: S.md },
  side: { marginRight: S.md },
  grow: { flex: 1 },
}));
