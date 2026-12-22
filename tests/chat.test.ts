import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as A from "@/lib/analytics";
import { answer, answerWithRules } from "@/lib/chat/answer";
import { ungrounded } from "@/lib/chat/grounding";
import { providers, type Provider, type Turn } from "@/lib/chat/llm";
import { parseSlots } from "@/lib/chat/rules";
import { fmtInt } from "@/lib/format";
import { getDataset } from "@/lib/server-data";
import { sanitizeFilters } from "@/lib/tools";
import { parseLocal } from "@/lib/time";

const ds = getDataset();
const full = A.fullRange(ds);
const ask = (q: string, history: Turn[] = [], f = full) => answerWithRules(ds, f, history, q);
const users = (...qs: string[]): Turn[] => qs.map((content) => ({ role: "user", content }));

describe("modo sin IA", () => {
  test.each([
    ["¿Cuántas tiendas visibles había al final del periodo?", "5.630.566"],
    ["¿Cuál fue el promedio de tiendas visibles?", "3.208.767"],
    ["¿En qué momento se registró el valor máximo?", "6 feb, 16:01:10"],
    ["¿Cuál fue la mayor caída registrada?", "10 feb, 15:30"],
    ["¿Cómo evolucionó la disponibilidad durante el periodo?", "No hay una tendencia lineal clara"],
    ["¿Hubo una tendencia de crecimiento?", "No hay una tendencia lineal clara"],
    ["¿Cuál fue la variación porcentual entre el primer y último registro?", "+11,8 %"],
    ["Resume los principales hallazgos de los datos.", "periodos atípicos"],
    ["¿Qué periodos deberían llamar la atención del equipo de operaciones?", "mar 10 feb, 15:25–16:40"],
    ["¿Cuántas tiendas había el 10 de febrero a las 3:45 pm?", "2.027.830"],
    ["Compara el 9 de febrero con el 10 de febrero", "+4,5 %"],
    ["¿Qué ciudad tuvo más tiendas?", "no puedo responder"],
    ["¿Por qué cayó el 10 de febrero?", "no la causa"],
    ["promedio el 20 de febrero", "No hay lecturas"],
    ["¿Cuántas había el 5 de febrero a las 3:00?", "hueco"],
  ])("%s", (q, expected) => expect(ask(q).answer).toContain(expected));

  test("mantiene el contexto en preguntas de seguimiento", () => {
    expect(ask("¿y a las 14:00?", users("¿Cuántas tiendas había el 10 de febrero a las 3:45 pm?")).answer).toContain("4.865.167");
    expect(ask("¿y el 9?", users("¿Cuál fue el máximo el 10 de febrero?")).answer).toContain("5.122.526");
    expect(ask("¿y el mínimo?", users("¿Cuál fue el máximo?")).answer).toMatch(/^Mínimo/);
  });

  test("usa el filtro del dashboard y coincide con sus indicadores", () => {
    const from = parseLocal("2026-02-10")!, f = { ...full, from, to: from + 86_399, hourFrom: 12, hourTo: 18 };
    const kpi = A.summarize(A.selectReadings(ds, f))!;
    expect(ask("¿Cuál fue el promedio?", [], f).answer).toContain(fmtInt(kpi.mean));
    expect(ask("¿Cuál fue el valor mínimo?", [], f).answer).toContain(fmtInt(kpi.min.v));
  });

  test("lee fechas y horas", () => {
    expect(parseSlots("promedio del 3 al 6 de febrero")).toMatchObject({ dates: ["2026-02-03", "2026-02-06"], range: true });
    expect(parseSlots("el 8 entre las 2 y las 6 pm")).toMatchObject({ dates: ["2026-02-08"], hours: [14, 18] });
    expect(parseSlots("los domingos").dates).toEqual(["2026-02-01", "2026-02-08"]);
  });
});

test("los filtros inválidos no rompen la consulta", () => {
  expect(sanitizeFilters(ds, { from: "x", interval: 7 })).toEqual(full);
  expect(sanitizeFilters(ds, null)).toEqual(full);
});

describe("control de cifras", () => {
  const source = [{ promedio: 3208767, pct: -69.2, texto: "Máximo: 6.198.472" }];
  test("acepta las cifras calculadas y su forma abreviada", () => {
    expect(ungrounded("El promedio fue 3.208.767 (3,2 millones), con −69,2 % el 10 de febrero de 2026 a las 16:15.", source)).toEqual([]);
    expect(ungrounded("El máximo fue 6,198,472.", source)).toEqual([]);
  });
  test("rechaza las inventadas", () => {
    expect(ungrounded("El promedio fue 3.500.000, un 12 % más.", source)).toEqual(["3.500.000", "12 %"]);
  });
});

// Servidor local con el formato de la API de OpenAI. Prueba el protocolo, no la calidad de un modelo real.
describe("ciclo con el modelo (servidor simulado)", () => {
  let server: Server, provider: Provider, final = "", status = 200;
  const bodies: any[] = [];
  beforeAll(async () => {
    server = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      const body = JSON.parse(text);
      bodies.push(body);
      if (status !== 200) { res.writeHead(status).end("{}"); return; }
      const done = body.messages.at(-1).role === "tool";
      res.end(JSON.stringify({ choices: [{ message: done ? { role: "assistant", content: final } : {
        role: "assistant", content: null,
        tool_calls: [{ id: "1", type: "function", function: { name: "resumen_periodo", arguments: "{}" }, extra_content: { google: { thought_signature: "firma" } } }],
      } }] }));
    });
    await new Promise<void>((r) => server.listen(0, r));
    provider = { name: "Prueba", key: "k", model: "simulado", url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  });
  afterAll(() => { server.close(); });

  test("ejecuta la función, devuelve el resultado al modelo y conserva la firma", async () => {
    final = "El promedio fue de 3.208.767 tiendas visibles.";
    const r = await answer(ds, full, [], "¿Promedio?", [provider]);
    expect(r).toMatchObject({ mode: "ia", answer: final, model: "simulado" });
    const sent = bodies.at(-1).messages;
    expect(JSON.parse(sent.at(-1).content).promedio).toBe(3_208_767);
    expect(sent.at(-2).tool_calls[0].extra_content.google.thought_signature).toBe("firma");
  });
  test("si el modelo inventa una cifra, se muestra el cálculo", async () => {
    final = "El promedio fue de 4.000.000.";
    const r = await answer(ds, full, [], "¿Promedio?", [provider]);
    expect(r.mode).toBe("reglas");
    expect(r.answer).toContain("3.208.767");
    expect(r.notice).toBeTruthy();
  });
  test("si el proveedor falla, responde el modo sin IA y lo avisa", async () => {
    status = 429;
    const r = await answer(ds, full, [], "¿Cuál fue el promedio?", [provider]);
    status = 200;
    expect(r).toMatchObject({ mode: "reglas" });
    expect(r.answer).toContain("3.208.767");
    expect(r.notice).toContain("no respondió");
  });
});

test("orden de proveedores según las variables de entorno", () => {
  expect(providers({})).toEqual([]);
  expect(providers({ GEMINI_API_KEY: "a", GROQ_API_KEY: "b" }).map((p) => p.name)).toEqual(["Gemini", "Gemini", "Groq"]);
});
