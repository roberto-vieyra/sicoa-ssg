import type { Oficio, AlertCard } from "../types";
const acronyms =
  /\b(BANCO DEL BIENESTAR|SSG|GAI|GSA|DRM|UA|OIC|SHCP|UJ|DCI|CFDI|SARE|INSUS|SEDENA|PDF|CC|CDMX)\b/gi;
export function formatReadableText(value: string, name = false) {
  const raw = (value || "").trim();
  if (raw !== raw.toLocaleUpperCase("es"))
    return raw.replace(acronyms, (m) => m.toUpperCase());
  const lowered = raw.toLocaleLowerCase("es");
  const display = name
    ? lowered.replace(
        /(^|\s)(\p{L})/gu,
        (_, space, letter) => space + letter.toUpperCase(),
      )
    : lowered.replace(
        /(^|[.!?]\s+)(\p{L})/gu,
        (_, p, l) => p + l.toUpperCase(),
      );
  return display.replace(acronyms, (m) => m.toUpperCase());
}
export function assigned(
  r: Pick<Oficio, "area_asignada" | "responsables_detalle">,
) {
  const parts = (r.responsables_detalle || "")
    .split(/[\s,;/·–-]+/)
    .filter((p) => p && p.toUpperCase() !== r.area_asignada);
  return [r.area_asignada, formatReadableText(parts.join(" "), true)]
    .filter(Boolean)
    .join(" · ");
}
export function shortDate(day: string | null) {
  return day
    ? new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short" })
        .format(new Date(day + "T12:00:00"))
        .replace(".", "")
    : "";
}
export function status(
  r: Pick<AlertCard, "semaforo" | "fecha_limite_respuesta" | "fecha_recepcion">,
) {
  switch (r.semaforo.codigo) {
    case "ROJO_VENCIDO":
      return "Vencido · " + Math.abs(r.semaforo.dias_habiles || 0) + "d";
    case "AZUL_ATENDIDO":
      return "Atendido";
    case "GRIS_INFORMATIVO":
      return r.semaforo.etiqueta === "CANCELADO" ? "Archivado" : "CC";
    default:
      return r.fecha_limite_respuesta
        ? "Vence " + shortDate(r.fecha_limite_respuesta)
        : shortDate(r.fecha_recepcion) || "Sin plazo";
  }
}
