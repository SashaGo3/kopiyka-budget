import { useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { ActionSheetIOS, Alert } from "@/kit/Dialog";
import { Stack, router } from "expo-router";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as DocumentPicker from "expo-document-picker";
import { MIGRATION_PROMPT, eraseAll, exportBackupJson, exportGeneric, importBackup, listRows, type ImportMode } from "@kopiyka/core";
import { db } from "@/db";
import { mutate, useQuery } from "@/store";
import { Card, Footnote, Row, SectionHeader, ToggleRow } from "@/components/ui";
import { C, themed } from "@/constants/theme";
import { todayLocal } from "@/lib/dates";
import { backupNow, importSummary, joinList, lastBackupLine, setBackupEnabled, useBackupState } from "@/lib/backup";
import { bundleFile, importBundle } from "@/lib/bundle";
import { errorText } from "@/lib/errors";
import { copyToClipboard } from "@/lib/device";
import { JSON_TYPES } from "@/lib/importers";
import { t } from "@/i18n";

type ExportKind = "backup" | "bundle" | "generic";

const ZIP_TYPES = ["public.zip-archive", "application/zip"];

function countList(parts: [number, (count: number) => string][]): string {
  return joinList(parts.filter(([n]) => n > 0).map(([n, say]) => say(n)));
}

export default function DataScreen() {
  const [busy, setBusy] = useState(false);
  const backup = useBackupState();
  const last = lastBackupLine(backup.last?.at);
  const backupSubtitle = !backup.supported ? t("data.needsNative")
    : backup.error ? t("data.icloud.failed", { error: backup.error })
    : backup.busy ? t("data.icloud.backingUp")
    : !backup.enabled ? t("data.icloud.off")
    : !backup.icloud ? t("data.icloud.localOnly", { last })
    : backup.dirty ? t("data.icloud.waiting", { last }) : t("data.icloud.upToDate", { last });

  const counts = useQuery((d) => ({
    tx: d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted=0`)?.n ?? 0,
    accounts: listRows(d, "accounts").length,
    categories: listRows(d, "categories").length,
    tags: listRows(d, "tags").length,
  }));
  const confirmReset = () => {
    const doomed = countList([
      [counts.tx, (count) => t("data.count.transactions", { count })], [counts.accounts, (count) => t("data.count.accounts", { count })],
      [counts.categories, (count) => t("data.count.categories", { count })], [counts.tags, (count) => t("data.count.tags", { count })],
    ]);
    Alert.alert(t("data.reset.lastChance"), doomed ? t("data.reset.doomed", { list: doomed }) : t("data.reset.everything"), [
      { text: t("data.reset.keep"), style: "cancel" },
      { text: t("data.reset.eraseEverything"), style: "destructive", onPress: () => { mutate((d) => eraseAll(d, { everywhere: false })); router.replace("/onboarding"); } },
    ]);
  };
  const resetAll = () => Alert.alert(t("data.reset.confirmTitle"), t("data.reset.confirmMessage"), [
    { text: t("common.cancel"), style: "cancel" },
    { text: t("data.reset.erase"), style: "destructive", onPress: () => setTimeout(confirmReset, 350) },
  ]);


  const share = async (uri: string, name: string, mimeType: string, UTI: string) => {
    const Sharing = require("expo-sharing") as typeof import("expo-sharing"); // eslint-disable-line @typescript-eslint/no-require-imports
    await Sharing.shareAsync(uri, { mimeType, UTI, dialogTitle: name });
  };
  const exportAs = async (kind: ExportKind) => {
    setBusy(true);
    try {
      const day = todayLocal();
      if (kind === "bundle") {
        const { file } = bundleFile(day);
        await share(file.uri, file.name, "application/zip", "public.zip-archive");
        return;
      }
      const [text, name, mime, uti] = kind === "backup"
        ? [exportBackupJson(db), `Kopiyka-backup-${day}.json`, "application/json", "public.json"]
        : [exportGeneric(db), `Kopiyka-${day}.csv`, "text/csv", "public.comma-separated-values-text"];
      const f = new File(Paths.cache, name);
      f.write(text);
      await share(f.uri, name, mime, uti);
    } catch (e) { Alert.alert(t("data.export.failed"), (e as Error).message); }
    finally { setBusy(false); }
  };
  const chooseExport = () => {
    const kinds: ExportKind[] = ["backup", "bundle", "generic"];
    ActionSheetIOS.showActionSheetWithOptions({
      title: t("data.export.choose"),
      message: t("data.export.hint", { transactions: counts.tx, accounts: counts.accounts }),
      options: [t("data.export.json"), t("data.export.bundle"), t("data.export.csv"), t("common.cancel")],
      cancelButtonIndex: kinds.length,
    }, (i) => { if (i < kinds.length) void exportAs(kinds[i]!); });
  };

  const importFile = async (mode: ImportMode) => {
    setBusy(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: [...JSON_TYPES, ...ZIP_TYPES], copyToCacheDirectory: true, multiple: false });
      const asset = picked.assets?.[0];
      if (picked.canceled || !asset) return;
      const zip = /\.zip$/i.test(asset.name) || !!asset.mimeType?.includes("zip");
      const replace = mode === "replace";
      const body = zip
        ? (replace ? t("data.import.bundleReplace", { name: asset.name }) : t("data.import.bundleMerge", { name: asset.name }))
        : (replace ? t("data.import.confirmReplace", { name: asset.name }) : t("data.import.confirmMerge", { name: asset.name }));
      const ok = await ask(replace ? (zip ? t("data.import.bundleReplaceTitle") : t("data.import.replace")) : (zip ? t("data.import.bundleTitle") : t("data.import.confirmTitle")), body,
        replace ? t("data.import.replaceButton") : t("data.import.confirm"), replace);
      if (!ok) return;
      const safety = replace ? await backupNow("before-replace") : null;
      if (replace && !safety && backup.supported && !await ask(t("data.import.noCopyTitle"), t("data.import.noCopyMessage"), t("data.import.replaceAnyway"), true)) return;
      const summary = zip
        ? importBundle(new File(asset.uri).bytesSync(), mode).summary
        : importSummary(mutate((d) => importBackup(d, new File(asset.uri).textSync(), { mode })), mode);
      Alert.alert(replace ? t("data.import.replacedTitle") : zip ? t("data.import.bundleDone") : t("data.import.done"),
        safety ? t("data.import.replacedSavedAs", { summary, name: safety.name }) : summary);
    } catch (e) { Alert.alert(mode === "replace" ? t("data.import.replaceFailed") : t("data.import.failed"), errorText(e)); }
    finally { setBusy(false); }
  };

  const copyPrompt = () => {
    if (!copyToClipboard(MIGRATION_PROMPT)) return;
    void Haptics.selectionAsync();
    Alert.alert(t("data.import.aiCopied"), t("data.import.aiCopiedMessage"));
  };

  const off = busy ? undefined : (fn: () => Promise<void> | void) => () => void fn();
  return (
    <>
      <Stack.Screen options={{ title: t("data.title") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 60 }}>
        <SectionHeader>{t("data.icloud.section")}</SectionHeader>
        <Card raised>
          <ToggleRow icon="icloud" iconColor="#0A84FF" title={t("data.icloud.backUp")} subtitle={backupSubtitle} value={backup.enabled && backup.supported} onChange={setBackupEnabled} />
          <Row icon="clock.arrow.circlepath" iconColor="#30D158" title={t("data.icloud.restore")} subtitle={backup.count ? t("data.icloud.restoreCount", { count: backup.count, today: backup.today }) : t("data.icloud.restoreNone")} onPress={() => router.push("/settings/backups")} style={styles.divider} />
          <Row icon="gearshape" iconColor="#8E8E93" title={t("data.icloud.options")} subtitle={t("data.icloud.optionsSubtitle")} onPress={() => router.push("/settings/sync")} style={styles.divider} />
        </Card>
        <Footnote>{t("data.icloud.policyShort")}</Footnote>

        <SectionHeader>{t("data.import.transfer")}</SectionHeader>
        <Card raised>
          <Row icon="square.and.arrow.up" title={t("data.export.all")} subtitle={t("data.export.allSubtitle")} onPress={off?.(chooseExport)} />
          <Row icon="square.and.arrow.down" iconColor="#30D158" title={t("data.import.file")} subtitle={t("data.import.fileSubtitle")} onPress={off?.(() => importFile("merge"))} style={styles.divider} />
          <Row icon="sparkles" iconColor="#5E5CE6" title={t("data.import.ai")} subtitle={t("data.import.aiSubtitle")} onPress={off?.(copyPrompt)} style={styles.divider} />
        </Card>

        <SectionHeader>{t("data.reset.section")}</SectionHeader>
        <Card raised>
          <Row icon="arrow.triangle.2.circlepath" iconColor="#FF3B30" title={t("data.import.replace")} destructive subtitle={t("data.import.replaceSubtitle")} onPress={off?.(() => importFile("replace"))} />
          <Row icon="trash" iconColor="#FF3B30" title={t("data.reset.title")} subtitle={t("data.reset.subtitle")} destructive onPress={resetAll} style={styles.divider} />
        </Card>
      </ScrollView>
    </>
  );
}

function ask(title: string, message: string, action: string, destructive: boolean): Promise<boolean> {
  return new Promise((resolve) => Alert.alert(title, message, [
    { text: t("common.cancel"), style: "cancel", onPress: () => resolve(false) },
    { text: action, style: destructive ? "destructive" : "default", onPress: () => resolve(true) },
  ]));
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
}));
