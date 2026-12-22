// ETL: data/raw/*.csv -> public/data/availability.json
// Cada CSV es "ancho": una fila (la serie NOW) y una columna por instante.
// Aquí se pasa a formato largo, se eliminan duplicados y se guarda en segmentos continuos.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAW = path.join(ROOT, "data/raw");
const OUT = path.join(ROOT, "public/data/availability.json");
const STEP = 10; // segundos entre lecturas
const META_COLUMNS = ["Plot name", "metric (sf_metric)", "Value Prefix", "Value Suffix"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "Mon Feb 02 2026 13:59:40 GMT-0500 (...)" -> segundos de la hora local, tratada como UTC. */
function parseHeader(header) {
  const m = header.match(/^\w{3} (\w{3}) (\d{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT([+-]\d{4})/);
  if (!m) throw new Error(`Encabezado de fecha no reconocido: ${header}`);
  if (m[7] !== "-0500") throw new Error(`Zona horaria inesperada: ${header}`);
  return Date.UTC(+m[3], MONTHS.indexOf(m[1]), +m[2], +m[4], +m[5], +m[6]) / 1000;
}

const files = readdirSync(RAW).filter((f) => f.endsWith(".csv")).sort();
if (!files.length) throw new Error("No hay CSV en data/raw. Descomprime ahí el ZIP de la prueba.");

const readings = new Map();
const hashes = new Set();
const metrics = new Set();
const series = new Set();
let rawReadings = 0, emptyValues = 0, conflicts = 0;

for (const file of files) {
  const text = readFileSync(path.join(RAW, file), "utf8").replace(/^\uFEFF/, "");
  hashes.add(createHash("sha256").update(text).digest("hex"));
  const [header, ...rows] = text.trim().split(/\r?\n/).map((line) => line.split(","));
  if (META_COLUMNS.some((c, i) => header[i] !== c)) throw new Error(`Columnas inesperadas en ${file}`);
  const times = header.slice(4).map(parseHeader);
  for (const row of rows) {
    if (row.length !== header.length) throw new Error(`Fila con columnas de más o de menos en ${file}`);
    series.add(row[0]);
    metrics.add(row[1]);
    row.slice(4).forEach((cell, i) => {
      rawReadings++;
      if (cell.trim() === "") return void emptyValues++;
      const value = Number(cell);
      if (!Number.isFinite(value) || value < 0) throw new Error(`Valor inválido "${cell}" en ${file}`);
      const previous = readings.get(times[i]);
      if (previous !== undefined && previous !== value) conflicts++;
      readings.set(times[i], value);
    });
  }
}
if (metrics.size !== 1 || series.size !== 1) throw new Error("Se esperaba una sola métrica y una sola serie");
if (conflicts) throw new Error(`${conflicts} instantes tienen valores distintos entre archivos; revisar antes de consolidar`);

const times = [...readings.keys()].sort((a, b) => a - b);
const segments = [];
for (const t of times) {
  const current = segments.at(-1);
  if (current && t === current.start + current.values.length * STEP) current.values.push(readings.get(t));
  else segments.push({ start: t, values: [readings.get(t)] });
}

const meta = {
  metric: [...metrics][0], series: [...series][0], stepSeconds: STEP, utcOffset: "-05:00",
  files: files.length, uniqueFiles: hashes.size, rawReadings, readings: times.length,
  duplicateReadings: rawReadings - emptyValues - times.length, emptyValues, conflicts,
  firstReading: times[0], lastReading: times.at(-1),
};
writeFileSync(OUT, JSON.stringify({ meta, segments }));
console.log(meta, `segmentos: ${segments.length}`);
