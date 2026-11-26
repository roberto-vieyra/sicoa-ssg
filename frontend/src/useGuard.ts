import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import type { AlertSummary, Turn, User } from "./types";

export function useGuard(user: User, revision: number, detail: boolean) {
  const [data, setData] = useState<AlertSummary | null>(null);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [error, setError] = useState("");
  const last = useRef<number | null>(null);
  useEffect(() => {
    let active: AbortController | null = null;
    async function refresh() {
      if (document.hidden || active) return;
      const c = new AbortController();
      active = c;
      try {
        const summary = await api<AlertSummary>(
          "/alertas/resumen?detalle=" + detail,
          { signal: c.signal },
        );
        if (c.signal.aborted) return;
        const latest = summary.ultimo_turno_urgente;
        if (latest && last.current !== null && latest.evento_id > last.current)
          setTurn(latest);
        last.current = Math.max(last.current || 0, latest?.evento_id || 0);
        setData(summary);
        setError("");
      } catch (e) {
        if (!c.signal.aborted) setError(errorMessage(e));
      } finally {
        if (active === c) active = null;
      }
    }
    function visibility() {
      if (document.hidden) {
        active?.abort();
        active = null;
      } else void refresh();
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      active?.abort();
    };
  }, [user.username, revision, detail]);
  return { data, turn, clearTurn: () => setTurn(null), error };
}
