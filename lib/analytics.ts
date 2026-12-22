// Única capa de cálculo. La usan el dashboard (navegador) y el chatbot (servidor),
// por eso las cifras de ambos coinciden.
import { DAY, dayStart, hourOf, secondOfDay } from "./time";
import type { Bucket, Dataset, DatasetFile, Episode, Filters, Interval, Point, Readings, Summary } from "./types";

const SLOT = 300; // tramos de 5 min para el nivel típico
const MIN_TYPICAL = 500_000; // por debajo, un % de desvío no es informativo
const THRESHOLD = 0.2; // desvío mínimo para considerar un tramo atípico
const MERGE_GAP = 15 * 60; // une tramos atípicos separados por hasta 15 min
const MIN_DURATION = 10 * 60;
const STABLE_PCT = 1; // |variación| < 1 % se clasifica como estable

export const INTERVALS: { value: Interval; label: string }[] = [
  { value: 10, label: "10 s" }, { value: 60, label: "1 min" }, { value: 300, label: "5 min" },
  { value: 900, label: "15 min" }, { value: 3600, label: "1 h" },
];
export const intervalLabel = (i: number) => INTERVALS.find((x) => x.value === i)?.label ?? `${i} s`;

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const pct = (from: number, to: number) => (from === 0 ? null : ((to - from) / from) * 100);
const slotKey = (t: number) => `${dayStart(t)}:${Math.floor(secondOfDay(t) / SLOT)}`;

export function loadDataset(file: DatasetFile): Dataset {
  const readings: Readings = { t: [], v: [] };
  const gaps: Dataset["gaps"] = [];
  file.segments.forEach((s, i) => {
    if (i) gaps.push({ from: readings.t.at(-1)!, to: s.start });
    s.values.forEach((v, j) => {
      readings.t.push(s.start + j * file.meta.stepSeconds);
      readings.v.push(v);
    });
  });
  const slots = slotMeans(readings);
  const typical = typicalLevels(slots);
  return { meta: file.meta, readings, gaps, typical, episodes: findEpisodes(slots, typical) };
}

function slotMeans(r: Readings) {
  const sums = new Map<number, { sum: number; n: number }>();
  for (let i = 0; i < r.t.length; i++) {
    const k = Math.floor(r.t[i] / SLOT) * SLOT;
    const s = sums.get(k) ?? { sum: 0, n: 0 };
    s.sum += r.v[i];
    s.n++;
    sums.set(k, s);
  }
  return new Map([...sums].map(([k, s]) => [k, s.sum / s.n]));
}

function typicalLevels(slots: Map<number, number>) {
  const days = [...new Set([...slots.keys()].map(dayStart))];
  const out = new Map<string, number>();
  for (const t of slots.keys()) {
    const others = days.filter((d) => d !== dayStart(t))
      .map((d) => slots.get(d + secondOfDay(t))).filter((v) => v !== undefined);
    if (others.length >= 5) out.set(slotKey(t), median(others));
  }
  return out;
}

function findEpisodes(slots: Map<number, number>, typical: Map<string, number>): Episode[] {
  type Hit = { t: number; dev: number };
  const groups: Hit[][] = [];
  for (const [t, value] of [...slots].sort((a, b) => a[0] - b[0])) {
    const base = typical.get(slotKey(t));
    // 00:00-00:06 se excluye: todos los días la serie cae a ~0 justo antes del hueco nocturno.
    if (base === undefined || base < MIN_TYPICAL || hourOf(t) === 0) continue;
    const dev = value / base - 1;
    if (Math.abs(dev) < THRESHOLD) continue;
    const g = groups.at(-1), prev = g?.at(-1);
    if (g && prev && t - prev.t <= SLOT + MERGE_GAP && Math.sign(prev.dev) === Math.sign(dev)) g.push({ t, dev });
    else groups.push([{ t, dev }]);
  }
  return groups
    .map((g) => {
      const worst = g.reduce((a, b) => (Math.abs(b.dev) > Math.abs(a.dev) ? b : a));
      const start = g[0].t, end = g.at(-1)!.t + SLOT;
      return {
        start, end, direction: worst.dev < 0 ? ("debajo" as const) : ("encima" as const),
        meanDeviation: average(g.map((h) => h.dev)) * 100, worstDeviation: worst.dev * 100, worstAt: worst.t,
        observedAtWorst: slots.get(worst.t)!, typicalAtWorst: typical.get(slotKey(worst.t))!,
        score: g.reduce((a, h) => a + Math.abs(h.dev), 0) * (SLOT / 3600),
      };
    })
    .filter((e) => e.end - e.start >= MIN_DURATION);
}

