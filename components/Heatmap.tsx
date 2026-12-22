"use client";
import { useState } from "react";
import type { Cell } from "@/lib/analytics";
import { fmtInt, fmtPct } from "@/lib/format";
import { fmtWeekday } from "@/lib/time";
import { Section, Segmented } from "./Section";

const mix = (a: number[], b: number[], k: number) => `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k)).join(",")})`;
const WHITE = [255, 240, 236], BRAND = [196, 42, 11], NEUTRAL = [238, 239, 243], UP = [37, 99, 168], DOWN = [194, 37, 92];

export function Heatmap({ cells, onPickDay }: { cells: Cell[]; onPickDay: (day: number) => void }) {
  const [mode, setMode] = useState<"valor" | "desvio">("valor");
  const [hover, setHover] = useState<Cell | null>(null);
  const days = [...new Set(cells.map((c) => c.day))], hours = [...new Set(cells.map((c) => c.hour))].sort((a, b) => a - b);
  const max = Math.max(...cells.map((c) => c.mean), 1);
  const byKey = new Map(cells.map((c) => [`${c.day}:${c.hour}`, c]));
  const fill = (c: Cell) => {
    if (mode === "valor") return mix(WHITE, BRAND, c.mean / max);
    if (c.deviation === null) return "transparent";
    return mix(NEUTRAL, c.deviation < 0 ? DOWN : UP, Math.min(1, Math.abs(c.deviation) / 50));
  };
  const text = (c: Cell) => mode === "valor"
    ? `${fmtInt(c.mean)} tiendas visibles en promedio`
    : c.deviation === null ? "nivel demasiado bajo para comparar" : `${fmtPct(c.deviation)} frente a lo típico`;

  return (
    <Section title="Comparación por día y hora" note="Promedio de cada hora. Elige un día para filtrar todo el dashboard."
      aside={<Segmented label="Qué muestra el mapa" value={mode} onChange={setMode} options={[{ value: "valor", label: "Nivel" }, { value: "desvio", label: "Frente a lo típico" }]} />}>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[430px] table-fixed border-separate border-spacing-[2px] text-xs">
          <thead>
            <tr><th className="w-[66px]"><span className="sr-only">Día</span></th>{hours.map((h) => <th key={h} scope="col" className="pb-1 font-normal text-muted">{h}</th>)}</tr>
          </thead>
          <tbody onMouseLeave={() => setHover(null)}>
            {days.map((d) => (
              <tr key={d}>
                <th scope="row" className="p-0 text-left font-normal">
                  <button onClick={() => onPickDay(d)} className="h-6 whitespace-nowrap text-muted underline-offset-2 hover:text-brand-deep hover:underline">{fmtWeekday(d)}</button>
                </th>
                {hours.map((h) => {
                  const c = byKey.get(`${d}:${h}`);
                  return (
                    <td key={h} className={`h-6 rounded-[3px] p-0 ${!c || (mode === "desvio" && c.deviation === null) ? "border border-line" : "hover:ring-2 hover:ring-ink"}`}
                      style={c ? { background: fill(c) } : undefined} onMouseEnter={() => setHover(c ?? null)} onClick={() => setHover(c ?? null)}>
                      <span className="sr-only">{c ? text(c) : "sin datos"}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex min-h-10 flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm text-muted">
        <span>{hover ? <><strong className="font-semibold text-ink">{fmtWeekday(hover.day)}, {hover.hour}:00</strong> {text(hover)}</> : "Pasa el cursor o toca una celda para ver el valor."}</span>
        <span className="flex items-center gap-2">
          {mode === "valor"
            ? <>0<i className="h-2.5 w-24 rounded-sm" style={{ background: `linear-gradient(90deg,${mix(WHITE, BRAND, 0)},${mix(WHITE, BRAND, 1)})` }} />{fmtInt(max)}</>
            : <>−50 %<i className="h-2.5 w-24 rounded-sm" style={{ background: `linear-gradient(90deg,rgb(${DOWN}),rgb(${NEUTRAL}),rgb(${UP}))` }} />+50 %</>}
        </span>
      </div>
    </Section>
  );
}
