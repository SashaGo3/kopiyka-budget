import { useEffect, useRef, useState } from "react";
import { Field } from "@/kit/Field";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Alert } from "@/kit/Dialog";
import { Tap } from "@/components/ui";
import { SymbolView } from "expo-symbols";
import { router } from "expo-router";
import { createAccount, formatMinor, listRows, save, toMinor, type Account, type AccountType } from "@kopiyka/core";
import { db } from "@/db";
import { mutate } from "@/store";
import { OnboardingFrame } from "@/components/Onboarding";
import { Keypad, CalcLine, evalPartial } from "@/components/Keypad";
import { C, R, S, themed, Fonts } from "@/constants/theme";
import { currencyName, isKnownCurrency, suggestedCurrency } from "@/lib/currencies";
import { countryCode, locationStatus, quickLocation } from "@/lib/location";
import { newPickKey, usePickResult } from "@/store/pick";
import { pickAndImport } from "@/lib/importers";
import { errorText } from "@/lib/errors";
import { setOnboarded } from "@/lib/onboarding";
import { setCurrentAccount } from "@/lib/settings";
import { t } from "@/i18n";
import { CaretDrag } from "@/components/CaretDrag";
import { TypedAmount } from "@/components/TypedAmount";

export default function OnboardingAccount() {
  const [name, setName] = useState(() => t("preset.account.name"));
  const [currency, setCurrency] = useState<string>(() => suggestedCurrency());
  const [chosenByHand, setChosenByHand] = useState(false);
  const [curKey] = useState(() => newPickKey("obcur"));
  usePickResult<string>(curKey, (v: string) => { setChosenByHand(true); setCurrency(v); });
  useEffect(() => {
    if (chosenByHand) return;
    let alive = true;
    void (async () => {
      if ((await locationStatus()) !== "granted") return;
      const fix = await quickLocation();
      if (!fix || !alive) return;
      const country = await countryCode(fix);
      const better = country ? suggestedCurrency(country) : null;
      if (alive && better && isKnownCurrency(better)) setCurrency((cur) => (chosenByHand ? cur : better));
    })();
    return () => { alive = false; };
  }, [chosenByHand]);
  const type: AccountType = "bank";
  const [expr, setExpr] = useState("");
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const value = expr ? evalPartial(expr) : 0;
  const valid = name.trim().length > 0 && value !== null;
  const shown = value !== null && expr ? formatMinor(toMinor(value, currency), currency) : expr || "0";
  const made = useRef<Account | null>(null);
  const next = () => {
    if (!valid) return;
    const fields = { name: name.trim(), currency, type, opening_balance_minor: toMinor(value ?? 0, currency) };
    const acc = mutate((d) => (made.current ? save(d, "accounts", { ...made.current, ...fields }) : createAccount(d, fields)));
    made.current = acc;
    setCurrentAccount(acc.id);
    router.push("/onboarding/categories");
  };
  const restore = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const summary = await pickAndImport({ confirm: false });
      if (!summary) return;
      setOnboarded();
      const hasAccounts = listRows(db, "accounts", "deleted=0").length > 0;
      Alert.alert(t("onboarding.restore.done"), summary, [{ text: t("onboarding.restore.continue"), onPress: () => { if (hasAccounts) router.replace("/transactions"); } }]);
    } catch (e) { Alert.alert(t("onboarding.restore.failed"), errorText(e)); }
    finally { setBusy(false); }
  };
  const short = useWindowDimensions().height < 760;
  return (
    <OnboardingFrame step={4} scroll={false} compact={short} title={t("onboarding.account.title")} subtitle={t("onboarding.account.subtitle")}
      primary={{ label: expr ? t("onboarding.account.continueWith", { amount: shown, currency }) : t("onboarding.account.continueZero"), onPress: next, disabled: !valid }}
      secondary={{ label: busy ? t("onboarding.restore.busy") : t("onboarding.account.restore"), onPress: () => void restore() }}>
      <View style={styles.form}>
        <Field value={name} onChangeText={setName} placeholder={t("onboarding.account.namePlaceholder")} wrapStyle={styles.input} returnKeyType="done" accessibilityLabel={t("onboarding.account.namePlaceholder")} />
        <View style={styles.balance}>
          <Tap onPress={() => router.push({ pathname: "/pick/currency", params: { key: curKey, selected: currency } })} style={styles.currencyRow} accessibilityRole="button" accessibilityLabel={t("onboarding.account.currencyA11y", { currency })}>
            <Text style={styles.balanceLabel}>{t("onboarding.account.balanceIn")}</Text>
            <Text style={styles.currencyText}>{currency} · {currencyName(currency)}</Text>
            <SymbolView name="chevron.down" size={12} tintColor={C.tertiary} />
          </Tap>
          <CaretDrag expr={expr} onExpr={setExpr} whole={whole} onWhole={setWhole}>
          <Text style={[styles.balanceValue, short && { fontSize: 30 }]} numberOfLines={1} adjustsFontSizeToFit><TypedAmount shown={shown} expr={expr} size={short ? 30 : 36} wholeOnly={whole} /> <Text style={styles.balanceCur}>{currency}</Text></Text>
          </CaretDrag>
          <CalcLine expr={expr} style={{ textAlign: "left" }} />
        </View>
      </View>
      <View style={{ height: short ? S.xs : S.md }} />
      <Keypad value={expr} onChange={setExpr} whole={whole} onWholeChange={setWhole} allowSign={false} fill />
    </OnboardingFrame>
  );
}

const styles = themed(() => StyleSheet.create({
  form: { gap: S.sm, marginHorizontal: -S.xl },
  currencyRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  currencyText: { fontFamily: Fonts.rounded, fontSize: 15, fontWeight: "600", color: C.tint },
  input: { marginHorizontal: S.xl, minHeight: 50 },
  balance: { marginHorizontal: S.xl, backgroundColor: C.card, borderRadius: R.card, padding: S.md, gap: 2 },
  balanceLabel: { fontSize: 13, color: C.secondary },
  balanceValue: { fontFamily: Fonts.rounded, fontSize: 36, fontWeight: "700", color: C.label },
  balanceCur: { fontFamily: Fonts.rounded, fontSize: 17, color: C.secondary, fontWeight: "600" },
}));
