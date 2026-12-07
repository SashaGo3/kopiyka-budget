import type { Account } from "./models";
import { isPresetName, presetName } from "./presets";

export const ACCOUNT_PRESET = "account";
export const ACCOUNT_GROUP_PRESET = "accountGroup";

export function accountName(a: Pick<Account, "name">, lang: string): string {
  return shown(ACCOUNT_PRESET, a.name, lang);
}

export function accountGroupName(group: string | null | undefined, lang: string): string {
  return group?.trim() ? shown(ACCOUNT_GROUP_PRESET, group, lang) : "";
}

function shown(preset: string, stored: string, lang: string): string {
  if (!isPresetName(preset, stored)) return stored;
  return presetName(preset, lang) ?? stored;
}
