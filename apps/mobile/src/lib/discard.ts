import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/kit/Dialog";
import { useNavigation } from "expo-router";
import { usePreventRemove } from "expo-router/build/react-navigation/core/usePreventRemove";
import { t } from "@/i18n";

export function confirmDiscard(onDiscard: () => void): void {
  Alert.alert(t("misc.discard.flowTitle"), t("misc.discard.flowBody"), [
    { text: t("misc.discard.keepGoing"), style: "cancel" },
    { text: t("misc.discard.discard"), style: "destructive", onPress: onDiscard },
  ]);
}

export function guardOptions(guard?: string) {
  return { gestureEnabled: !guard };
}

export function useDirty(values: unknown[]): boolean {
  const now = JSON.stringify(values);
  const [initial] = useState(now);
  return now !== initial;
}

export function useDiscardGuard(dirty: boolean): (go: () => void) => void {
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState<{ go: () => void } | null>(null);
  usePreventRemove(dirty && !leaving, ({ data }) => {
    Alert.alert(t("misc.discard.changesTitle"), t("misc.discard.changesBody"), [
      { text: t("misc.discard.keepEditing"), style: "cancel" },
      { text: t("misc.discard.discard"), style: "destructive", onPress: () => navigation.dispatch(data.action) },
    ]);
  });
  useEffect(() => { leaving?.go(); }, [leaving]);
  return useCallback((go: () => void) => setLeaving({ go }), []);
}
