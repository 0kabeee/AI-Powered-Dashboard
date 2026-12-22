import { fmtInt, fmtPct, fmtSigned } from "@/lib/format";
import { fmtDateTime } from "@/lib/time";
import type { Summary } from "@/lib/types";

export function Kpis({ s }: { s: Summary }) {
  const items = [
    { label: "Último valor", value: fmtInt(s.last.v), note: fmtDateTime(s.last.t) },
    { label: "Promedio", value: fmtInt(s.mean), note: `${fmtInt(s.count)} lecturas` },
    { label: "Máximo", value: fmtInt(s.max.v), note: fmtDateTime(s.max.t) },
    { label: "Mínimo", value: fmtInt(s.min.v), note: s.minCount > 1 ? `${s.minCount} lecturas, desde el ${fmtDateTime(s.min.t)}` : fmtDateTime(s.min.t) },
    { label: "Variación total", value: fmtSigned(s.change), note: `Desde ${fmtInt(s.first.v)}, ${fmtDateTime(s.first.t)}` },
    { label: "Variación porcentual", value: fmtPct(s.changePct), note: s.changePct === null ? "El primer valor es 0" : "Primer registro al último" },
  ];
  return (
    <div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-5 md:grid-cols-3 2xl:grid-cols-6">
        {items.map((k) => (
          <div key={k.label} className="min-w-0 border-l-2 border-line pl-3">
            <dt className="text-sm text-muted">{k.label}</dt>
            <dd className="mt-0.5 text-[1.375rem] font-semibold leading-tight tracking-tight sm:text-2xl">{k.value}</dd>
            <dd className="mt-1 text-[0.8125rem] text-muted">{k.note}</dd>
          </div>
        ))}
      </dl>
      {s.sameHour && (
        <p className="mt-5 max-w-[95ch] rounded-md bg-brand-soft px-4 py-3 text-sm">
          <strong className="font-semibold">A la misma hora, el cambio es de {fmtPct(s.sameHour.changePct)}</strong>: de {fmtInt(s.sameHour.base.v)} ({fmtDateTime(s.sameHour.base.t)}) a {fmtInt(s.last.v)} ({fmtDateTime(s.last.t)}).
          {" "}El primer y el último registro son de horas distintas, y el nivel sube y baja cada día, así que esta es la comparación justa.
        </p>
      )}
    </div>
  );
}
