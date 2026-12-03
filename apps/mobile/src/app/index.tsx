import { Redirect } from "expo-router";
import { needsOnboarding } from "@/lib/onboarding";

export default function Index() {
  return <Redirect href={needsOnboarding() ? "/onboarding" : "/transactions"} />;
}
