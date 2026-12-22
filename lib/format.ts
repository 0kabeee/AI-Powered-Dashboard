const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const fmtInt = (n: number) => `${n < 0 ? "−" : ""}${group(String(Math.abs(Math.round(n))))}`;
export const fmtSigned = (n: number) => `${n > 0 ? "+" : ""}${fmtInt(n)}`;
export function fmtCompact(n: number) {
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a >= 1e6) return `${s}${(a / 1e6).toFixed(2).replace(".", ",")} M`;
  if (a >= 1e3) return `${s}${group(String(Math.round(a / 1e3)))} k`;
  return fmtInt(n);
}
/** Recibe porcentaje ya multiplicado por 100. */
export function fmtPct(p: number | null, signed = true) {
  if (p === null) return "no calculable";
  const a = Math.abs(p);
  const digits = a >= 1000 ? group(String(Math.round(a))) : a.toFixed(1).replace(".", ",");
  return `${p < 0 ? "−" : signed && p > 0 ? "+" : ""}${digits} %`;
}
