import { evaluate } from "./calc";

export const KEYPAD_OPS = "+−×÷";

export function applyKey(expr: string, key: string): string {
  if (key === "⌫") return expr.slice(0, -1);
  if (key === "C") return "";
  if (key === "=") { const v = evalExpr(expr); return v === null ? expr : trimNumber(v); }
  const last = expr.slice(-1);
  if (KEYPAD_OPS.includes(key)) {
    if (!expr) return key === "−" ? "−" : expr;
    if (KEYPAD_OPS.includes(last)) return expr.slice(0, -1) + key;
    return expr + key;
  }
  const tail = expr.split(/[+−×÷]/).pop() ?? "";
  if (key === ".") {
    if (tail.includes(".")) return expr;
    if (tail === "") return expr + "0.";
    return expr + ".";
  }
  if (!/^\d$/.test(key)) return expr;
  if (tail === "0") return expr.slice(0, -1) + key;
  const dec = tail.split(".")[1];
  if (dec && dec.length >= 2) return expr;
  if (tail.replace(".", "").length >= 12) return expr;
  return expr + key;
}

export function applyDigitWhole(expr: string, key: string): string {
  const back = key === "⌫";
  if (!back && !/^\d$/.test(key)) return applyKey(expr, key);
  const tail = expr.split(/[+−×÷]/).pop() ?? "";
  const at = tail.indexOf(".");
  if (at < 0) return applyKey(expr, key);
  const head = expr.slice(0, expr.length - tail.length);
  const whole = tail.slice(0, at);
  if (back) {
    const sign = whole.startsWith("−") ? "−" : "";
    return head + sign + (whole.slice(sign.length, -1) || "0") + tail.slice(at);
  }
  if (tail.replace(".", "").length >= 12) return expr;
  return head + (whole === "0" ? key : whole + key) + tail.slice(at);
}

export function applyRateKey(expr: string, key: string): string {
  if (key === "⌫") return expr.slice(0, -1);
  if (key === "C") return "";
  if (key === ".") return expr.includes(".") ? expr : (expr || "0") + ".";
  if (!/^\d$/.test(key)) return expr;
  const dec = expr.split(".")[1];
  if (dec !== undefined && dec.length >= 6) return expr;
  if (expr.replace(".", "").length >= 12) return expr;
  return expr === "0" ? key : expr + key;
}

export function evalExpr(expr: string): number | null {
  if (!expr) return null;
  const r = evaluate(expr.replace(/−/g, "-"));
  return r.ok ? Math.round(r.value * 100) / 100 : null;
}

export function hasOperator(expr: string): boolean {
  return /[+×÷]/.test(expr) || /.−/.test(expr);
}

export function evalPartial(expr: string): number | null {
  let e = expr;
  while (e && KEYPAD_OPS.includes(e.slice(-1))) e = e.slice(0, -1);
  return e && e !== "−" ? evalExpr(e) : null;
}

export function formatExpr(expr: string): string {
  if (!hasOperator(expr)) return "";
  const lead = expr.startsWith("−") ? "−" : "";
  const rest = expr.slice(lead.length);
  return lead + rest.replace(/[+−×÷]/g, (op) => ` ${op} `).replace(/\s+/g, " ").trimStart();
}

export function trimNumber(n: number): string {
  const s = (Math.round(n * 100) / 100).toString();
  return s === "NaN" ? "" : s.replace(/^-/, "−");
}

export function negateExpr(expr: string): string {
  if (!expr) return expr;
  return expr.startsWith("−") ? expr.slice(1) : "−" + expr;
}

export function applyKeySigned(expr: string, key: string, opts: { negativeDefault: boolean }): string {
  if (expr === "" && opts.negativeDefault && (key === "." || /^\d$/.test(key))) return applyKey("−", key);
  return applyKey(expr, key);
}

export function evalSigned(expr: string): number | null {
  if (!expr.startsWith("−")) return evalPartial(expr);
  const v = evalPartial(expr.slice(1));
  return v === null ? null : v === 0 ? 0 : -v;
}

export function formatSigned(expr: string): string {
  if (!hasOperator(expr)) return "";
  if (!expr.startsWith("−")) return formatExpr(expr);
  return `−(${formatExpr("0" + expr.slice(1)).slice(1).trim()})`;
}

export function exprSign(expr: string): 1 | -1 | 0 | null {
  const v = evalExpr(expr);
  return v === null ? null : v > 0 ? 1 : v < 0 ? -1 : 0;
}
