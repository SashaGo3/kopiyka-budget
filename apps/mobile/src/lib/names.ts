import { accountGroupName, accountName, categoryDescription, categoryName, inCategoryOrder, listRows, type Account, type Category, type SqlDriver } from "@kopiyka/core";
import { db } from "@/db";
import { dbVersion } from "@/store";
import { getLanguage } from "@/i18n";

export function catName(c: Pick<Category, "name"> & { preset?: string | null; names?: string | null }): string {
  return categoryName(c, getLanguage());
}

export function catDescription(c: Pick<Category, "description"> & { preset?: string | null }): string | null {
  return categoryDescription(c, getLanguage());
}

let cache: { version: number; lang: string; byId: Map<string, string> } | null = null;

export function catNameById(id: string | null | undefined, fallback: string | null = null): string | null {
  if (!id) return fallback;
  const lang = getLanguage();
  if (!cache || cache.version !== dbVersion() || cache.lang !== lang) {
    cache = { version: dbVersion(), lang, byId: new Map(listRows(db, "categories", "1=1").map((c) => [c.id, categoryName(c, lang)])) };
  }
  return cache.byId.get(id) ?? fallback;
}

export function acctName(a: Pick<Account, "name">): string;
export function acctName(a: Pick<Account, "name"> | null | undefined): string | undefined;
export function acctName(a: Pick<Account, "name"> | null | undefined): string | undefined {
  return a ? accountName(a, getLanguage()) : undefined;
}

export function groupName(group: string | null | undefined): string {
  return accountGroupName(group, getLanguage());
}

export function orderedCategories<T extends Category>(d: SqlDriver, cats: T[]): T[] {
  return inCategoryOrder(d, cats);
}
