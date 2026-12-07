export type KopiykaErrorCode =
  | "not_a_backup"
  | "bundle_without_backup"
  | "trip_running"
  | "trip_name_required"
  | "trip_name_taken"
  | "trip_not_found"
  | "return_not_possible";

export class KopiykaError extends Error {
  readonly code: KopiykaErrorCode;
  readonly detail?: string;
  constructor(code: KopiykaErrorCode, message: string, detail?: string) {
    super(message);
    this.name = "KopiykaError";
    this.code = code;
    this.detail = detail;
  }
}

export function kopiykaError(e: unknown): { code: KopiykaErrorCode; detail?: string } | null {
  if (!e || typeof e !== "object" || (e as { name?: unknown }).name !== "KopiykaError") return null;
  const { code, detail } = e as KopiykaError;
  return typeof code === "string" ? { code, detail } : null;
}
