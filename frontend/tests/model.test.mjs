import assert from "node:assert/strict";
import test from "node:test";
import {
  addBusinessDays,
  businessDaysBetween,
  classifyRisk,
  highlightParts,
  normalized,
  personForNumber,
  semaphore,
} from "../src/model/operations.mjs";

test("días hábiles cruzan fines de semana y año sin zona horaria local", () => {
  assert.equal(addBusinessDays("2026-11-06", 1), "2026-11-09");
  assert.equal(addBusinessDays("2026-12-31", 2), "2027-01-04");
  assert.equal(addBusinessDays("2026-11-06", 7), "2026-11-17");
  assert.equal(businessDaysBetween("2026-11-09", "2026-11-06"), -1);
  assert.throws(() => addBusinessDays("2026-02-31", 2));
  assert.throws(() => addBusinessDays("2026-11-06", -1));
});
test("límites de semáforo y precedencia de cancelación y atención", () => {
  const base = {
    naturaleza: "ORIGINAL",
    requiere_respuesta: true,
    estatus_atencion: "PENDIENTE",
    fecha_limite_respuesta: "2026-11-12",
  };
  assert.equal(semaphore(base, "2026-11-10").codigo, "AMBAR_CRITICO_48H");
  assert.equal(
    semaphore({ ...base, fecha_limite_respuesta: "2026-11-13" }, "2026-11-10")
      .codigo,
    "VERDE_EN_TIEMPO",
  );
  assert.equal(
    semaphore({ ...base, fecha_limite_respuesta: null }, "2026-11-10").codigo,
    "PENDIENTE_SIN_PLAZO",
  );
  assert.equal(
    semaphore({ ...base, estatus_atencion: "ATENDIDO" }, "2026-11-30").codigo,
    "AZUL_ATENDIDO",
  );
  assert.equal(
    semaphore({ ...base, estatus_atencion: "CANCELADO" }, "2026-11-30").codigo,
    "GRIS_INFORMATIVO",
  );
});
test("feriados, riesgo institucional y rezago por edad hábil", () => {
  const holidays = ["2026-11-16"];
  assert.equal(addBusinessDays("2026-11-13", 1, holidays), "2026-11-17");
  assert.equal(businessDaysBetween("2026-11-13", "2026-11-18", holidays), 2);
  for (const value of [
    "SABG/OIC/1",
    "UJ/DJACC/20",
    "DCI/12",
    "shcp",
    "Secretaría de Hacienda",
    "Órgano Interno de Control",
    "Contraloría",
    "Director General",
  ])
    assert.equal(classifyRisk({ asunto: value }), "CRITICO");
  for (const value of [
    "Auditoría",
    "URGENTE",
    "24 HR",
    "Requerimiento",
    "Seguros",
    "Litigio",
    "INSUS",
    "SEDENA",
  ])
    assert.equal(classifyRisk({ firmante_cargo: value }), "ALTO");
  assert.equal(
    classifyRisk({ asunto: "Correspondencia administrativa" }),
    "ESTANDAR",
  );
  const row = { requiere_respuesta: true, fecha_recepcion: "2026-11-13" };
  assert.equal(
    semaphore(row, "2026-11-17", holidays, 2).codigo,
    "PENDIENTE_SIN_PLAZO",
  );
  assert.equal(
    semaphore(row, "2026-11-18", holidays, 2).codigo,
    "REZAGO_SIN_PLAZO",
  );
  assert.equal(
    semaphore({ ...row, nivel_riesgo: "CRITICO" }, "2026-11-18", holidays, 2)
      .codigo,
    "SIN_PLAZO_CRITICO",
  );
  assert.deepEqual(
    highlightParts("Peña / PEÑA", "pena")
      .filter((p) => p.match)
      .map((p) => p.text),
    ["Peña", "PEÑA"],
  );
});
test("prefijos ambiguos no seleccionan un firmante incorrecto", () => {
  const people = [
    { nombre_mostrar: "A", prefijo_oficio_frecuente: "UA/" },
    { nombre_mostrar: "B", prefijo_oficio_frecuente: "UA/DRM/" },
  ];
  assert.equal(personForNumber("UA/DRM/12", people).nombre_mostrar, "B");
  assert.equal(
    personForNumber("UA/DRM/12", [
      ...people,
      { nombre_mostrar: "C", prefijo_oficio_frecuente: "UA/DRM/" },
    ]),
    null,
  );
  assert.equal(normalized("  ReynÉs   Noguera "), "REYNES NOGUERA");
});
