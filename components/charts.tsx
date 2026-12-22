"use client";
import { useMemo } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { decimate, intervalLabel, type Bin } from "@/lib/analytics";
import { fmtCompact, fmtInt, fmtPct, fmtSigned } from "@/lib/format";
import { DAY, dayStart, fmtDateTime, fmtTime, fmtWeekday } from "@/lib/time";
import type { Bucket, Episode, Interval } from "@/lib/types";

const COLOR = { brand: "#ff441f", typical: "#8d93a3", up: "#2563a8", down: "#c2255c", grid: "#e9ebf0", tick: "#5b6070" };
const tick = { fontSize: 12, fill: COLOR.tick };
const axisNumber = (v: number) => (v === 0 ? "0" : fmtCompact(v).replace(",00", "").replace(/(,\d)0 /, "$1 "));
const yAxis = { tick, tickLine: false, axisLine: false, width: 58, tickFormatter: axisNumber };

/** Marcas de tiempo redondas: días si el rango es largo, horas si es corto. */
function timeTicks(from: number, to: number) {
  const span = to - from;
  const step = [900, 1800, 3600, 7200, 10800, 21600, DAY].find((s) => span / s <= 11) ?? DAY;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
  return { ticks: out, format: (t: number) => (step === DAY ? fmtWeekday(t) : dayStart(from) === dayStart(to - 1) ? fmtTime(t) : t === dayStart(t) ? fmtWeekday(t) : fmtTime(t)) };
}

function Tip({ title, rows }: { title: string; rows: { color?: string; value: string; label: string }[] }) {
  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-sm shadow-[0_6px_20px_rgba(32,34,43,.14)]">
      <p className="mb-1 text-muted">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center gap-2">
          <span className="h-0.5 w-3 shrink-0" style={{ background: r.color ?? "transparent" }} />
          <strong className="font-semibold tabular-nums">{r.value}</strong><span className="text-muted">{r.label}</span>
        </p>
      ))}
    </div>
  );
}

type Row = { t: number; mean: number | null; typical: number | null; b?: Bucket };

export function EvolutionChart({ buckets, episodes, interval }: { buckets: Bucket[]; episodes: Episode[]; interval: Interval }) {
  const { rows, drawn } = useMemo(() => {
    const kept = decimate(buckets), rows: Row[] = [];
    const size = kept.length < buckets.length ? Math.ceil(buckets.length / 700) * interval : interval;
    for (const b of kept) {
      const prev = rows.at(-1);
      // Un hueco en los datos se dibuja como corte, no como una línea recta.
      if (prev && b.t - prev.t > Math.max(interval, size) * 2 + (interval === 10 ? 40 : 0)) rows.push({ t: prev.t + interval, mean: null, typical: null });
      rows.push({ t: b.t, mean: b.mean, typical: b.typical, b });
    }
    return { rows, drawn: kept.length };
  }, [buckets, interval]);
  const from = buckets[0].t, to = buckets.at(-1)!.t + interval;
  const { ticks, format } = timeTicks(from, to);
  const visible = episodes.filter((e) => e.direction === "debajo" && e.end > from && e.start < to);

  return (
    <figure>
      <div className="h-[340px]">
        <ResponsiveContainer>
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke={COLOR.grid} />
            {visible.map((e) => (
              <ReferenceArea key={e.start} x1={Math.max(e.start, from)} x2={Math.min(e.end, to)} fill={COLOR.down} fillOpacity={0.1} ifOverflow="hidden" />
            ))}
            <XAxis dataKey="t" type="number" domain={[from, to]} ticks={ticks} tickFormatter={format} tick={tick} tickLine={false} axisLine={{ stroke: "#c2c6d0" }} minTickGap={16} />
            <YAxis {...yAxis} domain={[0, "auto"]} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "#8d93a3" }} content={({ active, payload }) => {
              const b = active ? (payload?.[0]?.payload as Row | undefined)?.b : undefined;
              if (!b) return null;
              return <Tip title={fmtDateTime(b.t, interval === 10)} rows={[
                { color: COLOR.brand, value: fmtInt(b.mean), label: "tiendas visibles" },
                ...(b.typical !== null ? [{ color: COLOR.typical, value: fmtInt(b.typical), label: "típico a esa hora" }] : []),
                ...(b.deviation !== null ? [{ value: fmtPct(b.deviation), label: "frente a lo típico" }] : []),
              ]} />;
            }} />
            <Line dataKey="typical" stroke={COLOR.typical} strokeWidth={1.5} dot={false} isAnimationActive={false} connectNulls={false} />
            <Line dataKey="mean" stroke={COLOR.brand} strokeWidth={2} dot={rows.length < 3} isAnimationActive={false} connectNulls={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 bg-brand" />Tiendas visibles, promedio cada {intervalLabel(interval)}</span>
        <span className="flex items-center gap-2"><i className="h-0.5 w-4 bg-[#8d93a3]" />Típico a esa hora (mediana de los otros días)</span>
        <span className="flex items-center gap-2"><i className="h-3 w-4 bg-down/15" />20 % o más por debajo de lo típico</span>
        {drawn < buckets.length && <span>Se dibujan {fmtInt(drawn)} de {fmtInt(buckets.length)} puntos, conservando máximos y mínimos.</span>}
      </figcaption>
    </figure>
  );
}

