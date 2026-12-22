// Comprueba que cada cifra escrita por el modelo exista en los resultados calculados.
type Num = { value: number; tolerance: number; text: string };

const stripDates = (s: string) => s
  .replace(/\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/g, " ")
  .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, " ")
  .replace(/\b2026\b(?![.,]\d)/g, " ");

const DOTS = /^\d{1,3}(?:[.\u00a0\u202f]\d{3})+(?:,\d+)?$/; // 5.630.566
const COMMAS = /^\d{1,3}(?:,\d{3}){2,}$/; // 5,630,566

export function extractNumbers(text: string): Num[] {
  const out: Num[] = [];
  const re = /(\d{1,3}(?:[.\u00a0\u202f]\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3}){2,}|\d+(?:[.,]\d+)?)\s*(%|por ciento|millones|millón|M(?![a-zá-ú])|mil(?![a-zá-ú])|k(?![a-zá-ú]))?/giu;
  for (const m of stripDates(text).matchAll(re)) {
    const raw = m[1], unit = (m[2] ?? "").toLowerCase();
    const clean = COMMAS.test(raw) ? raw.replace(/,/g, "") : DOTS.test(raw) ? raw.replace(/[.\u00a0\u202f]/g, "").replace(",", ".") : raw.replace(",", ".");
    const scale = unit.startsWith("mill") || unit === "m" ? 1e6 : unit === "mil" || unit === "k" ? 1e3 : 1;
    const value = Number(clean) * scale;
    const isPercent = unit === "%" || unit === "por ciento";
    // Los enteros pequeños (días, horas, posiciones) no se tratan como mediciones.
    if (!isPercent && scale === 1 && value < 1000) continue;
    const decimals = clean.split(".")[1]?.length ?? 0;
    out.push({ value, tolerance: 0.51 * scale * 10 ** -decimals, text: m[0].trim() });
  }
  return out;
}

function collect(x: unknown, into: number[]) {
  if (typeof x === "number") into.push(Math.abs(x));
  else if (typeof x === "string") for (const n of extractNumbers(x)) into.push(n.value);
  else if (Array.isArray(x)) x.forEach((y) => collect(y, into));
  else if (x && typeof x === "object") Object.values(x).forEach((y) => collect(y, into));
}

/** Devuelve las cifras de `answer` que no aparecen en `sources`. */
export function ungrounded(answer: string, sources: unknown[]): string[] {
  const allowed: number[] = [];
  sources.forEach((s) => collect(s, allowed));
  return extractNumbers(answer).filter((n) => !allowed.some((a) => Math.abs(a - n.value) <= n.tolerance)).map((n) => n.text);
}
