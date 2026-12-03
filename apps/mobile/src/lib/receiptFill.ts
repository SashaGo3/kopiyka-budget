import { appendBlock, itemLines, receiptBlock } from "@kopiyka/core";
import type { ReceiptParse } from "@/lib/bridge";
import { t } from "@/i18n";

export function receiptNote(r: ReceiptParse, fallbackCurrency: string): string {
  return receiptBlock(r, fallbackCurrency, (amount) => t("photo.read.noteTotal", { amount }));
}

export function noteWithReceipt(note: string, r: ReceiptParse, fallbackCurrency: string): string {
  return appendBlock(note, receiptNote(r, fallbackCurrency));
}

export const itemsNote = itemLines;
