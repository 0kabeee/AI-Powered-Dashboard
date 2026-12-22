"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <h1 className="text-xl font-semibold">El dashboard dejó de funcionar</h1>
      <p className="mt-2 text-muted">Vuelve a cargarlo. Los datos no se han modificado.</p>
      <button onClick={reset} className="mt-6 h-10 rounded-md bg-ink px-4 text-sm font-medium text-white">Volver a cargar</button>
    </main>
  );
}
