export interface TypedParts { whole: string; sep: string; fraction: string; decimals: boolean; caretInFraction: boolean }

export function typedAmountParts(shown: string, expr: string, decimal: string, wholeOnly = false): TypedParts {
  const at = shown.lastIndexOf(decimal);
  if (at < 0) return { whole: shown, sep: "", fraction: "", decimals: false, caretInFraction: false };
  const typingFraction = !wholeOnly && (expr.split(/[+−×÷]/).pop() ?? "").includes(".");
  const fraction = shown.slice(at + decimal.length);
  return { whole: shown.slice(0, at), sep: decimal, fraction, decimals: typingFraction || /[1-9]/.test(fraction), caretInFraction: typingFraction };
}

export function caretSide(expr: string, whole: boolean, dx: number, step: number): { whole: boolean; addPoint: boolean } | null {
  const tail = expr.split(/[+−×÷]/).pop() ?? "";
  if (!/\d/.test(tail)) return null;
  const point = tail.includes(".");
  const inCents = point && !whole;
  if (dx <= -step && inCents) return { whole: true, addPoint: false };
  if (dx >= step && !inCents) return { whole: false, addPoint: !point };
  return null;
}
