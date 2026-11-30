import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(import.meta.dirname, "../../..");
async function audit(page: Page) {
  await expect(page.locator("table")).toHaveCount(0);
  await expect(
    page.getByText(/Volante de turno|Reportes y entrega|Bitácora/i),
  ).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .setLegacyMode(true)
    .options({ iframes: false })
    .analyze();
  expect(
    results.violations.map((v) => [
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ]),
  ).toEqual([]);
}
test("recorre oficios, expediente, vencimientos y directorio", async ({
  page,
}, info) => {
  const mobile = info.project.name === "mobile";
  const shot = (name: string) =>
    page.screenshot({
      path: resolve(root, "work/qa", info.project.name + "-" + name + ".png"),
    });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Usuario", exact: true })
    .fill("admin");
  await page.getByLabel("Contraseña", { exact: true }).fill("SicoaSSG2026!");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.locator(".mail-row").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const geometry = await page.evaluate(() => {
    const root = document.documentElement,
      list = document.querySelector(".mail-list")!.getBoundingClientRect();
    const visible = Array.from(document.querySelectorAll(".mail-row"), (n) =>
      n.getBoundingClientRect(),
    ).filter((r) => r.top >= list.top && r.bottom <= list.bottom).length;
    return {
      visible,
      width: root.clientWidth,
      height: root.clientHeight,
      sw: root.scrollWidth,
      sh: root.scrollHeight,
    };
  });
  expect(geometry.sw).toBeLessThanOrEqual(geometry.width);
  expect(geometry.sh).toBeLessThanOrEqual(geometry.height);
  if (!mobile) {
    expect(geometry.visible).toBeGreaterThanOrEqual(9);
    expect(geometry.visible).toBeLessThanOrEqual(11);
  }
  await audit(page);
  await shot("oficios");
  await page.keyboard.press("Control+k");
  const search = page.getByLabel("Buscar oficios");
  await expect(search).toBeFocused();
  const folio = mobile ? "SSG961" : "SSG962";
  await page.getByRole("button", { name: "Todos", exact: true }).click();
  await search.fill(folio);
  await expect(page.locator(".mail-row")).toHaveCount(1);
  await page.locator(".row-open").click();
  await expect(page.locator(".studio-case")).toBeVisible();
  const pdf = execFileSync(
    resolve(
      root,
      ".venv",
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    ),
    [
      "-c",
      "import sys;from backend.tests.test_api import tiny_pdf;sys.stdout.buffer.write(tiny_pdf())",
    ],
    { cwd: root },
  );
  const entry = page.locator(".case-doc input[type=file]");
  await entry.setInputFiles({
    name: "Oficio-prueba.pdf",
    mimeType: "application/pdf",
    buffer: pdf,
  });
  await expect(page.getByTitle("Previsualización PDF")).toHaveAttribute(
    "src",
    /^blob:/,
  );
  await expect(page.locator(".case-doc")).toHaveCSS(
    "background-color",
    "rgb(24, 26, 31)",
  );
  await audit(page);
  await shot("expediente");
  if (mobile)
    await page.getByRole("button", { name: "Detalles", exact: true }).click();
  const nature = page.getByRole("combobox", {
    name: "Naturaleza",
    exact: true,
  });
  if ((await nature.inputValue()) === "CC") {
    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "PATCH" && r.url().includes("/oficios/"),
      ),
      nature.selectOption("ORIGINAL"),
    ]);
  }
  const term = page.getByRole("button", { name: "3d", exact: true });
  await expect(term).toBeEnabled();
  const res = page.waitForResponse((r) => r.url().endsWith("/asignar-plazo"));
  await term.click();
  expect((await res).status()).toBe(200);
  for (const [name, ext, marker] of [
    ["Enviar por Outlook", "eml", "X-Unsent: 1"],
    ["Agendar (.ics)", "ics", "BEGIN:VCALENDAR"],
  ]) {
    const file = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).last().click();
    const d = await file;
    expect(d.suggestedFilename()).toContain(folio + "." + ext);
    expect(readFileSync((await d.path())!, "utf8")).toContain(marker);
  }
  await page
    .getByRole("button", { name: "Volver a oficios", exact: false })
    .click();
  await page.getByRole("button", { name: /^Por vencer/ }).click();
  await expect(
    page.getByRole("heading", { name: "Por vencer", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".historical")).toBeVisible();
  const area = page.getByRole("combobox", { name: "Área", exact: true });
  await expect(area).toBeEnabled();
  await expect(area).toHaveValue("");
  await area.selectOption("GAI");
  await area.selectOption("");
  await audit(page);
  await shot("por-vencer");
  await page.getByRole("button", { name: "Directorio", exact: true }).click();
  const card = page
    .locator(".area-cards details")
    .filter({ has: page.locator("summary strong", { hasText: /^GAI$/ }) });
  await card.locator("summary").click();
  const address = mobile
    ? "gai-movil@example.org"
    : "gai-escritorio@example.org";
  await card.getByLabel("Correo principal (Para)").fill(address);
  await card.getByRole("button", { name: "Guardar área" }).click();
  await expect(card.locator("summary")).toContainText(address);
  await audit(page);
});
