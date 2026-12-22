"use client";
import { useEffect, useRef, useState } from "react";
import type { ChatReply } from "@/lib/chat/answer";
import type { Filters } from "@/lib/types";

export type AiStatus = { ai: boolean; model: string | null } | "error" | null;
type Message = { role: "user" | "assistant"; content: string; reply?: ChatReply; failed?: boolean };

const SUGGESTIONS = [
  "Resume los principales hallazgos",
  "¿Qué periodos deberían llamar la atención de operaciones?",
  "¿Cuál fue la mayor caída registrada?",
  "¿Hubo una tendencia de crecimiento?",
  "Compara el 9 de febrero con el 10 de febrero",
];

const bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part));

/** Texto con párrafos y listas simples. No interpreta HTML. */
function Rich({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const item = line.match(/^\s*[-*•]\s+(.*)/), last = blocks.at(-1);
    if (item && last?.list) last.lines.push(item[1]);
    else blocks.push({ list: Boolean(item), lines: [item ? item[1] : line] });
  }
  return <div className="space-y-2">{blocks.map((b, i) => b.list
    ? <ul key={i} className="list-disc space-y-1 pl-4 marker:text-brand">{b.lines.map((l, j) => <li key={j}>{bold(l)}</li>)}</ul>
    : <p key={i}>{bold(b.lines[0])}</p>)}</div>;
}

export function ChatPanel({ filters, scope, status, pending, onClose }: {
  filters: Filters; scope: string; status: AiStatus; pending: { text: string; id: number } | null; onClose: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const handled = useRef(0);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    const history = messages.filter((m) => !m.failed).map(({ role, content }) => ({ role, content }));
    setMessages((m) => [...m.filter((x) => !x.failed), { role: "user", content: question }]);
    setDraft("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history, filters }), signal: AbortSignal.timeout(60_000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.answer) throw new Error(data?.error);
      setMessages((m) => [...m, { role: "assistant", content: data.answer, reply: data }]);
    } catch (e) {
      const message = e instanceof Error && e.message && e.name === "Error" ? e.message : "No hubo respuesta del servidor. Revisa tu conexión y vuelve a enviar la pregunta.";
      setMessages((m) => [...m.slice(0, -1), { role: "assistant", content: message, failed: true }]);
      setDraft(question);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (pending && pending.id !== handled.current && !busy) { handled.current = pending.id; void send(pending.text); }
  });
  useEffect(() => {
    const el = log.current;
    if (!el || !messages.length) return;
    // Lleva la vista al inicio de la última pregunta, para leer la respuesta desde arriba.
    const last = [...el.querySelectorAll<HTMLElement>("[data-question]")].at(-1);
    el.scrollTo({ top: last ? last.offsetTop - 16 : el.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  return (
    <div className="flex h-full flex-col bg-wash">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-base font-semibold">Pregúntale a los datos</h2>
          <p className="mt-0.5 text-sm text-muted">
            {status === null ? "Comprobando el asistente…"
              : status === "error" ? "No se pudo comprobar el asistente"
              : status.ai ? `Con IA: ${status.model}` : "Modo sin IA: cálculos directos y respuestas por reglas"}
          </p>
        </div>
        <div className="flex gap-3 text-sm font-medium">
          {messages.length > 0 && <button className="text-brand-deep underline-offset-4 hover:underline" disabled={busy} onClick={() => setMessages([])}>Limpiar</button>}
          <button className="xl:hidden" onClick={onClose}>Cerrar</button>
        </div>
      </div>

      <div ref={log} role="log" aria-live="polite" className="relative min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[0.9375rem] leading-relaxed">
        {!messages.length && (
          <div>
            <p className="text-muted">Las cifras salen de los mismos cálculos que el dashboard. Puedes seguir preguntando sobre la respuesta anterior.</p>
            <ul className="mt-4 divide-y divide-line border-y border-line">
              {SUGGESTIONS.map((s) => <li key={s}><button onClick={() => send(s)} className="w-full py-2.5 text-left font-medium hover:text-brand-deep">{s}</button></li>)}
            </ul>
          </div>
        )}
        {messages.map((m, i) => m.role === "user" ? (
          <p key={i} data-question className="ml-auto w-fit max-w-[88%] rounded-lg rounded-br-sm bg-ink px-3.5 py-2 text-white">{m.content}</p>
        ) : (
          <div key={i} className={m.failed ? "rounded-md border border-down/40 bg-white px-3.5 py-2.5 text-down" : ""} role={m.failed ? "alert" : undefined}>
            <Rich text={m.content} />
            {m.reply?.notice && <p className="mt-2 text-sm text-brand-deep">{m.reply.notice}</p>}
            {m.reply && m.reply.calls.length > 0 && (
              <details className="mt-2 text-sm text-muted">
                <summary className="w-fit hover:text-ink">Ver cálculo ({m.reply.mode === "ia" ? "redactado con IA" : "sin IA"})</summary>
                <ul className="mt-2 space-y-3 border-l-2 border-line pl-3">
                  {m.reply.calls.map((c, j) => (
                    <li key={j}>
                      <p className="break-words font-medium text-ink">{c.name}{Object.keys(c.args).length > 0 && ` (${Object.entries(c.args).map(([k, v]) => `${k}: ${v}`).join(", ")})`}</p>
                      <p className="whitespace-pre-line">{c.texto}</p>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
        {busy && <p className="typing text-muted" role="status">Calculando la respuesta<span>.</span><span>.</span><span>.</span></p>}
      </div>

      <form className="border-t border-line bg-white px-5 py-4" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <p className="mb-2 text-sm text-muted">Si no indicas fechas, responde sobre lo filtrado: {scope}.</p>
        <div className="flex gap-2">
          <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={500} aria-label="Tu pregunta" placeholder="Escribe una pregunta"
            className="control h-11 min-w-0 flex-1 text-base sm:text-[0.9375rem]" />
          <button disabled={busy || !draft.trim()} className="h-11 rounded-md bg-brand-deep px-4 text-sm font-semibold text-white hover:bg-[#a52108] disabled:opacity-45">Preguntar</button>
        </div>
      </form>
    </div>
  );
}
