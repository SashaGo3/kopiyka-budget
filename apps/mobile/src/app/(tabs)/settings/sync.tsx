import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { Alert } from "@/kit/Dialog";
import { Stack, router, useFocusEffect } from "expo-router";
import { useQuery } from "@/store";
import { newPickKey, usePickResult } from "@/store/pick";
import { Card, Footnote, Row, ToggleRow } from "@/components/ui";
import { C, S, themed } from "@/constants/theme";
import { BACKUP_POLICY, applyRetention, backupNow, backupWhen, mirrorPhotos, photoBackupState, pullFromCloud, setSyncEnabled, useBackupState, type PhotoBackupState } from "@/lib/backup";
import { BACKUP_KEEP_DAYS_OPTIONS, getBackupKeepDays, setBackupKeepDays } from "@/lib/settings";
import { t } from "@/i18n";

export default function BackupOptionsScreen() {
  const backup = useBackupState();
  const runBackup = async () => {
    const f = await backupNow();
    const size = ((f?.size ?? 0) / 1024).toFixed(0);
    if (f) Alert.alert(t("data.icloud.backedUp"), backup.icloud ? t("data.icloud.backedUpICloud", { name: f.name, size }) : t("data.icloud.backedUpLocal", { name: f.name, size }));
    else if (!backup.supported) Alert.alert(t("data.backupsNeedNative"));
  };
  const syncSubtitle = !backup.supported ? t("data.needsNative")
    : !backup.sync ? t("data.icloud.mergeOff")
    : !backup.icloud ? t("data.icloud.mergeNoICloud")
    : backup.syncing ? t("data.icloud.merging")
    : backup.lastSync
      ? (backup.lastSync.rows ? t("data.icloud.merged", { count: backup.lastSync.rows, when: backupWhen(backup.lastSync.at) }) : t("data.icloud.mergedNothing", { when: backupWhen(backup.lastSync.at) }))
      : t("data.icloud.mergeWhen");
  const checkNow = async () => {
    const rows = await pullFromCloud("manual");
    Alert.alert(rows ? t("data.icloud.mergedTitle") : t("data.icloud.nothingNewTitle"), rows
      ? t("data.icloud.mergedMessage", { count: rows })
      : t("data.icloud.nothingNewMessage"));
  };

  const keepDays = useQuery(() => getBackupKeepDays());
  const keepKey = useMemo(() => newPickKey("backupkeepdays"), []);
  usePickResult<string>(keepKey, useCallback((v: string) => { setBackupKeepDays(Number(v)); void applyRetention(); }, []));
  const pickKeepDays = () => router.push({ pathname: "/pick/option", params: { key: keepKey, title: t("data.icloud.keep"), selected: String(keepDays),
    options: JSON.stringify(BACKUP_KEEP_DAYS_OPTIONS.map((n) => ({ value: String(n), label: n >= 30 && n % 30 === 0 ? t("data.icloud.keepMonths", { days: n, months: n / 30 }) : t("data.icloud.keepDays", { count: n }) }))) } });

  const [photos, setPhotos] = useState<PhotoBackupState | null>(null);
  const refreshPhotos = useCallback(() => { void photoBackupState().then(setPhotos).catch(() => setPhotos(null)); }, []);
  useEffect(refreshPhotos, [refreshPhotos]);
  useFocusEffect(refreshPhotos);
  const photoLine = !photos || !photos.local ? t("data.icloud.photosNone")
    : !photos.icloud ? t("data.icloud.photosNoICloud", { count: photos.local })
    : photos.pending ? t("data.icloud.photosPending", { done: photos.local - photos.pending, total: photos.local, left: photos.pending })
    : t("data.icloud.photosAll", { count: photos.local });

  return (
    <>
      <Stack.Screen options={{ title: t("data.icloud.options") }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: 60 }}>
        <Card raised style={styles.first}>
          <Row icon="arrow.clockwise.icloud" iconColor="#0A84FF" title={backup.busy ? t("data.icloud.backingUp") : t("data.icloud.backUpNow")} onPress={backup.busy || !backup.supported || !backup.enabled ? undefined : () => void runBackup()} />
          <Row icon="square.stack.3d.up" iconColor="#0A84FF" title={t("data.icloud.keep")} subtitle={t("data.icloud.keepState", { days: keepDays, files: backup.count })} onPress={pickKeepDays} style={styles.divider} />
          <Row icon="photo.on.rectangle" iconColor="#FF9F0A" title={t("data.icloud.photos")} subtitle={photoLine}
            onPress={!photos?.pending || !photos.icloud || backup.busy ? undefined : () => { void mirrorPhotos(500).then(refreshPhotos); }} style={styles.divider} />
        </Card>
        <Footnote more={t("data.icloud.policyMore", { perDay: BACKUP_POLICY.perDay })}>{t("data.icloud.policyShort")}</Footnote>

        <Card raised style={styles.group}>
          <ToggleRow icon="arrow.triangle.2.circlepath" iconColor="#5E5CE6" title={t("data.icloud.merge")} subtitle={syncSubtitle} value={backup.sync && backup.supported} onChange={setSyncEnabled} />
          {backup.sync && backup.supported ? (
            <Row icon="icloud.and.arrow.down" iconColor="#5E5CE6" title={backup.syncing ? t("data.icloud.merging") : t("data.icloud.checkNow")} onPress={backup.syncing ? undefined : () => void checkNow()} style={styles.divider} />
          ) : null}
        </Card>
        <Footnote more={t("data.icloud.mergeMore")}>{t("data.icloud.mergeShort")}</Footnote>
      </ScrollView>
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.separator },
  first: { marginTop: S.lg },
  group: { marginTop: S.xl },
}));