export const fullRange = (ds: Dataset): Filters => ({
  from: dayStart(ds.meta.firstReading), to: dayStart(ds.meta.lastReading) + DAY - 1,
  hourFrom: 0, hourTo: 24, interval: 900,
});

export function selectReadings(ds: Dataset, f: Omit<Filters, "interval">): Readings {
  const out: Readings = { t: [], v: [] };
  const { t, v } = ds.readings;
  for (let i = 0; i < t.length; i++) {
    if (t[i] < f.from) continue;
    if (t[i] > f.to) break;
    const h = hourOf(t[i]);
    if (h < f.hourFrom || h >= f.hourTo) continue;
    out.t.push(t[i]);
    out.v.push(v[i]);
  }
  return out;
}

export const episodesIn = (ds: Dataset, f: Omit<Filters, "interval">) =>
  ds.episodes
    .filter((e) => e.start <= f.to && e.end > f.from
      && hourOf(e.start) < f.hourTo && hourOf(e.end - 1) >= f.hourFrom)
    .sort((a, b) => b.score - a.score);

export function summarize(r: Readings): Summary | null {
  const n = r.t.length;
  if (!n) return null;
  const at = (i: number): Point => ({ t: r.t[i], v: r.v[i] });
  let hi = 0, lo = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    sum += r.v[i];
    if (r.v[i] > r.v[hi]) hi = i;
    if (r.v[i] < r.v[lo]) lo = i;
  }
  const first = at(0), last = at(n - 1);
  const target = dayStart(first.t) + secondOfDay(last.t);
  const base = dayStart(first.t) < dayStart(last.t) ? nearest(r, target, 60) : null;
  return {
    count: n, first, last, max: at(hi), min: at(lo), minCount: r.v.filter((v) => v === r.v[lo]).length, mean: sum / n,
    change: last.v - first.v, changePct: pct(first.v, last.v),
    sameHour: base && { base, change: last.v - base.v, changePct: pct(base.v, last.v) },
  };
}

/** Lectura más cercana a `t`, si está a `tolerance` segundos o menos. */
export function nearest(r: Readings, t: number, tolerance: number): Point | null {
  if (!r.t.length) return null;
  let lo = 0, hi = r.t.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r.t[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  const i = lo > 0 && Math.abs(r.t[lo - 1] - t) <= Math.abs(r.t[lo] - t) ? lo - 1 : lo;
  return Math.abs(r.t[i] - t) <= tolerance ? { t: r.t[i], v: r.v[i] } : null;
}

export function bucketize(ds: Dataset, r: Readings, interval: Interval): Bucket[] {
  const out: Bucket[] = [];
  for (let i = 0; i < r.t.length; ) {
    const t = Math.floor(r.t[i] / interval) * interval;
    let n = 0, sum = 0, min = Infinity, max = -Infinity, typicalSum = 0, typicalN = 0, observedSum = 0;
    for (; i < r.t.length && r.t[i] < t + interval; i++) {
      const v = r.v[i];
      n++; sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
      const base = ds.typical.get(slotKey(r.t[i]));
      if (base !== undefined) { typicalSum += base; observedSum += v; typicalN++; }
    }
    const mean = sum / n;
    const prev = out.at(-1);
    // Solo se compara con el intervalo inmediatamente anterior: a través de un hueco no hay variación.
    const comparable = prev && prev.t === t - interval;
    const delta = comparable ? mean - prev.mean : null;
    const deltaPct = comparable ? pct(prev.mean, mean) : null;
    const typical = typicalN ? typicalSum / typicalN : null;
    out.push({
      t, mean, min, max, n, delta, deltaPct,
      state: delta === null ? "sin previo"
        : deltaPct !== null && Math.abs(deltaPct) < STABLE_PCT || delta === 0 ? "estable"
        : delta > 0 ? "sube" : "baja",
      typical, deviation: typical && typical >= MIN_TYPICAL ? (observedSum / typicalN / typical - 1) * 100 : null,
    });
  }
  return out;
}

/** Mayores cambios entre intervalos consecutivos. */
export function largestChanges(buckets: Bucket[], direction: "baja" | "sube", n = 3) {
  return buckets.filter((b) => b.delta !== null && (direction === "baja" ? b.delta < 0 : b.delta > 0))
    .sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!)).slice(0, n);
}

