export function Section({ title, note, aside, children, className = "" }: {
  title: string; note?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section className={`min-w-0 ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 max-w-[70ch]">
          <h2 className="text-base font-semibold">{title}</h2>
          {note && <p className="mt-0.5 text-sm text-muted">{note}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Empty({ onReset }: { onReset: () => void }) {
  return (
    <div className="rounded-md bg-wash px-6 py-12 text-center">
      <p className="font-medium">No hay lecturas con estos filtros</p>
      <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted">
        Los datos cubren del 1 de febrero a las 06:11 al 11 de febrero a las 15:00, sin las madrugadas (00:06 a 06:11).
      </p>
      <button onClick={onReset} className="control mt-4 font-medium">Restablecer filtros</button>
    </div>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex h-9 rounded-md border border-[#c9cdd7] p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
          className={`whitespace-nowrap rounded px-2.5 text-sm transition-colors ${o.value === value ? "bg-ink font-medium text-white" : "text-muted hover:bg-wash hover:text-ink"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
