import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import * as A from "@/lib/analytics";
import { getDataset } from "@/lib/server-data";
import { fmtDateTime, parseLocal } from "@/lib/time";

const ds = getDataset();
const full = A.fullRange(ds);
const all = A.selectReadings(ds, full);
const raw = readdirSync("data/raw").filter((f) => f.endsWith(".csv"));

describe("consolidación", () => {
  test("no hay instantes repetidos y el orden es creciente", () => {
    expect(ds.readings.t.every((t, i, xs) => i === 0 || t > xs[i - 1])).toBe(true);
    expect(ds.readings.t.length).toBe(67_141);
    expect(ds.meta.rawReadings - ds.meta.duplicateReadings).toBe(ds.meta.readings);
  });

  // Vuelve a leer los CSV con un método distinto al del ETL (Date.parse) y compara lectura por lectura.
  test.skipIf(!raw.length)("cada celda de los CSV originales está en el resultado, con el mismo valor", () => {
    const byTime = new Map(ds.readings.t.map((t, i) => [t, ds.readings.v[i]]));
    const seen = new Set<number>();
    let mismatches = 0;
    for (const f of raw) {
      const [h, r] = readFileSync(`data/raw/${f}`, "utf8").trim().split(/\r?\n/).map((l) => l.split(","));
      for (let i = 4; i < h.length; i++) {
        const t = Date.parse(h[i].replace(/ \(.*/, "")) / 1000 - 5 * 3600;
        seen.add(t);
        if (byTime.get(t) !== Number(r[i])) mismatches++;
      }
    }
    expect(raw.length).toBe(201);
    expect(mismatches).toBe(0);
    expect(seen.size).toBe(byTime.size);
  });
});

describe("indicadores", () => {
  // Valores obtenidos aparte, con un script de Python sobre los CSV originales.
  test("periodo completo", () => {
    const s = A.summarize(all)!;
    expect(s.first.v).toBe(37);
    expect(s.last.v).toBe(5_630_566);
    expect(s.max.v).toBe(6_198_472);
    expect(s.min.v).toBe(0);
    expect(s.minCount).toBe(6);
    expect(s.mean).toBeCloseTo(3_208_766.743733, 4);
    expect(s.sameHour!.changePct).toBeCloseTo((5_630_566 / 5_036_598 - 1) * 100, 6);
  });

  test("los filtros de fecha y hora se combinan", () => {
    const day = parseLocal("2026-02-10")!;
    const r = A.selectReadings(ds, { from: day, to: day + 86_399, hourFrom: 15, hourTo: 17 });
    expect(r.t.length).toBe(720);
    expect(Math.min(...r.v)).toBe(1_600_223);
    expect(A.summarize(A.selectReadings(ds, { ...full, from: day + 86_400 * 9, to: day + 86_400 * 10 }))).toBeNull();
  });
});

describe("intervalos", () => {
  test("agrupar no pierde lecturas y la variación no cruza huecos", () => {
    for (const { value } of A.INTERVALS) {
      const b = A.bucketize(ds, all, value);
      expect(b.reduce((n, x) => n + x.n, 0)).toBe(all.t.length);
      b.forEach((x, i) => { if (i && x.t - b[i - 1].t !== value) expect(x.delta).toBeNull(); });
    }
  });
  test("la mayor caída entre lecturas de 10 s", () => {
    const [top] = A.largestChanges(A.bucketize(ds, all, 10), "baja", 1);
    expect(top.delta).toBe(-186_481);
    expect(fmtDateTime(top.t, true)).toBe("9 feb, 20:45:50");
  });
  test("el histograma suma todas las lecturas", () => {
    expect(A.histogram(all).reduce((n, b) => n + b.count, 0)).toBe(all.t.length);
  });
  test("al reducir puntos se conservan los extremos", () => {
    const b = A.bucketize(ds, all, 60), d = A.decimate(b);
    expect(d.length).toBeLessThanOrEqual(1402);
    expect(Math.max(...d.map((x) => x.mean))).toBe(Math.max(...b.map((x) => x.mean)));
    expect(Math.min(...d.map((x) => x.mean))).toBe(Math.min(...b.map((x) => x.mean)));
  });
});

test("detecta la caída del 10 de febrero por la tarde", () => {
  const e = ds.episodes.find((x) => fmtDateTime(x.start) === "10 feb, 15:25")!;
  expect(fmtDateTime(e.end)).toBe("10 feb, 16:40");
  expect(e.worstDeviation).toBeCloseTo(-69.2, 1);
});
