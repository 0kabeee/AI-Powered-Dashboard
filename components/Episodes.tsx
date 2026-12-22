"use client";
import { useState } from "react";
import { fmtInt, fmtPct } from "@/lib/format";
import { DAY, dayStart, fmtTime, fmtWeekday } from "@/lib/time";
import type { Episode } from "@/lib/types";
import { Section } from "./Section";

const endTime = (e: Episode) => (e.end === dayStart(e.end) ? "24:00" : fmtTime(e.end));

export function Episodes({ episodes, onZoom, onAsk }: {
  episodes: Episode[]; onZoom: (day: number) => void; onAsk: (question: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? episodes : episodes.slice(0, 4);
  return (
    <Section title="Periodos que conviene revisar" note="Se alejan 20 % o más de lo típico para esa hora, por 10 minutos o más. Primero los de mayor impacto.">
      {!episodes.length && <p className="rounded-md bg-wash px-4 py-8 text-center text-sm text-muted">Ningún periodo de este filtro se aleja de lo típico.</p>}
      <ol className="divide-y divide-line">
        {shown.map((e) => (
          <li key={e.start} className="grid grid-cols-[4.75rem_1fr] gap-x-4 py-3 first:pt-0">
            <p className={`text-lg font-semibold leading-tight tabular-nums ${e.direction === "debajo" ? "text-down" : "text-up"}`}>{fmtPct(Math.round(e.worstDeviation)).replace(",0", "")}</p>
            <div className="min-w-0">
              <p className="font-medium">{fmtWeekday(e.start)}, {fmtTime(e.start)} a {endTime(e)}</p>
              <p className="text-sm text-muted">
                {e.direction === "debajo" ? "Punto más bajo" : "Punto más alto"} a las {fmtTime(e.worstAt)}: {fmtInt(e.observedAtWorst)}, lo típico es {fmtInt(e.typicalAtWorst)}.
              </p>
              <p className="mt-1 flex gap-4 text-sm font-medium text-brand-deep">
                <button className="underline-offset-4 hover:underline" onClick={() => onZoom(dayStart(e.start))}>Ver el día</button>
                <button className="underline-offset-4 hover:underline" onClick={() => onAsk(`¿Qué pasó el ${new Date(dayStart(e.start) * 1000).getUTCDate()} de febrero entre las ${Math.floor((e.start % DAY) / 3600)} y las ${Math.ceil((e.end - dayStart(e.start)) / 3600)}? ¿Es atípico?`)}>Preguntar al asistente</button>
              </p>
            </div>
          </li>
        ))}
      </ol>
      {episodes.length > 4 && (
        <button className="control mt-1 font-medium" onClick={() => setAll(!all)}>{all ? "Ver menos" : `Ver los ${episodes.length}`}</button>
      )}
    </Section>
  );
}
