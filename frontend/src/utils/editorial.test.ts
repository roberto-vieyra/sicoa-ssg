import { expect, it } from "vitest";
import { formatReadableText, assigned } from "./editorial";
it("presenta asuntos históricos y conserva las siglas e instituciones", () => {
  expect(
    formatReadableText("SOLICITUD DE LA SSG PARA BANCO DEL BIENESTAR EN CDMX"),
  ).toBe("Solicitud de la SSG para BANCO DEL BIENESTAR en CDMX");
  expect(formatReadableText("MARÍA PÉREZ", true)).toBe("María Pérez");
  expect(
    assigned({ area_asignada: "GAI", responsables_detalle: "GAI / MARIO" }),
  ).toBe("GAI · Mario");
});
