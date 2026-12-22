"use client";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { intervalLabel } from "@/lib/analytics";
import { fmtInt, fmtPct, fmtSigned } from "@/lib/format";
import { fmtDateTime, isoDate, weekday } from "@/lib/time";
import type { Bucket, Interval, State } from "@/lib/types";
import { Section } from "./Section";

type Key = "t" | "mean" | "delta" | "state";
const PAGE = 12;
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const STATE: Record<State, { icon: string; className: string; label: string }> = {
  sube: { icon: "▲", className: "text-up", label: "Sube" },
  baja: { icon: "▼", className: "text-down", label: "Baja" },
  estable: { icon: "■", className: "text-muted", label: "Estable" },
  "sin previo": { icon: "–", className: "text-muted", label: "Sin previo" },
};

export function RecordsTable({ buckets, interval, query, onQuery }: {
  buckets: Bucket[]; interval: Interval; query: string; onQuery: (q: string) => void;
}) {
  const [sort, setSort] = useState<{ key: Key; asc: boolean }>({ key: "t", asc: false });
  const [page, setPage] = useState(0);
  const search = useDeferredValue(query);
  useEffect(() => setPage(0), [buckets, search, sort]);

  const rows = useMemo(() => {
    const words = plain(search).split(/[\s,]+/).filter(Boolean);
    const found = words.length ? buckets.filter((b) => {
      const text = plain(`${fmtDateTime(b.t, true)} ${isoDate(b.t)} ${weekday(b.t)} ${fmtInt(b.mean)} ${b.state}`);
      return words.every((w) => text.includes(w));
    }) : [...buckets];
    const { key, asc } = sort;
    return found.sort((a, b) => {
      const x = a[key], y = b[key];
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // sin valor, siempre al final
      const d = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
      return (asc ? d : -d) || b.t - a.t;
    });
  }, [buckets, search, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE)), current = Math.min(page, pages - 1);
  const head = (key: Key, label: string, right = true) => {
    const arrow = sort.key === key && <span aria-hidden className="mx-1 text-brand-deep">{sort.asc ? "↑" : "↓"}</span>;
    return (
    <th scope="col" aria-sort={sort.key === key ? (sort.asc ? "ascending" : "descending") : "none"} className={`py-2 font-medium ${right ? "text-right" : "text-left"}`}>
      <button className="hover:text-brand-deep" onClick={() => setSort({ key, asc: sort.key === key ? !sort.asc : false })}>
        {right && arrow}{label}{!right && arrow}
      </button>
    </th>
    );
  };

  return (
    <Section title="Registros" note={interval === 10 ? "Cada fila es una lectura original." : `Cada fila es el promedio de ${intervalLabel(interval)}. Elige 10 s para ver las lecturas originales.`}
      aside={<input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Busca «10 feb», «lunes», «15:30», «baja»" aria-label="Buscar en los registros" className="control w-full sm:w-80" />}>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead className="border-b border-ink"><tr>
            {head("t", "Fecha y hora", false)}{head("mean", "Tiendas visibles")}{head("delta", "Variación")}{head("state", "Estado")}
          </tr></thead>
          <tbody className="tabular-nums">
            {rows.slice(current * PAGE, (current + 1) * PAGE).map((b) => (
              <tr key={b.t} className="border-b border-line hover:bg-wash">
                <td className="py-2">{fmtDateTime(b.t, interval === 10)}</td>
                <td className="text-right font-medium">{fmtInt(b.mean)}</td>
                <td className="text-right">{b.delta === null ? "–" : <>{fmtSigned(b.delta)} <span className="inline-block min-w-[5.5rem] text-muted">{b.deltaPct === null ? "–" : fmtPct(b.deltaPct)}</span></>}</td>
                <td className="text-right"><span className={STATE[b.state].className}><span aria-hidden className="mr-1.5 text-[0.65rem]">{STATE[b.state].icon}</span>{STATE[b.state].label}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="py-10 text-center text-sm text-muted">Ningún registro coincide con «{query}». Prueba con una fecha, un día o un estado.</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>{fmtInt(rows.length)} registros. «Estable» es una variación menor al 1 %; «Sin previo», el primer dato o el que sigue a un hueco.</span>
        <span className="flex items-center gap-2">
          <button className="control disabled:opacity-40" disabled={current === 0} onClick={() => setPage(current - 1)}>Anterior</button>
          <span className="tabular-nums">Página {fmtInt(current + 1)} de {fmtInt(pages)}</span>
          <button className="control disabled:opacity-40" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Siguiente</button>
        </span>
      </div>
    </Section>
  );
}