export type Bin = { from: number; to: number; count: number; share: number };
export function histogram(r: Readings, bins = 20): Bin[] {
  if (!r.v.length) return [];
  let max = 0;
  for (const v of r.v) if (v > max) max = v;
  const raw = (max || 1) / bins, mag = 10 ** Math.floor(Math.log10(raw));
  const width = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * mag).find((w) => w >= raw)!);
  const counts = new Array(Math.floor(max / width) + 1).fill(0);
  for (const v of r.v) counts[Math.floor(v / width)]++;
  return counts.map((count, i) => ({ from: i * width, to: (i + 1) * width, count, share: (count / r.v.length) * 100 }));
}

export type Cell = { day: number; hour: number; mean: number; deviation: number | null };
export const hourlyMatrix = (ds: Dataset, r: Readings): Cell[] =>
  bucketize(ds, r, 3600).map((b) => ({ day: dayStart(b.t), hour: hourOf(b.t), mean: b.mean, deviation: b.deviation }));

/** Promedios diarios usando solo los tramos de 5 min que existen en TODOS los días comparados. */
export function comparableDailyMeans(r: Readings) {
  const slots = slotMeans(r);
  const days = [...new Set([...slots.keys()].map(dayStart))];
  if (!days.length) return { days: [], coveredHours: 0 };
  const common = [...slots.keys()].filter((t) => dayStart(t) === days[0]).map(secondOfDay)
    .filter((s) => days.every((d) => slots.has(d + s)));
  return {
    days: common.length ? days.map((day) => ({ day, mean: average(common.map((s) => slots.get(day + s)!)) })) : [],
    coveredHours: (common.length * SLOT) / 3600,
  };
}

/** Compara dos selecciones sobre las mismas horas del día. */
export function compareSelections(a: Readings, b: Readings) {
  const profile = (r: Readings) => {
    const by = new Map<number, number[]>();
    for (const [t, v] of slotMeans(r)) by.set(secondOfDay(t), [...(by.get(secondOfDay(t)) ?? []), v]);
    return new Map([...by].map(([s, vs]) => [s, average(vs)]));
  };
  const pa = profile(a), pb = profile(b);
  const common = [...pa.keys()].filter((s) => pb.has(s));
  if (!common.length) return null;
  const meanA = average(common.map((s) => pa.get(s)!)), meanB = average(common.map((s) => pb.get(s)!));
  return { meanA, meanB, change: meanB - meanA, changePct: pct(meanA, meanB), coveredHours: (common.length * SLOT) / 3600 };
}

export function linearTrend(ys: number[]) {
  const n = ys.length, mx = (n - 1) / 2, my = average(ys);
  let sxy = 0, sxx = 0, syy = 0;
  ys.forEach((y, x) => { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; });
  return { slope: sxy / sxx, r2: syy ? sxy ** 2 / (sxx * syy) : 0 };
}

/** Reduce puntos para dibujar conservando el mínimo y el máximo de cada grupo. */
export function decimate<T extends { mean: number }>(points: T[], limit = 1400): T[] {
  if (points.length <= limit) return points;
  const size = Math.ceil(points.length / (limit / 2)), out: T[] = [];
  for (let i = 0; i < points.length; i += size) {
    const end = Math.min(i + size, points.length);
    let lo = i, hi = i;
    for (let j = i; j < end; j++) {
      if (points[j].mean < points[lo].mean) lo = j;
      if (points[j].mean > points[hi].mean) hi = j;
    }
    for (const j of new Set([Math.min(lo, hi), Math.max(lo, hi)])) out.push(points[j]);
  }
  return out;
}
