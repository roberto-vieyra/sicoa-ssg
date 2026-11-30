import { expect, it } from "vitest";
import { outlookMailto } from "./mailto";
it("abre el enlace con caracteres codificados y todos los destinatarios", () => {
  const url =
    "mailto:area@example.org?cc=ssg@example.org&subject=Corte&body=Revisi%C3%B3n";
  expect(outlookMailto(url, ["area@example.org"], ["ssg@example.org"])).toBe(
    url,
  );
  expect(outlookMailto(url + "x".repeat(1800), [], [])).toBeNull();
  expect(outlookMailto(url, ["otra@example.org"], [])).toBeNull();
});
