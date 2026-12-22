import { runTool } from "../tools";
import type { Dataset, Filters } from "../types";
import { ungrounded } from "./grounding";
import { askModel, type Provider, type ToolCall, type Turn } from "./llm";
import { interpret } from "./rules";

export type ChatReply = {
  answer: string;
  mode: "ia" | "reglas";
  model?: string;
  notice?: string;
  calls: { name: string; args: Record<string, unknown>; texto: string }[];
};

const publicCalls = (calls: ToolCall[]) => calls.map((c) => ({ name: c.name, args: c.args, texto: c.result.texto }));

export function answerWithRules(ds: Dataset, filters: Filters, history: Turn[], question: string): ChatReply {
  const found = interpret(question, history.filter((h) => h.role === "user").map((h) => h.content));
  if (found.kind === "message") return { answer: found.text, mode: "reglas", calls: [] };
  const calls = found.plan.map(({ tool, args }) => ({ name: tool, args, result: runTool(tool, ds, filters, args) }));
  const answer = calls
    .map(({ name, result: r }) => (r.error || r.sin_datos || name !== "resumen_periodo" ? r.texto : pick(found.intent, r.texto)))
    .join("\n\n");
  return { answer, mode: "reglas", calls: publicCalls(calls) };
}

/** En una pregunta puntual deja solo el dato pedido y el periodo. */
function pick(intent: string, texto: string) {
  const [head, ...lines] = texto.split("\n");
  const wanted: Record<string, RegExp> = {
    maximo: /^- Máximo/, minimo: /^- Mínimo/, promedio: /^- Promedio/, ultimo: /^- Último/,
    primero: /^- Del primer/, variacion: /^- (Del primer|A la misma)/,
  };
  const re = wanted[intent];
  if (!re) return texto;
  const kept = lines.filter((l) => re.test(l));
  return kept.length === 1 ? `${kept[0].slice(2)}. ${head}` : [head, ...kept].join("\n");
}

export async function answer(ds: Dataset, filters: Filters, history: Turn[], question: string, available: Provider[]): Promise<ChatReply> {
  const deadline = AbortSignal.timeout(45_000);
  for (const p of available) {
    try {
      const signal = AbortSignal.any([deadline, AbortSignal.timeout(20_000)]);
      const { answer: text, calls } = await askModel(p, ds, filters, history, question, signal);
      // Las cifras deben salir de los cálculos o ser eco de la conversación.
      const unknown = ungrounded(text, [...calls.map((c) => c.result), question, ...history.map((h) => h.content)]);
      if (!unknown.length) return { answer: text, mode: "ia", model: p.model, calls: publicCalls(calls) };
      console.warn(`[chat] cifras sin respaldo de ${p.model}: ${unknown.join(", ")}`);
      const useful = calls.filter((c) => !c.result.error);
      const base = useful.length
        ? { answer: useful.map((c) => c.result.texto).join("\n\n"), mode: "reglas" as const, calls: publicCalls(calls) }
        : answerWithRules(ds, filters, history, question);
      return { ...base, notice: "La redacción de la IA incluía cifras que no salían de los datos, así que se muestra el cálculo directo." };
    } catch (e) {
      console.error("[chat]", e instanceof Error ? e.message : e);
      if (deadline.aborted) break;
    }
  }
  const reply = answerWithRules(ds, filters, history, question);
  return available.length ? { ...reply, notice: "El servicio de IA no respondió. Esta respuesta viene del modo sin IA." } : reply;
}
