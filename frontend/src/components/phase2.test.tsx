import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, fetchPdf } from "../api";
import { safeCopyToClipboard } from "../utils/clipboard";
import { useGuard } from "../useGuard";
import type { AlertSummary, User } from "../types";
import { Guard } from "./Guard";
import { PdfView, FileDrop } from "./Documents";
import { Highlight } from "./Highlight";
import { OficioForm } from "./OficioForm";

vi.mock("../api", () => ({
  api: vi.fn(),
  fetchPdf: vi.fn(),
  errorMessage: (e: unknown) => String(e),
}));
vi.mock("../utils/clipboard", () => ({ safeCopyToClipboard: vi.fn() }));
const user = {
  username: "gai",
  display_name: "GAI",
  role: "Responsable_Area",
  area: "GAI",
} as User;
const summary = {
  total_urgentes_campana: 1,
  agrupado_por_area: { GAI: {} },
  alertas_activas: [
    {
      id: 1,
      folio_ssg: "SSG001",
      numero_oficio: "UJ/1",
      asunto: "Consulta",
      area_asignada: "GAI",
      version: 2,
      responsables_detalle: "MARÍO",
      nivel_riesgo: "CRITICO",
      semaforo: {
        codigo: "SIN_PLAZO_CRITICO",
        etiqueta: "Definir plazo crítico",
      },
      recordatorios_count: 0,
    },
  ],
  brechas: [],
  ultimo_turno_urgente: null,
} as unknown as AlertSummary;
beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(document, "hidden");
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

it("previsualiza el PDF de alta y envía archivo y oficio en la misma solicitud", async () => {
  const saved = vi.fn();
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: vi.fn(() => "blob:alta") },
    revokeObjectURL: { configurable: true, value: vi.fn() },
  });
  const result = { id: 5, folio_ssg: "SSG005", version: 2 };
  vi.mocked(api).mockResolvedValue(result);
  const { container } = render(
    <OficioForm
      config={{
        today: "2027-01-04",
        timezone: "America/Mexico_City",
        business_calendar: "hábil",
        areas: [],
      }}
      people={[]}
      nextFolio="SSG005"
      onClose={() => {}}
      onSaved={saved}
    />,
  );
  fireEvent.change(screen.getByLabelText("Número de oficio"), {
    target: { value: "DCI/5" },
  });
  fireEvent.change(screen.getByLabelText("Asunto", { exact: true }), {
    target: { value: "Consulta documental" },
  });
  expect(container.querySelector(".risk-control strong")).toHaveTextContent(
    "CRÍTICO",
  );
  const file = new File(["%PDF-"], "entrada.pdf", {
    type: "application/octet-stream",
  });
  fireEvent.drop(container.querySelector(".file-drop")!, {
    dataTransfer: { files: [file] },
  });
  await waitFor(() =>
    expect(screen.getByTitle("Previsualización PDF")).toHaveAttribute(
      "src",
      "blob:alta#navpanes=0&view=FitH",
    ),
  );
  expect(URL.createObjectURL).toHaveBeenCalledWith(
    expect.objectContaining({ type: "application/pdf" }),
  );
  fireEvent.submit(container.querySelector("form")!);
  await waitFor(() => expect(saved).toHaveBeenCalledWith(result));
  const [endpoint, options] = vi.mocked(api).mock.calls[0];
  expect(endpoint).toBe("/oficios/con-documento");
  expect(options?.method).toBe("POST");
  const packet = options?.body as FormData;
  expect(packet.get("file")).toBe(file);
  expect(JSON.parse(String(packet.get("datos")))).toMatchObject({
    anio: 2027,
    numero_oficio: "DCI/5",
    nivel_riesgo: "CRITICO",
    riesgo_manual: false,
  });
});

