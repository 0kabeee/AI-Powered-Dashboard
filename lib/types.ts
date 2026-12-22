export type DatasetFile = {
  meta: {
    metric: string; series: string; stepSeconds: number; utcOffset: string;
    files: number; uniqueFiles: number; rawReadings: number; readings: number;
    duplicateReadings: number; emptyValues: number; conflicts: number;
    firstReading: number; lastReading: number;
  };
  segments: { start: number; values: number[] }[];
};

/** Lecturas en columnas. `t` son segundos de la hora de Colombia tratada como UTC (sin horario de verano). */
export type Readings = { t: number[]; v: number[] };

export type Dataset = {
  meta: DatasetFile["meta"];
  readings: Readings;
  gaps: { from: number; to: number }[];
  /** Nivel típico por día y tramo de 5 min: mediana de los OTROS días a la misma hora. */
  typical: Map<string, number>;
  episodes: Episode[];
};

/** `from` y `to` en segundos locales (incluidos). Las horas filtran cada día: hourFrom <= hora < hourTo. */
export type Filters = { from: number; to: number; hourFrom: number; hourTo: number; interval: Interval };
export type Interval = 10 | 60 | 300 | 900 | 3600;

export type Point = { t: number; v: number };
export type Summary = {
  count: number; first: Point; last: Point; max: Point; min: Point; minCount: number; mean: number;
  change: number; changePct: number | null;
  /** Último valor frente al primer día del periodo a la misma hora. */
  sameHour: { base: Point; change: number; changePct: number | null } | null;
};

export type State = "sube" | "baja" | "estable" | "sin previo";
export type Bucket = {
  t: number; mean: number; min: number; max: number; n: number;
  delta: number | null; deltaPct: number | null; state: State;
  typical: number | null; deviation: number | null;
};

export type Episode = {
  start: number; end: number; direction: "debajo" | "encima";
  meanDeviation: number; worstDeviation: number; worstAt: number;
  observedAtWorst: number; typicalAtWorst: number; score: number;
};
