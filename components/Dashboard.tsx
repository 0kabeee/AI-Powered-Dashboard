"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { INTERVALS, bucketize, episodesIn, fullRange, histogram, hourlyMatrix, intervalLabel, loadDataset, selectReadings, summarize } from "@/lib/analytics";
import { fmtInt } from "@/lib/format";
import { DAY, fmtDateTime } from "@/lib/time";
import { describeScope } from "@/lib/tools";
import type { Dataset, DatasetFile, Filters } from "@/lib/types";
import { ChatPanel, type AiStatus } from "./ChatPanel";
import { ChangeChart, DistributionChart, EvolutionChart } from "./charts";
import { Episodes } from "./Episodes";
import { FilterBar } from "./FilterBar";
import { Heatmap } from "./Heatmap";
import { Kpis } from "./Kpis";
import { RecordsTable } from "./RecordsTable";
import { Empty, Section } from "./Section";

const MAX_BARS = 240;

export default function Dashboard() {
  const [ds, setDs] = useState<Dataset | null>(null);
  const [failed, setFailed] = useState(false);
  const [ai, setAi] = useState<AiStatus>(null);
  const [filters, setFilters] = useState<Filters | null>(null);
  const [query, setQuery] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [pending, setPending] = useState<{ text: string; id: number } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch("/data/availability.json");
      if (!res.ok) throw new Error(String(res.status));
      const data = loadDataset((await res.json()) as DatasetFile);
      setDs(data);
      setFilters(fullRange(data));
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    fetch("/api/chat").then((r) => (r.ok ? r.json() : Promise.reject())).then(setAi).catch(() => setAi("error"));
  }, [load]);
  useEffect(() => {
    if (!chatOpen) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setChatOpen(false);
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [chatOpen]);

  // Una sola selección alimenta indicadores, gráficos y tabla.
  const { from, to, hourFrom, hourTo, interval } = filters ?? { from: 0, to: 0, hourFrom: 0, hourTo: 24, interval: 900 as const };
  const selection = useMemo(() => {
    if (!ds) return null;
    const scope = { from, to, hourFrom, hourTo }, readings = selectReadings(ds, scope);
    return { readings, summary: summarize(readings), bins: histogram(readings), cells: hourlyMatrix(ds, readings), episodes: episodesIn(ds, scope) };
  }, [ds, from, to, hourFrom, hourTo]);
  const buckets = useMemo(() => (ds && selection ? bucketize(ds, selection.readings, interval) : []), [ds, selection, interval]);
  // Con demasiadas barras el gráfico no se lee: usa el siguiente intervalo que quepa y lo dice.
  const change = useMemo(() => {
    if (!ds || !selection) return { interval, buckets };
    for (const { value } of INTERVALS.filter((i) => i.value >= interval)) {
      const b = value === interval ? buckets : bucketize(ds, selection.readings, value);
      if (b.length <= MAX_BARS || value === 3600) return { interval: value, buckets: b };
    }
    return { interval, buckets };
  }, [ds, selection, buckets, interval]);

  const reset = () => { if (ds) setFilters(fullRange(ds)); setQuery(""); };
  const update = (f: Partial<Filters>) => setFilters((old) => old && { ...old, ...f });
  const pickDay = (day: number) => { update({ from: day, to: day + DAY - 1, interval: interval > 300 ? 300 : interval }); scrollTo({ top: 0 }); };
  const ask = (text: string) => { setChatOpen(true); setPending({ text, id: Date.now() }); };
  const dirty = Boolean(ds && filters && (query || JSON.stringify(filters) !== JSON.stringify(fullRange(ds))));

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0">
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b-[3px] border-brand px-5 pb-4 pt-5 md:px-8">
          <div>
            <h1 className="text-[1.375rem] font-bold tracking-tight md:text-2xl">Store Availability Intelligence</h1>
            <p className="text-sm text-muted">Monitor de disponibilidad y rendimiento operativo</p>
          </div>
          <div className="text-sm md:text-right" role="status">
            <p className="flex items-center gap-2 font-medium md:justify-end">
              <span className={`size-2 rounded-full ${failed ? "bg-down" : ds ? "bg-ok" : "bg-[#c9cdd7]"}`} />
              {failed ? "Datos no disponibles" : ds ? "Sistema en línea" : "Cargando datos"}
            </p>
            <p className="text-muted">{ds ? `Última lectura: ${fmtDateTime(ds.meta.lastReading)} de 2026` : "\u00a0"}</p>
          </div>
        </header>

        {failed ? (
          <div className="px-5 py-20 text-center md:px-8" role="alert">
            <p className="font-medium">No se pudieron cargar los datos</p>
            <p className="mt-1 text-sm text-muted">Revisa tu conexión y vuelve a intentarlo.</p>
            <button onClick={load} className="control mt-4 font-medium">Volver a intentar</button>
          </div>
        ) : !ds || !filters || !selection ? <Loading /> : (
          <>
            <div className="z-20 border-b border-line bg-white px-5 py-3 md:px-8 lg:sticky lg:top-0">
              <FilterBar ds={ds} filters={filters} onChange={update} onReset={reset} dirty={dirty} />
            </div>
            <main className="space-y-10 px-5 pb-24 pt-6 md:px-8 xl:pb-12">
              {!selection.summary ? <Empty onReset={reset} /> : (
                <>
                  <Kpis s={selection.summary} />
                  <Section title="Evolución de tiendas visibles" note={`Datos ${describeScope(filters)}. Los cortes son tramos sin lecturas.`}>
                    <EvolutionChart buckets={buckets} episodes={selection.episodes} interval={interval} />
                  </Section>
                  <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
                    <Episodes episodes={selection.episodes} onZoom={pickDay} onAsk={ask} />
                    <Heatmap cells={selection.cells} onPickDay={pickDay} />
                    <Section title="Variación entre intervalos" note={`Cambio frente al intervalo anterior, cada ${intervalLabel(change.interval)}${change.interval !== interval ? " para que las barras se puedan leer" : ""}.`}>
                      <ChangeChart buckets={change.buckets} interval={change.interval} />
                    </Section>
                    <Section title="Distribución de valores" note="Qué parte de las lecturas cae en cada nivel de tiendas visibles.">
                      <DistributionChart bins={selection.bins} />
                    </Section>
                  </div>
                  <RecordsTable buckets={buckets} interval={interval} query={query} onQuery={setQuery} />
                </>
              )}
              <DataNote ds={ds} />
            </main>
          </>
        )}
      </div>

      {ds && filters && (
        <>
          <aside aria-label="Asistente" className={`${chatOpen ? "fixed inset-0 z-40" : "hidden"} xl:sticky xl:top-0 xl:z-10 xl:block xl:h-dvh xl:border-l xl:border-line`}>
            <ChatPanel filters={filters} scope={describeScope(filters)} status={ai} pending={pending} onClose={() => setChatOpen(false)} />
          </aside>
          {!chatOpen && (
            <button onClick={() => setChatOpen(true)} className="fixed bottom-5 right-5 z-30 h-12 rounded-full bg-brand-deep px-5 font-semibold text-white shadow-[0_6px_20px_rgba(196,42,11,.35)] xl:hidden">
              Preguntar a los datos
            </button>
          )}
        </>
      )}
    </div>
  );
}

