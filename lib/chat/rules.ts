// Modo sin IA: interpreta la pregunta con reglas y elige la misma función que elegiría el modelo.
// También es la red de seguridad cuando el proveedor de IA falla.
import type { Args } from "../tools";

export type Plan = { tool: string; args: Args }[];
export type Interpretation =
  | { kind: "plan"; intent: string; plan: Plan }
  | { kind: "message"; text: string };

const DATA_YEAR = 2026, DATA_MONTH = 2;
const MONTHS: Record<string, number> = {
  enero: 1, ene: 1, febrero: 2, feb: 2, marzo: 3, mar: 3, abril: 4, abr: 4, mayo: 5, may: 5, junio: 6, jun: 6, julio: 7, jul: 7,
  agosto: 8, ago: 8, septiembre: 9, sep: 9, octubre: 10, oct: 10, noviembre: 11, nov: 11, diciembre: 12, dic: 12,
};
const WEEKDAYS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: number, m = DATA_MONTH) => `${DATA_YEAR}-${pad(m)}-${pad(d)}`;
export const normalize = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[¿?¡!«»"]/g, " ").replace(/\s+/g, " ").trim();

export type Slots = { dates: string[]; range: boolean; time?: string; hours?: [number, number]; interval?: number };

export function parseSlots(question: string): Slots {
  let q = normalize(question);
  const out: Slots = { dates: [], range: false };
  // Extrae un patrón y lo borra, para que las reglas siguientes no lo vuelvan a leer.
  const take = (re: RegExp, fn: (m: (string | undefined)[]) => void) => {
    q = q.replace(re, (...a: unknown[]) => { fn(a.slice(0, -2) as (string | undefined)[]); return " "; });
  };
  const month = `(?:${Object.keys(MONTHS).join("|")})`;
  const suffix = "(am|pm|a\\. ?m\\.?|p\\. ?m\\.?)";
  const to24 = (h: number, s?: string) => (s?.startsWith("p") && h < 12 ? h + 12 : s?.startsWith("a") && h === 12 ? 0 : h);
  const push = (d: number, m = DATA_MONTH) => { if (d >= 1 && d <= 31) out.dates.push(iso(d, m)); };

  take(/\b(?:cada|intervalos? de|en) (10 ?s(?:egundos)?|1 ?min(?:uto)?|5 ?min(?:utos)?|15 ?min(?:utos)?|1 ?h(?:ora)?|una hora|un minuto)\b/g, (m) => {
    const x = m[1]!;
    out.interval = x.startsWith("10") ? 10 : x.startsWith("15") ? 900 : x.startsWith("5") ? 300 : /h/.test(x) ? 3600 : 60;
  });

  const clock = `(\\d{1,2})(?::(\\d{2}))? ?${suffix}?`;
  take(new RegExp(`\\b(?:entre|de|desde) las? ${clock} ?(?:y|a|hasta) las? ${clock}(?![\\d:])`, "g"), (m) => {
    const start = to24(+m[1]!, m[3] ?? (+m[1]! < +m[4]! ? m[6] : undefined));
    const end = to24(+m[4]!, m[6]) + (+(m[5] ?? 0) > 0 ? 1 : 0);
    if (start < end && end <= 24) out.hours = [start, end];
  });

  take(new RegExp(`\\b(?:del|desde el|entre el) (\\d{1,2})(?: de)?(?: (${month}))? (?:al|hasta el|y el) (\\d{1,2})(?: de)?(?: (${month}))?\\b`, "g"), (m) => {
    const end = m[4] ? MONTHS[m[4]] : DATA_MONTH;
    push(+m[1]!, m[2] ? MONTHS[m[2]] : end);
    push(+m[3]!, end);
    out.range = !/\b(compar|diferencia)/.test(q);
  });
  take(/\b\d{4}-\d{2}-\d{2}\b/g, (m) => { out.dates.push(m[0]!); });
  take(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g, (m) => push(+m[1]!, +m[2]!));
  take(new RegExp(`\\b(\\d{1,2}) (?:de )?(${month})\\b(?: (?:de|del) \\d{4})?`, "g"), (m) => push(+m[1]!, MONTHS[m[2]!]));

  take(new RegExp(`\\b(\\d{1,2}):(\\d{2})(?::\\d{2})? ?${suffix}?`, "g"), (m) => { out.time ??= `${pad(to24(+m[1]!, m[3]))}:${m[2]}`; });
  take(new RegExp(`\\b(\\d{1,2}) ?${suffix}(?![a-z])`, "g"), (m) => { out.time ??= `${pad(to24(+m[1]!, m[2]))}:00`; });
  take(/\ba las? (\d{1,2})(?: (?:en punto|horas?))?(?: de la (manana|tarde|noche))?\b/g, (m) => {
    out.time ??= `${pad(to24(+m[1]!, m[2] && m[2] !== "manana" ? "p" : undefined))}:00`;
  });
  take(/\b(?:al? )?medio ?dia\b/g, () => { out.time ??= "12:00"; });
  take(/\b(?:el|dia|del|al|y|con) (\d{1,2})\b(?! ?(?:%|horas?|min|dias?|tiendas))/g, (m) => push(+m[1]!));

  if (!out.dates.length) {
    WEEKDAYS.forEach((name, i) => {
      if (!new RegExp(`\\b${name}`).test(q)) return;
      for (let d = 1; d <= 11; d++) if (new Date(Date.UTC(DATA_YEAR, DATA_MONTH - 1, d)).getUTCDay() === i) push(d);
    });
  }
  if (!out.time && !out.hours) {
    if (/\b(?:en|por|de) la manana\b/.test(q)) out.hours = [6, 12];
    else if (/\b(?:en|por|de) la tarde\b/.test(q)) out.hours = [12, 19];
    else if (/\b(?:en|por|de) la noche\b/.test(q)) out.hours = [19, 24];
  }
  return out;
}

const INTENTS: [string, RegExp][] = [
  ["calidad", /\b(calidad|nulos?|duplicad\w*|huecos?|faltan\w*|cobertura|fuente|metrica|archivos?|que (?:datos|significa)|limitacion\w*)\b/],
  ["comparar", /\b(compar\w*|versus|vs|frente a|respecto (?:a|al)|diferencia entre|mejor que|peor que)\b/],
  ["resumen", /\b(resum\w*|hallazgos?|panorama|conclusion\w*)\b/],
  ["variacion", /\b(variacion|vario|variaron|cambio (?:porcentual|total)|porcentual)\b/],
  ["maximo", /\b(maxim\w*|mas alt[oa]|record)\b/],
  ["minimo", /\b(minim\w*|mas baj[oa])\b/],
  ["promedio", /\b(promedios?|media|promediar)\b/],
  ["atipicos", /\b(por que|causas?|motivos?|razon\w*|atencion|anomal\w*|atipic\w*|inciden\w*|alert\w*|operaciones|preocup\w*|rar[oa]s?|problemas?|periodos? .*caidas?|caidas (?:importantes|fuertes|grandes))\b/],
  ["caidas", /\b(caidas?|cayo|cayeron|bajadas?|descensos?|disminuciones)\b/],
  ["subidas", /\b(subidas?|incrementos?|aumentos?|alzas?|recuperacion\w*)\b/],
  ["horario", /\b(horas? pico|(?:a |en )?que horas?|por hora|patron|horario|franja)\b/],
  ["tendencia", /\b(tendencias?|crec\w*|decrec\w*|disminu\w*|evoluci\w*|comport\w*|aument\w*|baj\w+|subi\w*)\b/],
  ["ultimo", /\b(final|ultim\w*|actual\w*|ahora|cierre)\b/],
  ["primero", /\b(inicio|primer\w*|comienzo|empez\w*)\b/],
];
const detect = (q: string) => INTENTS.find(([, re]) => re.test(q))?.[0];

const OUT_OF_SCOPE = /\b(ciudad\w*|bogota|medellin|cali|mexico|colombia|brasil|argentina|peru|chile|pais(?:es)?|restaurantes?|marcas?|zonas?|barrios?|clientes?|pedidos?|ventas?|ingresos?|repartidores?|(?:cual(?:es)?|que) tiendas?|pronostic\w*|predic\w*|predec\w*|futuro|proxim\w*)\b/;

export const CAPABILITIES = "Puedo darte el valor en un momento, promedios, máximos y mínimos, comparar días, revisar la tendencia, las mayores caídas y los periodos atípicos.";

/** `previous` son las preguntas anteriores del usuario, de la más antigua a la más reciente. */
export function interpret(question: string, previous: string[] = []): Interpretation {
  const q = normalize(question);
  if (/^(hola|buen[oa]s|hey|gracias|muchas gracias)\b/.test(q) && q.split(" ").length <= 4) return { kind: "message", text: `Hola. ${CAPABILITIES}` };
  if (OUT_OF_SCOPE.test(q)) {
    return { kind: "message", text: `Con estos datos no puedo responder eso. Son una sola métrica agregada de tiendas visibles: no tienen tiendas individuales, ciudades, países, pedidos ni causas, y tampoco permiten asegurar qué pasará después. ${CAPABILITIES}` };
  }

  const slots = parseSlots(question);
  let intent = detect(q);
  const hasSlots = Boolean(slots.dates.length || slots.time || slots.hours);
  const followUp = /^(y|e|pero|entonces)\b/.test(q) || /\b(ese|esa|esos|esas|mismo|misma|ahi)\b/.test(q);
  if (slots.time && !slots.hours && (!intent || intent === "ultimo" || (/\bcuant[ao]s?\b/.test(q) && intent !== "comparar"))) intent = "valor";

  // Seguimiento: hereda lo que falte (intención o fechas) de la pregunta anterior que lo tenga.
  if (followUp || (!intent && hasSlots)) {
    for (const past of [...previous].reverse()) {
      const old = parseSlots(past), oldIntent = old.time ? "valor" : detect(normalize(past));
      if (!intent && oldIntent) {
        intent = oldIntent;
        if (intent === "valor") slots.time ??= old.time;
        slots.hours ??= old.hours;
      }
      if (!slots.dates.length && old.dates.length) { slots.dates = old.dates; slots.range = old.range; }
      if (intent && slots.dates.length) break;
    }
  }
  if (!intent && slots.dates.length) intent = "resumen_dia";
  if (!intent && /\bcuant[ao]s?\b/.test(q)) intent = "ultimo";
  if (!intent) return { kind: "message", text: `No entendí la pregunta. ${CAPABILITIES}` };

  const hours: Args = slots.hours ? { hora_desde: slots.hours[0], hora_hasta: slots.hours[1] } : {};
  const ranges: Args[] = slots.range ? [{ desde: slots.dates[0], hasta: slots.dates[1] }]
    : slots.dates.length ? slots.dates.slice(0, 4).map((d) => ({ desde: d, hasta: d })) : [{}];
  const each = (tool: string, extra: Args = {}): Plan => ranges.map((r) => ({ tool, args: { ...r, ...hours, ...extra } }));
  const wrap = (plan: Plan): Interpretation => ({ kind: "plan", intent: intent!, plan });

  switch (intent) {
    case "calidad": return wrap([{ tool: "calidad_datos", args: {} }]);
    case "valor": return wrap((slots.dates.length ? slots.dates.slice(0, 4) : [undefined]).map((fecha) => ({
      tool: "valor_en_momento", args: { ...(fecha ? { fecha } : {}), hora: slots.time },
    })));
    case "comparar":
      if (slots.dates.length < 2) return { kind: "message", text: "Indica los dos días que quieres comparar. Por ejemplo: «Compara el 9 de febrero con el 10 de febrero»." };
      return wrap([{ tool: "comparar_periodos", args: { a_desde: slots.dates[0], b_desde: slots.dates[1], ...hours } }]);
    case "caidas": case "subidas":
      return wrap(each("mayores_cambios", { direccion: intent === "caidas" ? "baja" : "sube", ...(slots.interval ? { intervalo_segundos: slots.interval } : {}) }));
    case "atipicos": return wrap(each("episodios_atipicos", /\bcaidas?\b/.test(q) ? { direccion: "debajo" } : {}));
    case "tendencia": return wrap(each("tendencia"));
    case "horario": return wrap(each("patron_horario"));
    case "resumen": return wrap(["resumen_periodo", "tendencia", "episodios_atipicos"].map((t) => each(t)[0]));
    default: return wrap(each("resumen_periodo"));
  }
}
