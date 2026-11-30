/** Outlook recibe el enlace que generó la API dentro del límite admitido en Windows. */
export function outlookMailto(value: string, to: string[], cc: string[]) {
  if (!value.startsWith("mailto:") || value.length > 1800) return null;
  const url = new URL(value);
  if (
    decodeURIComponent(url.pathname) !== to.join(",") ||
    (url.searchParams.get("cc") || "") !== cc.join(",")
  )
    return null;
  return value;
}
