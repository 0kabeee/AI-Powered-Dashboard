import { answer } from "@/lib/chat/answer";
import { providers, type Turn } from "@/lib/chat/llm";
import { getDataset } from "@/lib/server-data";
import { sanitizeFilters } from "@/lib/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_QUESTION = 500;

/** Indica si hay IA configurada. No revela claves. */
export function GET() {
  const [first] = providers();
  return Response.json({ ai: Boolean(first), model: first?.model ?? null });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question) return Response.json({ error: "Escribe una pregunta." }, { status: 400 });
  if (question.length > MAX_QUESTION) return Response.json({ error: `La pregunta supera los ${MAX_QUESTION} caracteres.` }, { status: 400 });

  const history: Turn[] = (Array.isArray(body.history) ? body.history : [])
    .filter((h: Turn) => (h?.role === "user" || h?.role === "assistant") && typeof h.content === "string")
    .slice(-8)
    .map((h: Turn) => ({ role: h.role, content: h.content.slice(0, 1500) }));
  const ds = getDataset();
  try {
    return Response.json(await answer(ds, sanitizeFilters(ds, body.filters), history, question, providers()));
  } catch (e) {
    console.error("[chat]", e);
    return Response.json({ error: "No se pudo calcular la respuesta. Inténtalo de nuevo." }, { status: 500 });
  }
}