it("resalta coincidencias repetidas con acentos y conserva el texto literal", () => {
  const { container } = render(
    <Highlight text={"<b>Reynés / REYNE\u0301S</b>"} query="reynes" />,
  );
  expect(
    Array.from(container.querySelectorAll("mark"), (el) => el.textContent),
  ).toEqual(["Reynés", "REYNE\u0301S"]);
  expect(container.querySelector("b")).toBeNull();
});
it("previsualiza documentos y libera las URL y solicitudes al cambiar y cerrar", async () => {
  const make = vi
    .fn()
    .mockReturnValueOnce("blob:entrada")
    .mockReturnValueOnce("blob:volante");
  const revoke = vi.fn();
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: make },
    revokeObjectURL: { configurable: true, value: revoke },
  });
  vi.mocked(fetchPdf).mockResolvedValue(
    new Blob(["%PDF-"], { type: "application/pdf" }),
  );
  const view = render(
    <PdfView
      path="/oficios/1/documento-entrada?disposition=inline"
      name="entrada.pdf"
    />,
  );
  await waitFor(() =>
    expect(screen.getByTitle("Previsualización PDF")).toHaveAttribute(
      "src",
      "blob:entrada#navpanes=0&view=FitH",
    ),
  );
  const signal = vi.mocked(fetchPdf).mock.calls[0][1]!;
  expect(vi.mocked(fetchPdf).mock.calls[0][0]).toContain("disposition=inline");
  expect(
    screen.getByRole("link", { name: "Abrir en pestaña" }),
  ).toHaveAttribute("href", "blob:entrada");
  view.rerender(
    <PdfView
      path="/oficios/1/volante-pdf?disposition=inline"
      name="volante.pdf"
    />,
  );
  expect(signal.aborted).toBe(true);
  expect(revoke).toHaveBeenCalledWith("blob:entrada");
  await waitFor(() =>
    expect(screen.getByTitle("Previsualización PDF")).toHaveAttribute(
      "src",
      "blob:volante#navpanes=0&view=FitH",
    ),
  );
  view.unmount();
  expect(revoke).toHaveBeenCalledWith("blob:volante");
});
it("acepta un PDF arrastrado, conserva la referencia y explica un archivo inválido", () => {
  const receive = vi.fn();
  const { container } = render(
    <FileDrop label="Subir entrada" suggested="UF-0019.pdf" onFile={receive} />,
  );
  expect(screen.getByText(/UF-0019/)).toBeVisible();
  fireEvent.drop(container.firstChild!, {
    dataTransfer: { files: [new File(["x"], "x.txt", { type: "text/plain" })] },
  });
  expect(screen.getByRole("alert")).toHaveTextContent("PDF");
  expect(receive).not.toHaveBeenCalled();
  const file = new File(["%PDF-"], "oficio.pdf", { type: "application/pdf" });
  fireEvent.drop(container.firstChild!, { dataTransfer: { files: [file] } });
  expect(receive).toHaveBeenCalledWith(file);
});
it("permite seguimiento al responsable y deja un recordatorio seleccionable si falla la copia", async () => {
  const follow = vi.fn();
  const update = vi.fn();
  vi.mocked(api).mockResolvedValue({
    texto: "Seguimiento SSG001",
    incluidos: 1,
    registrado: true,
  });
  vi.mocked(safeCopyToClipboard).mockResolvedValue(false);
  const view = render(
    <Guard
      data={summary}
      user={user}
      onClose={() => {}}
      onOpen={() => {}}
      onFollow={follow}
      onUpdate={update}
    />,
  );
  expect(screen.getByLabelText("Área")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Asignar plazo" }));
  expect(follow).toHaveBeenCalledWith({
    kind: "plazo",
    record: summary.alertas_activas[0],
  });
  fireEvent.click(screen.getByRole("button", { name: "Copiar recordatorio" }));
  expect(await screen.findByLabelText("Texto del recordatorio")).toHaveValue(
    "Seguimiento SSG001",
  );
  expect(update).toHaveBeenCalledOnce();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Seguimiento registrado",
  );
  view.rerender(
    <Guard
      data={summary}
      user={{ ...user, role: "Auditor" }}
      onClose={() => {}}
      onOpen={() => {}}
      onFollow={follow}
      onUpdate={update}
    />,
  );
  expect(screen.queryByRole("button", { name: "Posponer 24h" })).toBeNull();
});
it("avisa de un turno nuevo, evita duplicados y pausa las consultas en segundo plano", async () => {
  vi.useFakeTimers();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  let eventId = 1;
  vi.mocked(api).mockImplementation(async () => ({
    ...summary,
    ultimo_turno_urgente: {
      evento_id: eventId,
      id: 42,
      area: "GAI",
      folio_ssg: "SSG042",
      numero_oficio: "DCI/1",
      timestamp: "2026-11-13T10:00:00Z",
    },
  }));
  const { result } = renderHook(() => useGuard(user, 0, false));
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.turn).toBeNull();
  expect(api).toHaveBeenCalledTimes(1);
  eventId = 2;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(result.current.turn?.evento_id).toBe(2);
  act(() => result.current.clearTurn());
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60000);
  });
  expect(result.current.turn).toBeNull();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: true,
  });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  const calls = vi.mocked(api).mock.calls.length;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(120000);
  });
  expect(api).toHaveBeenCalledTimes(calls);
  eventId++;
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
  });
  expect(result.current.turn?.evento_id).toBe(3);
});
