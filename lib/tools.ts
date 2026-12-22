// Funciones determinísticas que puede ejecutar el chatbot.
// Cada una devuelve cifras calculadas y un `texto` ya redactado, que sirve de respuesta en el modo sin IA.
import {
  bucketize, comparableDailyMeans, compareSelections, episodesIn, fullRange, hourlyMatrix, intervalLabel,
  largestChanges, linearTrend, nearest, selectReadings, summarize,
} from "./analytics";
import { fmtInt, fmtPct, fmtSigned } from "./format";
import { DAY, dayStart, fmtDateTime, fmtDay, fmtTime, fmtWeekday, isoDate, parseLocal, weekday } from "./time";
import type { Dataset, Episode, Filters, Interval } from "./types";

export type ToolResult = { texto: string; [key: string]: unknown };
export type Args = Record<string, unknown>;
type Tool = { description: string; parameters: object; run: (ds: Dataset, active: Filters, a: Args) => ToolResult };
type Scope = Omit<Filters, "interval">;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v));

/** Fechas y horas opcionales; lo que no venga se toma de los filtros activos del dashboard. */
function scopeFrom(active: Scope, a: Args, keys = ["desde", "hasta"]): Scope {
  const [from, to] = keys.map((k) => str(a[k]));
  const start = from ? parseLocal(from) : undefined;
  const endText = to ?? from;
  const end = endText ? parseLocal(endText) : undefined;
  if (start === null || end === null) throw new Error("Fecha no válida. Formato esperado: AAAA-MM-DD o AAAA-MM-DDTHH:MM.");
  const dateOnly = endText && endText.length <= 10;
  const hours = num(a.hora_desde) !== undefined || num(a.hora_hasta) !== undefined;
  const scope = {
    from: start ?? active.from,
    to: end === undefined ? active.to : dateOnly ? end + DAY - 1 : end,
    hourFrom: hours ? (num(a.hora_desde) ?? 0) : active.hourFrom,
    hourTo: hours ? (num(a.hora_hasta) ?? 24) : active.hourTo,
  };
  if (scope.from > scope.to) throw new Error("El inicio del periodo es posterior al final.");
  if (scope.hourFrom >= scope.hourTo) throw new Error("La hora inicial debe ser menor que la final.");
  return scope;
}

export function describeScope(s: Scope) {
  const sameDay = dayStart(s.from) === dayStart(s.to);
  const wholeDays = s.from === dayStart(s.from) && s.to === dayStart(s.to) + DAY - 1;
  const base = wholeDays
    ? sameDay ? `el ${fmtWeekday(s.from)}` : `del ${fmtDay(s.from)} al ${fmtDay(s.to)}`
    : sameDay ? `el ${fmtDay(s.from)} de ${fmtTime(s.from)} a ${fmtTime(s.to)}`
    : `del ${fmtDateTime(s.from)} al ${fmtDateTime(s.to)}`;
  const hours = s.hourFrom > 0 || s.hourTo < 24 ? `, entre las ${s.hourFrom}:00 y las ${s.hourTo}:00` : "";
  return base + hours;
}

const noData = (ds: Dataset, s: Scope): ToolResult => ({
  sin_datos: true,
  texto: `No hay lecturas ${describeScope(s)}. Los datos van del ${fmtDateTime(ds.meta.firstReading)} al ${fmtDateTime(ds.meta.lastReading)} de 2026, y falta el tramo de 00:06 a 06:11 de cada madrugada.`,
});

