import type { TxFilter } from "./filters";

export function monthOnly(f: TxFilter): TxFilter {
  return { ...f, from: null, to: null, upcoming: null };
}
