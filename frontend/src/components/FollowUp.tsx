import { useState, type FormEvent } from "react";
import { api, ApiError, errorMessage } from "../api";
import type { AlertCard, Config, Oficio } from "../types";
import { addBusinessDays, termDays } from "../model/operations.mjs";
import { Modal } from "./Modal";

export type FollowAction = {
  kind: "plazo" | "posponer";
  record: Pick<AlertCard, "id" | "folio_ssg" | "version">;
};

export function FollowUp({
  action,
  config,
  onSaved,
  onClose,
}: {
  action: FollowAction;
  config: Config;
  onSaved: (r: Oficio) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(action.record.version);
  const snooze = action.kind === "posponer";
  async function submit(term?: string) {
    setBusy(true);
    setError("");
    try {
      const path = "/oficios/" + action.record.id;
      const payload = term
        ? { version, plazo_tipo: term }
        : {
            version,
            dias_habiles: 1,
            motivo: reason.trim(),
          };
      onSaved(
        await api<Oficio>(
          path + (snooze ? "/posponer-alerta" : "/asignar-plazo"),
          { method: "POST", body: JSON.stringify(payload) },
        ),
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.current) {
        const latest = e.current as Oficio;
        setVersion(latest.version);
        setError(
          `El oficio cambió a V${latest.version}. Ahora figura como ${latest.semaforo.etiqueta}. Revise los datos y vuelva a confirmar el seguimiento.`,
        );
      } else {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={snooze ? "Posponer alerta" : "Asignar plazo"}
      onClose={onClose}
    >
      <div className="modal-content">
        <p className="mono">{action.record.folio_ssg}</p>
        {error && (
          <p role="alert" className="error-box">
            {error}
          </p>
        )}
        {snooze ? (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label>
              Motivo de la posposición
              <textarea
                required
                minLength={8}
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <p>
              Volverá a la guardia el{" "}
              <b className="mono">
                {addBusinessDays(config.today, 1, config.inhabiles || [])}
              </b>
              .
            </p>
            <button
              className="button primary"
              disabled={busy || reason.trim().length < 8}
            >
              Posponer 24h
            </button>
          </form>
        ) : (
          <>
            <p>Seleccione un plazo hábil contado a partir de hoy.</p>
            <div className="term-chips">
              {Object.entries(termDays).map(([key, days]) => (
                <button
                  type="button"
                  className="mono"
                  key={key}
                  disabled={busy}
                  title={addBusinessDays(
                    config.today,
                    days,
                    config.inhabiles || [],
                  )}
                  onClick={() => void submit(key)}
                >
                  {key === "HORAS_24" ? "24h" : days + "d"}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
