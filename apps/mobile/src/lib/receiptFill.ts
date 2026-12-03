import { appendBlock, itemLines } from "@kopiyka/core";
import type { ReceiptParse } from "@/lib/bridge";

export function receiptNote(r: ReceiptParse, _fallbackCurrency: string): string {
  return r.merchant?.trim() ?? "";
}

export function noteWithReceipt(note: string, r: ReceiptParse, fallbackCurrency: string): string {
  return appendBlock(note, receiptNote(r, fallbackCurrency));
}

export const itemsNote = itemLines;
