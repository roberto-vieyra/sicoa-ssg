export const termDays = {
  HORAS_24: 1,
  DIAS_HABILES_2: 2,
  DIAS_HABILES_3: 3,
  DIAS_HABILES_5: 5,
  DIAS_HABILES_10: 10,
};

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Fecha inválida");
  const result = new Date(`${value}T12:00:00Z`);
  if (
    Number.isNaN(result.getTime()) ||
    result.toISOString().slice(0, 10) !== value
  )
    throw new Error("Fecha inválida");
  return result;
}

export function addBusinessDays(start, count, holidays = []) {
  if (!Number.isInteger(count) || count < 0) throw new Error("Plazo inválido");
  const day = parseDate(start);
  while (count) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (
      ![0, 6].includes(day.getUTCDay()) &&
      !holidays.includes(day.toISOString().slice(0, 10))
    )
      count--;
  }
  return day.toISOString().slice(0, 10);
}

export function businessDaysBetween(start, end, holidays = []) {
  if (end < start) return -businessDaysBetween(end, start, holidays);
  const day = parseDate(start);
  const final = parseDate(end);
  let count = 0;
  while (day < final) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (
      ![0, 6].includes(day.getUTCDay()) &&
      !holidays.includes(day.toISOString().slice(0, 10))
    )
      count++;
  }
  return count;
}

export function semaphore(record, reference, holidays = [], threshold = 10) {
  const result = (codigo, etiqueta, dias_habiles = null) => ({
    codigo,
    etiqueta,
    dias_habiles,
  });
  if (record.estatus_atencion === "CANCELADO")
    return result("GRIS_INFORMATIVO", "CANCELADO");
  if (record.estatus_atencion === "ATENDIDO")
    return result("AZUL_ATENDIDO", "ATENDIDO");
  if (!record.requiere_respuesta)
    return result(
      "GRIS_INFORMATIVO",
      record.naturaleza === "CC" ? "INFORMATIVO / CC" : "INFORMATIVO",
    );
  if (!record.fecha_limite_respuesta) {
    if (record.nivel_riesgo === "CRITICO")
      return result("SIN_PLAZO_CRITICO", "DEFINIR PLAZO CRÍTICO");
    if (
      record.fecha_recepcion &&
      businessDaysBetween(record.fecha_recepcion, reference, holidays) >=
        threshold
    )
      return result("REZAGO_SIN_PLAZO", "REZAGO SIN PLAZO");
    return result("PENDIENTE_SIN_PLAZO", "PENDIENTE DE PLAZO");
  }
  const days = businessDaysBetween(
    reference,
    record.fecha_limite_respuesta,
    holidays,
  );
  if (record.fecha_limite_respuesta < reference)
    return result("ROJO_VENCIDO", "VENCIDO", days);
  return days <= 2
    ? result("AMBAR_CRITICO_48H", "CRÍTICO ≤48H", days)
    : result("VERDE_EN_TIEMPO", "EN TIEMPO", days);
}

export function normalized(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

export function classifyRisk(record) {
  const text = ["numero_oficio", "firmante_nombre", "firmante_cargo", "asunto"]
    .map((key) => normalized(record[key] || ""))
    .join(" | ");
  if (
    /\b(?:SABG\s*[/-]\s*OIC\b|(?:OIC|UJ|DCI)\s*[/-]|CONTRALORIA\b|ORGANO INTERNO DE CONTROL\b|SHCP\b|SECRETARIA DE HACIENDA\b|DIRECTOR GENERAL\b)/.test(
      text,
    )
  )
    return "CRITICO";
  return /\b(?:AUDITORIA|URGENTE|24\s*(?:HRS?|HORAS?)|REQUERIMIENTO|SEGUROS|LITIGIO|INSUS|SEDENA)\b/.test(
    text,
  )
    ? "ALTO"
    : "ESTANDAR";
}

export function highlightParts(text, query) {
  const needle = normalized(query);
  if (!needle) return [{ text, match: false }];
  const offsets = [];
  let folded = "";
  for (let i = 0; i < text.length; ) {
    const start = i;
    const c = String.fromCodePoint(text.codePointAt(i));
    i += c.length;
    const unit = c.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
    if (!unit) {
      if (offsets.length) offsets[offsets.length - 1][1] = i;
      continue;
    }
    if (/\s/.test(unit) && folded.endsWith(" ")) {
      offsets[offsets.length - 1][1] = i;
      continue;
    }
    folded += /\s/.test(unit) ? " " : unit;
    for (let k = 0; k < unit.length; k++) offsets.push([start, i]);
  }
  let cursor = 0,
    start = 0;
  const parts = [];
  for (
    let at = folded.indexOf(needle, cursor);
    at >= 0;
    at = folded.indexOf(needle, cursor)
  ) {
    const left = offsets[at][0],
      right = offsets[at + needle.length - 1][1];
    if (left > start)
      parts.push({ text: text.slice(start, left), match: false });
    parts.push({ text: text.slice(left, right), match: true });
    cursor = at + needle.length;
    start = right;
  }
  if (start < text.length)
    parts.push({ text: text.slice(start), match: false });
  return parts;
}

export function personForNumber(number, people) {
  const matches = people.filter(
    (p) =>
      p.prefijo_oficio_frecuente &&
      normalized(number).startsWith(normalized(p.prefijo_oficio_frecuente)),
  );
  matches.sort(
    (a, b) =>
      b.prefijo_oficio_frecuente.length - a.prefijo_oficio_frecuente.length,
  );
  if (!matches.length) return null;
  const best = matches.filter(
    (p) =>
      p.prefijo_oficio_frecuente.length ===
      matches[0].prefijo_oficio_frecuente.length,
  );
  return best.length === 1 ? best[0] : null;
}
