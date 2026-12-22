"use client";
import { INTERVALS, fullRange } from "@/lib/analytics";
import { DAY, dayStart, isoDate, parseLocal } from "@/lib/time";
import type { Dataset, Filters } from "@/lib/types";
import { Segmented } from "./Section";

const HOURS = Array.from({ length: 25 }, (_, h) => h);
const label = "text-sm text-muted";

export function FilterBar({ ds, filters, onChange, onReset, dirty }: {
  ds: Dataset; filters: Filters; onChange: (f: Partial<Filters>) => void; onReset: () => void; dirty: boolean;
}) {
  const full = fullRange(ds), lastDay = dayStart(full.to);
  const min = isoDate(full.from), max = isoDate(full.to);
  const presets = [
    { value: "all", label: "Todo", from: full.from },
    { value: "3d", label: "Últimos 3 días", from: lastDay - 2 * DAY },
    { value: "1d", label: "Último día", from: lastDay },
  ];
  const active = filters.to === full.to ? presets.find((p) => p.from === filters.from)?.value ?? "" : "";

  const setDate = (key: "from" | "to", text: string) => {
    const t = parseLocal(text);
    if (t === null || t < full.from || t > full.to) return;
    // Si las fechas se cruzan, el otro extremo se ajusta al mismo día.
    if (key === "from") onChange({ from: t, to: Math.max(filters.to, t + DAY - 1) });
    else onChange({ to: t + DAY - 1, from: Math.min(filters.from, t) });
  };

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3" role="search" aria-label="Filtros del dashboard">
      <Segmented label="Periodo" value={active} options={presets} onChange={(v) => onChange({ from: presets.find((p) => p.value === v)!.from, to: full.to })} />
      <div className="flex items-center gap-2">
        <label className={label} htmlFor="from">Del</label>
        <input id="from" type="date" className="control" min={min} max={max} value={isoDate(filters.from)} onChange={(e) => setDate("from", e.target.value)} />
        <label className={label} htmlFor="to">al</label>
        <input id="to" type="date" className="control" min={min} max={max} value={isoDate(filters.to)} onChange={(e) => setDate("to", e.target.value)} />
      </div>
      <div className="flex items-center gap-2">
        <label className={label} htmlFor="hf">Horas</label>
        <select id="hf" className="control" value={filters.hourFrom} onChange={(e) => onChange({ hourFrom: +e.target.value })}>
          {HOURS.slice(0, 24).map((h) => <option key={h} value={h} disabled={h >= filters.hourTo}>{h}:00</option>)}
        </select>
        <label className={label} htmlFor="ht">a</label>
        <select id="ht" className="control" value={filters.hourTo} onChange={(e) => onChange({ hourTo: +e.target.value })}>
          {HOURS.slice(1).map((h) => <option key={h} value={h} disabled={h <= filters.hourFrom}>{h}:00</option>)}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <span className={label}>Intervalo</span>
        <Segmented label="Intervalo temporal" value={filters.interval} options={INTERVALS} onChange={(interval) => onChange({ interval })} />
      </div>
      <button type="button" onClick={onReset} disabled={!dirty}
        className="h-9 text-sm font-medium text-brand-deep underline-offset-4 hover:underline disabled:text-muted disabled:opacity-60 disabled:no-underline">
        Restablecer filtros
      </button>
    </div>
  );
}