export function ChangeChart({ buckets, interval }: { buckets: Bucket[]; interval: Interval }) {
  const from = buckets[0].t, to = buckets.at(-1)!.t + interval;
  const { ticks, format } = timeTicks(from, to);
  const data = buckets.filter((b) => b.delta !== null);
  if (!data.length) return <p className="rounded-md bg-wash px-4 py-10 text-center text-sm text-muted">Hacen falta al menos dos intervalos seguidos para calcular la variación.</p>;
  return (
    <figure>
      <div className="h-[240px]">
        <ResponsiveContainer>
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke={COLOR.grid} />
            <XAxis dataKey="t" type="number" domain={[from, to]} ticks={ticks} tickFormatter={format} tick={tick} tickLine={false} axisLine={false} minTickGap={16} />
            <YAxis {...yAxis} />
            <ReferenceLine y={0} stroke="#8d93a3" />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "#c2c6d0" }} content={({ active, payload }) => {
              const b = active ? (payload?.[0]?.payload as Bucket | undefined) : undefined;
              return b ? <Tip title={fmtDateTime(b.t, interval === 10)} rows={[
                { color: b.delta! < 0 ? COLOR.down : COLOR.up, value: fmtSigned(b.delta!), label: "frente al intervalo anterior" },
                { value: fmtPct(b.deltaPct), label: "de variación" },
              ]} /> : null;
            }} />
            <Bar dataKey="delta" isAnimationActive={false} barSize={Math.max(1.5, Math.min(14, 420 / data.length))}>
              {data.map((b) => <Cell key={b.t} fill={b.delta! < 0 ? COLOR.down : COLOR.up} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2"><i className="size-2.5 bg-up" />Sube</span>
        <span className="flex items-center gap-2"><i className="size-2.5 bg-down" />Baja</span>
      </figcaption>
    </figure>
  );
}

export function DistributionChart({ bins }: { bins: Bin[] }) {
  return (
    <div className="h-[240px]">
      <ResponsiveContainer>
        <BarChart data={bins} barCategoryGap={2} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} stroke={COLOR.grid} />
          <XAxis dataKey="from" tickFormatter={axisNumber} tick={tick} tickLine={false} axisLine={{ stroke: "#c2c6d0" }} minTickGap={24} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={42} tickFormatter={(v: number) => `${v} %`} />
          <Tooltip isAnimationActive={false} cursor={{ fill: "#f4f5f8" }} content={({ active, payload }) => {
            const b = active ? (payload?.[0]?.payload as Bin | undefined) : undefined;
            return b ? <Tip title={`De ${fmtInt(b.from)} a ${fmtInt(b.to)}`} rows={[
              { color: COLOR.brand, value: fmtPct(b.share, false), label: "de las lecturas" }, { value: fmtInt(b.count), label: "lecturas" },
            ]} /> : null;
          }} />
          <Bar dataKey="share" fill={COLOR.brand} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