function DataNote({ ds }: { ds: Dataset }) {
  const m = ds.meta;
  return (
    <section className="border-t border-line pt-6 text-sm text-muted">
      <h2 className="text-base font-semibold text-ink">Qué son estos datos y qué no</h2>
      <div className="mt-2 grid gap-x-10 gap-y-3 md:grid-cols-2">
        <p>
          Es una sola métrica agregada, <code className="break-all text-ink">{m.metric}</code> (serie <code className="text-ink">{m.series}</code>). No incluye tiendas individuales, ciudades, países ni causas.
          Los archivos no definen la unidad, así que los valores muestran el nivel de la métrica y no deben leerse como un censo de tiendas.
        </p>
        <p>
          Se consolidaron {m.files} archivos con {fmtInt(m.rawReadings)} lecturas. Se quitaron {fmtInt(m.duplicateReadings)} repetidas y quedaron {fmtInt(m.readings)}, una cada {m.stepSeconds} segundos en hora de Colombia.
          Hay {ds.gaps.length} huecos: todas las madrugadas, aproximadamente de 00:06 a 06:11, y varios cortos.
        </p>
      </div>
    </section>
  );
}

function Loading() {
  return (
    <div className="animate-pulse space-y-8 px-5 py-6 md:px-8" aria-label="Cargando datos">
      <div className="h-9 max-w-3xl rounded-md bg-wash" />
      <div className="grid grid-cols-2 gap-6 md:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 rounded-md bg-wash" />)}</div>
      <div className="h-80 rounded-md bg-wash" />
    </div>
  );
}
