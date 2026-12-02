import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { resolvePick } from "@/store/pick";
import { BigButton, Chip, ChipRow } from "@/components/ui";
import { C, S } from "@/constants/theme";
import { TimeWheel } from "@/kit/TimeWheel";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { t } from "@/i18n";

/** Time of day picker (HH:MM) for recurring rules, debt reminders and the evening Pending reminder. */
export default function PickTime() {
  const { key, selected } = useLocalSearchParams<{ key: string; selected?: string }>();
  const [time, setTime] = useState(selected && /^\d{2}:\d{2}$/.test(selected) ? selected : "09:00");
  const insets = useSafeAreaInsets();
  const pick = (v: string) => { resolvePick(key, v); router.back(); };
  const now = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  return (
    <View style={{ backgroundColor: C.bgGrouped, paddingTop: S.xl, paddingBottom: Math.max(insets.bottom, S.md), gap: S.md }}>
      <TimeWheel value={time} onChange={setTime} />
      <ChipRow>
        <Chip label={t("pick.time.now")} onPress={() => pick(now())} />
        {["08:00", "09:00", "12:00", "18:00", "20:00", "22:00"].map((h) => <Chip key={h} label={h} active={h === time} onPress={() => pick(h)} />)}
      </ChipRow>
      <BigButton label={t("pick.time.use", { time })} onPress={() => pick(time)} />
    </View>
  );
}
