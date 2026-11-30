import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { Holiday } from "../types";
import { Modal } from "./Modal";
import { dateLabel } from "../utils/labels";

export function Settings({
  onClose,
  onChange,
}: {
  onClose: () => void;
  onChange: () => void;
}) {
  const [days, setDays] = useState<Holiday[]>([]);
  const [limit, setLimit] = useState(15);
  const [selected, setSelected] = useState<Holiday | null>(null);
  const [rev, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const c = new AbortController();
    Promise.all([
      api<Holiday[]>("/config/dias-inhabiles", { signal: c.signal }),
      api<{ dias_ventana_sin_plazo_reciente: number }>("/config/alertas", {
        signal: c.signal,
      }),
    ])
      .then(([d, a]) => {
        setDays(d);
        setLimit(a.dias_ventana_sin_plazo_reciente);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorMessage(e));
      });
    return () => c.abort();
  }, [rev]);
  async function change(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setSelected(null);
      refresh((v) => v + 1);
      onChange();
      setMessage("Configuración guardada.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function saveDay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void change(() =>
      api("/config/dias-inhabiles" + (selected ? "/" + selected.id : ""), {
        method: selected ? "PATCH" : "POST",
        body: JSON.stringify({
          fecha: f.get("fecha"),
          descripcion: f.get("descripcion"),
          activo: f.get("activo") === "on",
        }),
      }),
    );
  }
  return (
    <Modal title="Configuración" wide onClose={onClose}>
      <div className="modal-content settings-content">
        {error && (
          <p role="alert" className="error-box">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <h3>Originales recientes sin plazo</h3>
        <form
          className="threshold"
          onSubmit={(e) => {
            e.preventDefault();
            void change(() =>
              api("/config/alertas", {
                method: "PATCH",
                body: JSON.stringify({
                  dias_ventana_sin_plazo_reciente: limit,
                }),
              }),
            );
          }}
        >
          <label>
            Días hábiles desde la recepción
            <input
              type="number"
              min={1}
              max={365}
              required
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
          <button className="button secondary" disabled={busy}>
            Guardar ventana
          </button>
        </form>
        <h3>Calendario de días inhábiles</h3>
        <form
          key={(selected?.id || 0) + ":" + rev}
          onSubmit={saveDay}
          className="holiday-form"
        >
          <label>
            Fecha
            <input
              type="date"
              required
              name="fecha"
              defaultValue={selected?.fecha}
            />
          </label>
          <label>
            Descripción
            <input
              required
              maxLength={160}
              name="descripcion"
              defaultValue={selected?.descripcion}
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              name="activo"
              defaultChecked={selected?.activo ?? true}
            />
            Activo
          </label>
          <button className="button primary" disabled={busy}>
            {selected ? "Guardar día" : "Agregar día"}
          </button>
          {selected && (
            <button type="button" onClick={() => setSelected(null)}>
              Cancelar
            </button>
          )}
        </form>
        <ul className="holidays">
          {days.map((d) => (
            <li key={d.id}>
              <time className="mono">{dateLabel(d.fecha)}</time>
              <span>
                {d.descripcion}
                {!d.activo && " · Inactivo"}
              </span>
              <button onClick={() => setSelected(d)}>Editar</button>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "¿Eliminar " + d.descripcion + " del calendario?",
                    )
                  )
                    void change(() =>
                      api("/config/dias-inhabiles/" + d.id, {
                        method: "DELETE",
                      }),
                    );
                }}
              >
                Eliminar
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