const describeEpisode = (e: Episode) => {
  const end = dayStart(e.start) === dayStart(e.end) ? fmtTime(e.end) : fmtTime(e.end) === "00:00" ? "24:00" : fmtDateTime(e.end);
  return `${fmtWeekday(e.start)}, ${fmtTime(e.start)}–${end}: ${fmtPct(Math.abs(e.meanDeviation), false)} por ${e.direction} de lo típico en promedio; ${e.direction === "debajo" ? "peor punto" : "punto más alto"} a las ${fmtTime(e.worstAt)}, con ${fmtInt(e.observedAtWorst)} frente a ${fmtInt(e.typicalAtWorst)} (${fmtPct(e.worstDeviation)})`;
};
const episodeData = (e: Episode) => ({
  inicio: fmtDateTime(e.start), fin: fmtDateTime(e.end), respecto_a_lo_tipico: e.direction,
  desvio_medio_pct: +e.meanDeviation.toFixed(1), peor_desvio_pct: +e.worstDeviation.toFixed(1),
  peor_momento: fmtDateTime(e.worstAt), valor_observado: Math.round(e.observedAtWorst), valor_tipico: Math.round(e.typicalAtWorst),
});

const DATE = { type: "string", description: "AAAA-MM-DD o AAAA-MM-DDTHH:MM, hora de Colombia" };
const HOUR = { type: "integer", minimum: 0, maximum: 24 };
const period = {
  desde: { ...DATE, description: `Inicio. ${DATE.description}. Omitir para usar el filtro activo` },
  hasta: { ...DATE, description: "Fin, incluido. Omitir para usar el filtro activo, o el mismo día que desde" },
  hora_desde: { ...HOUR, description: "Limita cada día a partir de esta hora" },
  hora_hasta: { ...HOUR, description: "Limita cada día hasta esta hora, no incluida" },
};
const schema = (properties: object, required: string[] = []) => ({ type: "object", properties, required });

