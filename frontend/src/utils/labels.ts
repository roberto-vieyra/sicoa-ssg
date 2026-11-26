import type { Risk } from "../types";
export const riskLabel = (risk: Risk) =>
  ({ CRITICO: "CRÍTICO", ALTO: "ALTO", ESTANDAR: "ESTÁNDAR" })[risk];
export const dateLabel = (date: string | null) =>
  date ? date.slice(0, 10).split("-").reverse().join("/") : "Sin fecha";
