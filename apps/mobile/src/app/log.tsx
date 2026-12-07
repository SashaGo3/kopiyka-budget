import { useEffect } from "react";
import { useLocalSearchParams } from "expo-router";
import { openEntrySheet } from "@/lib/deeplink";

export default function LogRedirect() {
  const params = useLocalSearchParams<Record<string, string>>();
  useEffect(() => {
    openEntrySheet({ kind: "expense", ...params });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
