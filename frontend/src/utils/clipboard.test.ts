import { afterEach, expect, it, vi } from "vitest";
import { safeCopyToClipboard } from "./clipboard";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(document, "execCommand");
  document.body.replaceChildren();
});
function setup(secure: boolean, native?: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("isSecureContext", secure);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: native ? { writeText: native } : undefined,
  });
}
it("usa la API nativa únicamente en contexto seguro", async () => {
  const write = vi.fn().mockResolvedValue(undefined);
  setup(true, write);
  expect(await safeCopyToClipboard("SSG001")).toBe(true);
  expect(write).toHaveBeenCalledWith("SSG001");
});
it.each([false, true])(
  "copia desde un diálogo y devuelve el foco, contexto seguro %s",
  async (secure) => {
    const native = vi.fn().mockRejectedValue(new Error("denegado"));
    setup(secure, secure ? native : undefined);
    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    dialog.showModal();
    const button = document.createElement("button");
    dialog.append(button);
    button.focus();
    const copy = vi.fn((command: string) => {
      const selected = document.activeElement as HTMLTextAreaElement;
      expect(selected.closest("dialog")).toBe(dialog);
      expect(selected.value).toBe("Último seguimiento");
      expect(selected.selectionStart).toBe(0);
      expect(selected.selectionEnd).toBe(selected.value.length);
      return command === "copy";
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: copy,
    });
    expect(await safeCopyToClipboard("Último seguimiento")).toBe(true);
    expect(copy).toHaveBeenCalledWith("copy");
    expect(document.activeElement).toBe(button);
    expect(dialog.querySelector("textarea")).toBeNull();
  },
);
it("respeta HTTP aunque el navegador exponga clipboard y devuelve el fallo", async () => {
  const native = vi.fn();
  setup(false, native);
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: () => false,
  });
  expect(await safeCopyToClipboard("Texto")).toBe(false);
  expect(native).not.toHaveBeenCalled();
});