export const TOOLS: Record<string, Tool> = {
  resumen_periodo: {
    description: "Indicadores de un periodo: primer y último valor, promedio, máximo, mínimo, variación absoluta y porcentual, y comparación a la misma hora. Son los mismos KPI del dashboard.",
    parameters: schema(period),
    run(ds, active, a) {
      const scope = scopeFrom(active, a);
      const s = summarize(selectReadings(ds, scope));
      if (!s) return noData(ds, scope);
      const same = s.sameHour;
      return {
        periodo: describeScope(scope), lecturas: s.count,
        primer_valor: s.first.v, primer_momento: fmtDateTime(s.first.t, true),
        ultimo_valor: s.last.v, ultimo_momento: fmtDateTime(s.last.t, true),
        promedio: Math.round(s.mean),
        maximo: s.max.v, momento_maximo: fmtDateTime(s.max.t, true),
        minimo: s.min.v, veces_en_el_minimo: s.minCount, momento_minimo: fmtDateTime(s.min.t, true),
        variacion: s.change, variacion_pct: s.changePct === null ? null : +s.changePct.toFixed(1),
        misma_hora: same && {
          base: same.base.v, momento_base: fmtDateTime(same.base.t), variacion: same.change,
          variacion_pct: same.changePct === null ? null : +same.changePct.toFixed(1),
          nota: "Comparación recomendada: evita mezclar la madrugada con la tarde",
        },
        texto: `Periodo: ${describeScope(scope)}.\n- Último valor: ${fmtInt(s.last.v)} (${fmtDateTime(s.last.t)})\n- Promedio: ${fmtInt(s.mean)}\n- Máximo: ${fmtInt(s.max.v)} (${fmtDateTime(s.max.t, true)})\n- Mínimo: ${fmtInt(s.min.v)} (${fmtDateTime(s.min.t, true)}${s.minCount > 1 ? `, la primera de ${s.minCount} lecturas con ese valor` : ""})\n- Del primer registro (${fmtInt(s.first.v)}) al último: ${fmtSigned(s.change)}, ${fmtPct(s.changePct)}`
          + (same ? `\n- A la misma hora del primer día: ${fmtPct(same.changePct)} (de ${fmtInt(same.base.v)} a ${fmtInt(s.last.v)}). Es la comparación más justa, porque el nivel cambia mucho según la hora.` : ""),
      };
    },
  },
  valor_en_momento: {
    description: "Tiendas visibles en un instante. Sin fecha, devuelve el valor a esa hora en cada día del filtro activo.",
    parameters: schema({ fecha: { type: "string", description: "AAAA-MM-DD, opcional" }, hora: { type: "string", description: "HH:MM en 24 h" } }, ["hora"]),
    run(ds, active, a) {
      const m = str(a.hora)?.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?$/);
      if (!m || +m[1] > 23) throw new Error("Hora no válida. Formato esperado: HH:MM.");
      const seconds = +m[1] * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0);
      const date = str(a.fecha), day = date ? parseLocal(date.slice(0, 10)) : undefined;
      if (day === null) throw new Error("Fecha no válida. Formato esperado: AAAA-MM-DD.");
      const days: number[] = [];
      if (day !== undefined) days.push(day);
      else for (let d = dayStart(active.from); d <= active.to; d += DAY) days.push(d);
      const values = days.map((d) => ({ asked: d + seconds, point: nearest(ds.readings, d + seconds, 60) }));
      const found = values.filter((x) => x.point);
      if (!found.length) {
        const gap = ds.gaps.find((g) => values[0].asked > g.from && values[0].asked < g.to);
        return {
          sin_datos: true,
          texto: `No hay lectura para ${day === undefined ? `las ${fmtTime(seconds)} en el periodo` : fmtDateTime(values[0].asked)}.` + (gap
            ? ` Cae en un hueco de los datos, de ${fmtDateTime(gap.from)} a ${fmtDateTime(gap.to)}.`
            : ` Los datos van del ${fmtDateTime(ds.meta.firstReading)} al ${fmtDateTime(ds.meta.lastReading)} de 2026.`),
        };
      }
      return {
        valores: values.map((x) => ({ momento: fmtDateTime(x.asked), dia: weekday(x.asked), tiendas_visibles: x.point?.v ?? null })),
        texto: found.length === 1
          ? `El ${fmtWeekday(found[0].point!.t)} a las ${fmtTime(found[0].point!.t, true)} había ${fmtInt(found[0].point!.v)} tiendas visibles.`
          : `Tiendas visibles a las ${fmtTime(seconds)}:\n${values.map((x) => `- ${fmtWeekday(x.asked)}: ${x.point ? fmtInt(x.point.v) : "sin lectura"}`).join("\n")}`,
      };
    },
  },
  comparar_periodos: {
    description: "Compara el promedio de dos periodos usando solo las horas del día que tienen datos en ambos.",
    parameters: schema({
      a_desde: DATE, a_hasta: DATE, b_desde: DATE, b_hasta: DATE, hora_desde: period.hora_desde, hora_hasta: period.hora_hasta,
    }, ["a_desde", "b_desde"]),
    run(ds, active, a) {
      const sa = scopeFrom(active, a, ["a_desde", "a_hasta"]), sb = scopeFrom(active, a, ["b_desde", "b_hasta"]);
      const ra = selectReadings(ds, sa), rb = selectReadings(ds, sb);
      if (!ra.t.length) return noData(ds, sa);
      if (!rb.t.length) return noData(ds, sb);
      const c = compareSelections(ra, rb);
      if (!c) return { sin_datos: true, texto: "Los dos periodos no comparten horas del día con datos, así que no son comparables." };
      const A = summarize(ra)!, B = summarize(rb)!;
      return {
        periodo_a: describeScope(sa), periodo_b: describeScope(sb), horas_comparables: +c.coveredHours.toFixed(1),
        promedio_a: Math.round(c.meanA), promedio_b: Math.round(c.meanB),
        cambio_de_a_hacia_b: Math.round(c.change), cambio_pct: c.changePct === null ? null : +c.changePct.toFixed(1),
        maximo_a: A.max.v, maximo_b: B.max.v,
        texto: `Comparación sobre las horas con datos en ambos periodos (${c.coveredHours.toFixed(1).replace(".", ",")} h por día):\n- A, ${describeScope(sa)}: promedio ${fmtInt(c.meanA)}, máximo ${fmtInt(A.max.v)}\n- B, ${describeScope(sb)}: promedio ${fmtInt(c.meanB)}, máximo ${fmtInt(B.max.v)}\n- De A a B: ${fmtSigned(c.change)}, ${fmtPct(c.changePct)}`,
      };
    },
  },
  tendencia: {
    description: "Evolución y tendencia entre días, con promedios diarios comparables (mismas horas) y ajuste lineal. En un solo día describe la evolución por hora.",
    parameters: schema(period),
    run(ds, active, a) {
      const scope = scopeFrom(active, a), r = selectReadings(ds, scope);
      if (!r.t.length) return noData(ds, scope);
      const { days, coveredHours } = comparableDailyMeans(r);
      if (days.length < 3) {
        const hours = bucketize(ds, r, 3600);
        const peak = hours.reduce((x, y) => (y.mean > x.mean ? y : x));
        const f = hours[0], l = hours.at(-1)!;
        return {
          periodo: describeScope(scope), promedios_por_hora: hours.map((h) => ({ hora: fmtDateTime(h.t), promedio: Math.round(h.mean) })),
          nota: "Con menos de 3 días no se calcula una tendencia; se describe la evolución por hora",
          texto: `Con menos de 3 días no hay base para una tendencia. Evolución ${describeScope(scope)}, en promedios por hora: empieza en ${fmtInt(f.mean)} (${fmtDateTime(f.t)}), alcanza su punto más alto en ${fmtInt(peak.mean)} (${fmtDateTime(peak.t)}) y termina en ${fmtInt(l.mean)} (${fmtDateTime(l.t)}).`,
        };
      }
      const { slope, r2 } = linearTrend(days.map((d) => d.mean));
      const mean = days.reduce((x, d) => x + d.mean, 0) / days.length;
      const slopePct = (slope / mean) * 100;
      const clear = r2 >= 0.5 && Math.abs(slopePct) >= 1;
      const verdict = clear ? (slope > 0 ? "crecimiento" : "disminución") : "sin tendencia clara";
      const best = days.reduce((x, y) => (y.mean > x.mean ? y : x)), worst = days.reduce((x, y) => (y.mean < x.mean ? y : x));
      return {
        periodo: describeScope(scope), conclusion: verdict, horas_comparables_por_dia: +coveredHours.toFixed(1),
        promedios_diarios: days.map((d) => ({ fecha: isoDate(d.day), dia: weekday(d.day), promedio: Math.round(d.mean) })),
        pendiente_por_dia: Math.round(slope), pendiente_pct_por_dia: +slopePct.toFixed(1), r2: +r2.toFixed(2),
        criterio: "Hay tendencia si R² >= 0,5 y la pendiente es de al menos 1 % diario",
        texto: `${clear ? `Hay una tendencia de ${verdict}` : "No hay una tendencia lineal clara"} ${describeScope(scope)}: la pendiente es de ${fmtPct(slopePct)} diario y la recta explica el ${fmtPct(r2 * 100, false)} de la variación entre días.\n- Día más alto: ${fmtWeekday(best.day)}, promedio ${fmtInt(best.mean)}\n- Día más bajo: ${fmtWeekday(worst.day)}, promedio ${fmtInt(worst.mean)}\nLos promedios usan solo las ${coveredHours.toFixed(1).replace(".", ",")} horas con datos en todos los días. Dentro de cada día el patrón se repite: sube desde las 8:00, llega a su máximo hacia las 15:00–17:00 y baja por la noche.`,
      };
    },
  },
  mayores_cambios: {
    description: "Mayores caídas o subidas entre intervalos consecutivos (sin cruzar huecos de datos).",
    parameters: schema({
      direccion: { type: "string", enum: ["baja", "sube"] },
      intervalo_segundos: { type: "integer", enum: [10, 60, 300, 900, 3600], description: "Omitir para usar el intervalo del dashboard" },
      cantidad: { type: "integer", minimum: 1, maximum: 10 }, ...period,
    }, ["direccion"]),
    run(ds, active, a) {
      const scope = scopeFrom(active, a), r = selectReadings(ds, scope);
      if (!r.t.length) return noData(ds, scope);
      const asked = num(a.intervalo_segundos) ?? active.interval;
      const interval = ([10, 60, 300, 900, 3600].includes(asked) ? asked : active.interval) as Interval;
      const direction = a.direccion === "sube" ? "sube" : "baja";
      const top = largestChanges(bucketize(ds, r, interval), direction, Math.min(10, Math.max(1, num(a.cantidad) ?? 3)));
      const word = direction === "baja" ? "caída" : "subida";
      if (!top.length) return { sin_datos: true, texto: `No hay ninguna ${word} entre intervalos consecutivos de ${intervalLabel(interval)} ${describeScope(scope)}.` };
      const line = (b: (typeof top)[number]) =>
        `${fmtDateTime(b.t, interval === 10)}: ${fmtSigned(b.delta!)} (${fmtPct(b.deltaPct)}), de ${fmtInt(b.mean - b.delta!)} a ${fmtInt(b.mean)}`;
      return {
        periodo: describeScope(scope), intervalo: intervalLabel(interval),
        cambios: top.map((b) => ({
          momento: fmtDateTime(b.t, interval === 10), cambio: Math.round(b.delta!), cambio_pct: b.deltaPct === null ? null : +b.deltaPct.toFixed(1),
          de: Math.round(b.mean - b.delta!), a: Math.round(b.mean),
          desvio_vs_tipico_pct: b.deviation === null ? null : +b.deviation.toFixed(1),
        })),
        texto: `La mayor ${word} entre intervalos de ${intervalLabel(interval)} ${describeScope(scope)} fue el ${line(top[0])}.` + (top.length > 1 ? `\nLe siguen:\n${top.slice(1).map((b) => `- ${line(b)}`).join("\n")}` : ""),
      };
    },
  },
  episodios_atipicos: {
    description: "Periodos en que la serie se alejó 20 % o más de lo típico para esa hora (mediana de los otros días). Úsalo para caídas importantes, anomalías y qué revisar en operaciones.",
    parameters: schema({ direccion: { type: "string", enum: ["debajo", "encima", "todos"] }, ...period }),
    run(ds, active, a) {
      const scope = scopeFrom(active, a);
      if (!selectReadings(ds, scope).t.length) return noData(ds, scope);
      const wanted = str(a.direccion);
      const all = episodesIn(ds, scope).filter((e) => !wanted || wanted === "todos" || e.direction === wanted);
      const criterion = "Desvío de 20 % o más frente a la mediana de los otros días a la misma hora, durante al menos 10 minutos";
      if (!all.length) return { episodios: [], criterio: criterion, texto: `No hay periodos atípicos ${describeScope(scope)}. Criterio: ${criterion.toLowerCase()}.` };
      const top = all.slice(0, 5);
      return {
        periodo: describeScope(scope), total: all.length, criterio: criterion, episodios: top.map(episodeData),
        limite: "Los datos muestran cuándo y cuánto, no la causa",
        texto: `${all.length === 1 ? "Hay 1 periodo atípico" : `Hay ${all.length} periodos atípicos`} ${describeScope(scope)}${all.length > 5 ? "; estos son los 5 de mayor impacto" : ""}:\n${top.map((e) => `- ${describeEpisode(e)}`).join("\n")}\nLos datos muestran cuándo ocurrió y cuánto se alejó, pero no la causa.`,
      };
    },
  },
  patron_horario: {
    description: "Promedio por hora del día en el periodo: horas pico y horas bajas.",
    parameters: schema(period),
    run(ds, active, a) {
      const scope = scopeFrom(active, a), cells = hourlyMatrix(ds, selectReadings(ds, scope));
      if (!cells.length) return noData(ds, scope);
      const hours = [...new Set(cells.map((c) => c.hour))].sort((x, y) => x - y).map((hour) => {
        const vs = cells.filter((c) => c.hour === hour).map((c) => c.mean);
        return { hora: hour, promedio: Math.round(vs.reduce((x, y) => x + y, 0) / vs.length) };
      });
      const sorted = [...hours].sort((x, y) => y.promedio - x.promedio), top = sorted.slice(0, 3), low = sorted.at(-1)!;
      return {
        periodo: describeScope(scope), por_hora: hours,
        texto: `Horas con más tiendas visibles ${describeScope(scope)}:\n${top.map((h) => `- ${h.hora}:00: promedio ${fmtInt(h.promedio)}`).join("\n")}\nLa hora más baja con datos es la de las ${low.hora}:00, con ${fmtInt(low.promedio)}.`,
      };
    },
  },
  calidad_datos: {
    description: "Qué representan los datos, cobertura, duplicados, nulos, huecos y limitaciones. No hay desglose por tienda, ciudad ni país.",
    parameters: schema({}),
    run(ds) {
      const m = ds.meta, nightly = ds.gaps.filter((g) => g.to - g.from > 5 * 3600), others = ds.gaps.filter((g) => g.to - g.from <= 5 * 3600);
      return {
        metrica: m.metric, serie: m.series, archivos: m.files, lecturas_originales: m.rawReadings, lecturas_unicas: m.readings,
        duplicados_eliminados: m.duplicateReadings, nulos: m.emptyValues, conflictos: m.conflicts, segundos_entre_lecturas: m.stepSeconds,
        huecos_nocturnos: nightly.length, otros_huecos: others.map((g) => ({ desde: fmtDateTime(g.from), hasta: fmtDateTime(g.to), minutos: +((g.to - g.from) / 60).toFixed(1) })),
        limitacion: "Es una sola métrica agregada. No contiene tiendas individuales, ciudades, países, restaurantes ni causas.",
        texto: `Los datos son una sola métrica agregada, ${m.metric}. No incluyen tiendas individuales, ciudades, países ni causas.\n- Cobertura: del ${fmtDateTime(m.firstReading)} al ${fmtDateTime(m.lastReading)} de 2026, una lectura cada ${m.stepSeconds} s\n- ${m.files} archivos, ${fmtInt(m.rawReadings)} lecturas; quedan ${fmtInt(m.readings)} tras quitar ${fmtInt(m.duplicateReadings)} repetidas\n- Valores nulos: ${m.emptyValues}\n- Huecos: ${nightly.length} madrugadas sin datos (aprox. de 00:06 a 06:11) y ${others.length} huecos más cortos`,
      };
    },
  },
};

export function runTool(name: string, ds: Dataset, active: Filters, args: Args): ToolResult {
  const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name] : undefined;
  if (!tool) return { error: true, texto: `La función ${name} no existe.` };
  try {
    return tool.run(ds, active, args ?? {});
  } catch (e) {
    return { error: true, texto: e instanceof Error ? e.message : "No se pudo calcular." };
  }
}

/** Valida los filtros que llegan del navegador; ante cualquier valor raro usa el periodo completo. */
export function sanitizeFilters(ds: Dataset, raw: unknown): Filters {
  const full = fullRange(ds);
  if (!raw || typeof raw !== "object") return full;
  const f = { ...full, ...(raw as Partial<Filters>) };
  const ok = [f.from, f.to, f.hourFrom, f.hourTo].every(Number.isFinite) && f.from <= f.to
    && f.hourFrom >= 0 && f.hourTo <= 24 && f.hourFrom < f.hourTo && [10, 60, 300, 900, 3600].includes(f.interval)
    && f.to - f.from < 400 * DAY;
  return ok ? { from: f.from, to: f.to, hourFrom: f.hourFrom, hourTo: f.hourTo, interval: f.interval } : full;
}
