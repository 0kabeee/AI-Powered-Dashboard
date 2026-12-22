// Los instantes se guardan como "hora de Colombia tratada como UTC", así que se leen con getters UTC.
// El resultado es el mismo en cualquier navegador o servidor.
export const DAY = 86400;
export const dayStart = (t: number) => Math.floor(t / DAY) * DAY;
export const secondOfDay = (t: number) => t - dayStart(t);
export const hourOf = (t: number) => Math.floor(secondOfDay(t) / 3600);

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const pad = (n: number) => String(n).padStart(2, "0");

export const weekday = (t: number) => WEEKDAYS[new Date(t * 1000).getUTCDay()];
export const isoDate = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
export const fmtDay = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
export const fmtWeekday = (t: number) => `${weekday(t).slice(0, 3)} ${fmtDay(t)}`;
export const fmtTime = (t: number, seconds = false) => {
  const s = secondOfDay(t);
  const base = `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}`;
  return seconds ? `${base}:${pad(s % 60)}` : base;
};
export const fmtDateTime = (t: number, seconds = false) => `${fmtDay(t)}, ${fmtTime(t, seconds)}`;

/** "2026-02-10" o "2026-02-10T15:30" -> segundos locales; null si no es válida. */
export function parseLocal(text: string): number | null {
  const m = text.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return Number.isNaN(ms) || isoDate(ms / 1000).slice(8) !== m[3] && !m[4] ? null : ms / 1000;
}
