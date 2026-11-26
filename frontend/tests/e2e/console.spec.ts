import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

async function checkAccess(page: Page) {
  // La aplicación corre en la pestaña examinada. El visor nativo pertenece al navegador.
  const audit = new AxeBuilder({ page }).setLegacyMode(true);
  if (await page.locator('iframe[title="Previsualización PDF"]').count()) {
    audit.options({ iframes: false });
  }
  const violations = (await audit.analyze()).violations;
  expect(
    violations.map((v) => ({
      rule: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        issue: n.failureSummary,
      })),
    })),
  ).toEqual([]);
}
async function dropPdf(zone: Locator, bytes: number[], name: string) {
  await zone.evaluate(
    (element, data) => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File([new Uint8Array(data.bytes)], data.name, {
          type: "application/pdf",
        }),
      );
      element.dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
    },
    { bytes, name },
  );
}

test("bandeja, visor, guardia y atención sobre la importación real", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  const external: string[] = [];
  const downloads: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  page.on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      new URL(r.url()).hostname !== new URL(info.project.use.baseURL!).hostname
    )
      external.push(r.url());
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Bienvenido a SICOA-SSG" }),
  ).toBeVisible();
  await checkAccess(page);
  await page
    .getByRole("textbox", { name: "Usuario", exact: true })
    .fill("admin");
  await page.getByLabel("Contraseña", { exact: true }).fill("SicoaSSG2026!");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(
    page.getByRole("heading", { name: "Bandeja de correspondencia" }),
  ).toBeVisible();
  const inbox = page.getByRole("table", { name: "Correspondencia" });
  await expect(
    inbox.getByRole("button", { name: "SSG962", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const geometry = await page.evaluate(() => {
    const root = document.documentElement;
    const area = document
      .querySelector(".inbox-scroll")!
      .getBoundingClientRect();
    const header = document
      .querySelector(".mail-table thead")!
      .getBoundingClientRect();
    const rows = Array.from(
      document.querySelectorAll(".mail-table tbody tr"),
      (r) => r.getBoundingClientRect(),
    );
    return {
      width: root.clientWidth,
      scrollWidth: root.scrollWidth,
      height: root.clientHeight,
      scrollHeight: root.scrollHeight,
      visible: rows.filter(
        (r) =>
          r.top >= Math.max(header.bottom, area.top) - 1 &&
          r.bottom <= area.bottom + 1,
      ).length,
      secure: window.isSecureContext,
    };
  });
  await info.attach("geometria", {
    body: JSON.stringify(geometry),
    contentType: "application/json",
  });
  console.log(info.project.name, JSON.stringify(geometry));
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
  expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.height);
  if (!mobile) expect(geometry.visible).toBeGreaterThanOrEqual(9);
  if (process.env.E2E_LAN_IP && !process.env.E2E_LAN_IP.startsWith("127."))
    expect(geometry.secure).toBe(false);
  await checkAccess(page);
  await page.screenshot({ path: info.outputPath("bandeja.png") });
  if (!mobile) {
    await page.getByRole("button", { name: "Contraer barra lateral" }).click();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Expandir barra lateral" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Expandir barra lateral" }).click();
  }

  const search = page.getByRole("searchbox", {
    name: "Buscar correspondencia",
  });
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await search.fill("Reynes");
  await expect(inbox.locator("mark").first()).toContainText(/REYNÉS/i);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await page.getByRole("button", { name: "Nuevo oficio", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Nuevo oficio", exact: true });
  const folio = (
    await form.locator(".capture-banner strong").innerText()
  ).trim();
  const analyst = "QA-" + info.project.name;
  const number = "OIC/FASE2-" + info.project.name;
  await form.getByLabel("Número de oficio", { exact: true }).fill(number);
  await expect(form.locator(".risk-control strong")).toContainText("CRÍTICO");
  await form.getByRole("button", { name: "+ Agregar co-destinatario" }).click();
  await form
    .getByLabel("Co-destinatario 1", { exact: true })
    .fill("DESTINATARIO DE PRUEBA");
  await form
    .getByLabel("Firmante", { exact: true })
    .fill("ARQ. MARTHA MARGARITA REYNÉS NOGUERA");
  await expect(form.getByLabel("Cargo del firmante")).toHaveValue(
    "SUBDIRECTORA DE SERVICIOS GENERALES",
  );
  await form
    .getByLabel("Asunto", { exact: true })
    .fill("Verificación de pólizas y seguimiento documental");
  await form.getByLabel("Área responsable").selectOption("GAI");
  await form.getByLabel("Responsable / analista").fill(analyst);
  await checkAccess(page);
  await form
    .getByRole("button", { name: "Registrar oficio", exact: true })
    .click();
  const dossier = page.getByRole("dialog", {
    name: "Expediente " + folio,
    exact: true,
  });
  await expect(dossier).toBeVisible();
  const close = () =>
    dossier.getByRole("button", { name: "Cerrar ventana" }).click();
  const viewDoc = async () => {
    if (mobile)
      await dossier
        .getByRole("button", { name: "Documento", exact: true })
        .click();
  };
  const viewData = async () => {
    if (mobile)
      await dossier.getByRole("button", { name: "Datos", exact: true }).click();
  };
  await dossier
    .getByRole("button", { name: "Asignar plazo", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Asignar plazo", exact: true })
    .getByRole("button", { name: "24h", exact: true })
    .click();
  await expect(dossier.locator(".record-flags")).toContainText("48H");
  await viewDoc();
  await expect(
    dossier.getByText("Subir oficio de entrada", { exact: true }),
  ).toBeVisible();
  await dossier
    .getByRole("button", { name: "Volante de turno (PDF)", exact: true })
    .click();
  const frame = dossier.locator('iframe[title="Previsualización PDF"]');
  await expect(frame).toHaveAttribute("src", /^blob:/);
  expect(await page.evaluate(() => navigator.pdfViewerEnabled)).toBe(true);
  const bytes = await frame.evaluate(async (el) =>
    Array.from(
      new Uint8Array(
        await (await fetch((el as HTMLIFrameElement).src)).arrayBuffer(),
      ),
    ),
  );
  expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
  await dossier
    .getByRole("button", { name: "Oficio de entrada", exact: true })
    .click();
  await dropPdf(dossier.locator(".file-drop"), bytes, "entrada-qa.pdf");
  await expect(frame).toHaveAttribute("src", /^blob:/);
  await expect(dossier.locator(".pdf-filename")).toContainText(
    "entrada-qa.pdf",
  );
  await checkAccess(page);
  await page.screenshot({ path: info.outputPath("expediente.png") });
  await close();

  await page.getByRole("button", { name: /Guardia del día,/ }).click();
  const guard = page.getByRole("dialog", {
    name: "Guardia del día",
    exact: true,
  });
  await guard
    .getByRole("combobox", { name: "Área", exact: true })
    .selectOption("GAI");
  await guard.getByLabel("Analista", { exact: true }).fill(analyst);
  const card = guard.locator("article").filter({ hasText: folio });
  await expect(card).toHaveCount(1);
  await guard.getByRole("button", { name: "Copiar recordatorio" }).click();
  await expect(guard.getByRole("status")).toContainText(
    "Seguimiento registrado",
  );
  await expect(card).toContainText("Último seguimiento");
  await checkAccess(page);
  await page.screenshot({ path: info.outputPath("guardia.png") });
  await card.getByRole("button", { name: "Posponer 24h" }).click();
  const snooze = page.getByRole("dialog", { name: "Posponer alerta" });
  await snooze
    .getByLabel("Motivo de la posposición")
    .fill("En espera de respuesta del área.");
  await snooze.getByRole("button", { name: "Posponer 24h" }).click();
  await expect(snooze).toHaveCount(0);
  await expect(card).toHaveCount(0);
  await guard.getByRole("button", { name: /Rezago silencioso/ }).click();
  await guard.getByRole("button", { name: /Brecha documental/ }).click();
  await guard.getByRole("button", { name: "Cerrar ventana" }).click();
  await inbox.getByRole("button", { name: folio, exact: true }).click();
  await viewData();
  await dossier
    .getByRole("button", { name: "Atención y acuse", exact: true })
    .click();
  await dossier
    .getByLabel("Nota de atención")
    .fill("Respuesta entregada en el recorrido LAN.");
  await dossier
    .getByLabel("Oficio de respuesta", { exact: true })
    .fill("RESP/QA");
  await dropPdf(
    dossier.locator(".case-data .file-drop"),
    bytes,
    "acuse-qa.pdf",
  );
  await dossier
    .getByRole("button", { name: "Guardar atención y acuse" })
    .click();
  await expect(dossier.locator(".record-flags")).toContainText("ATENDIDO");
  await viewDoc();
  await dossier
    .getByRole("button", { name: "Acuse de respuesta", exact: true })
    .click();
  await expect(frame).toHaveAttribute("src", /^blob:/);
  await expect(dossier.locator(".pdf-filename")).toContainText("acuse-qa.pdf");
  await close();
  await inbox
    .getByRole("checkbox", { name: "Marcar " + folio + " para entrega" })
    .check();
  await page.getByRole("button", { name: "Entrega (1)", exact: true }).click();
  const reports = page.getByRole("dialog", { name: "Reportes y entrega" });
  for (const [name, endpoint] of [
    ["Semáforo ejecutivo y alertas", "alertas-pdf"],
    ["Hoja de entrega física", "acuse-entrega-pdf"],
  ]) {
    const ready = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/reportes/" + endpoint, { timeout: 45_000 });
    await reports
      .getByRole("button", { name: "Previsualizar PDF · " + name })
      .click();
    const response = await ready;
    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toMatch(/^inline;/);
    await expect(reports.locator("iframe")).toHaveAttribute("src", /^blob:/, { timeout: 15_000 });
  }
  expect(downloads).toEqual([]);
  const pending = page.waitForEvent("download");
  await reports
    .getByRole("button", { name: "Descargar · Hoja de entrega física" })
    .click();
  const output = info.outputPath("entrega.pdf");
  await (await pending).saveAs(output);
  expect(readFileSync(output).subarray(0, 5).toString()).toBe("%PDF-");
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
