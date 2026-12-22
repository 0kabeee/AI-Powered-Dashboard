import file from "@/public/data/availability.json";
import { loadDataset } from "./analytics";
import type { Dataset, DatasetFile } from "./types";

let cache: Dataset | null = null;
/** Mismo archivo que descarga el navegador. Se procesa una vez por instancia. */
export const getDataset = () => (cache ??= loadDataset(file as DatasetFile));
