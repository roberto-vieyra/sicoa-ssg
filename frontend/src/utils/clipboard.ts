export async function safeCopyToClipboard(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* Usar la selección local. */
    }
  }
  const previous =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const control = document.createElement("textarea");
  control.value = text;
  control.readOnly = true;
  control.style.cssText =
    "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0";
  const dialogs = document.querySelectorAll("dialog[open]");
  (
    previous?.closest("dialog[open]") ||
    dialogs[dialogs.length - 1] ||
    document.body
  ).append(control);
  try {
    control.focus({ preventScroll: true });
    control.select();
    return (
      typeof document.execCommand === "function" && document.execCommand("copy")
    );
  } catch {
    return false;
  } finally {
    control.remove();
    previous?.focus({ preventScroll: true });
  }
}
