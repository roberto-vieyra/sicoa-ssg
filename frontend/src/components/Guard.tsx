import { useState } from "react";
import { api, errorMessage } from "../api";
import type { AlertCard, AlertSummary, User } from "../types";
import { normalized } from "../model/operations.mjs";
import { dateLabel } from "../utils/labels";
import { safeCopyToClipboard } from "../utils/clipboard";
import { Badge } from "./Badge";
import { RiskTag } from "./Dossier";
import type { FollowAction } from "./FollowUp";
import { Modal } from "./Modal";

type GuardProps = {
  data: AlertSummary | null;
  user: User;
  onClose: () => void;
  onOpen: (
    id: number,
    view: "documento" | "atencion",
    receipt?: boolean,
  ) => void;
  onFollow: (action: FollowAction) => void;
  onUpdate: () => void;
};
export function Guard({
  data,
  user,
  onClose,
  onOpen,
  onFollow,
  onUpdate,
}: GuardProps) {
  const [tab, setTab] = useState("urgentes");
  const [area, setArea] = useState(
    user.role === "Responsable_Area" ? user.area : "",
  );
  const [analyst, setAnalyst] = useState("");
  const [limit, setLimit] = useState(25);
  const [text, setText] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editable = user.role !== "Auditor";
  const items =
    (tab === "brecha" ? data?.brechas : data?.alertas_activas)?.filter(
      (r) =>
        (!area || area === r.area_asignada) &&
        (!analyst ||
          normalized(r.responsables_detalle).includes(normalized(analyst))) &&
        (tab === "brecha" ||
          (r.semaforo.codigo === "REZAGO_SIN_PLAZO") === (tab === "rezago")),
    ) || [];
  async function copy() {
    setBusy(true);
    setError("");
    setText("");
    setMessage("");
    try {
      const result = await api<{
        texto: string;
        incluidos: number;
        registrado: boolean;
      }>("/alertas/recordatorio-express", {
        method: "POST",
        body: JSON.stringify({
          area: area || undefined,
          responsable: analyst || undefined,
        }),
      });
      const copied = await safeCopyToClipboard(result.texto);
      if (!copied) setText(result.texto);
      setMessage(
        (copied ? "Texto copiado. " : "Seleccione el texto para copiarlo. ") +
          (result.registrado
            ? "Seguimiento registrado en bitácora para " +
              result.incluidos +
              " oficio(s)."
            : !result.incluidos
              ? "Sin vencimientos en la selección."
              : "Consulta de Auditor."),
      );
      if (result.registrado) onUpdate();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function card(r: AlertCard) {
    const code = r.semaforo.codigo;
    const canAssign =
      editable && code !== "AZUL_ATENDIDO" && code !== "GRIS_INFORMATIVO";
    const canPostpone =
      editable &&
      [
        "ROJO_VENCIDO",
        "SIN_PLAZO_CRITICO",
        "AMBAR_CRITICO_48H",
        "REZAGO_SIN_PLAZO",
      ].includes(code);
    return (
      <article className="guard-card" key={r.id}>
        <div className="card-title">
          <b className="mono">{r.folio_ssg}</b>
          <RiskTag value={r.nivel_riesgo} />
          <span className="turn-chip">{r.area_asignada}</span>
        </div>
        <p className="guard-number mono">{r.numero_oficio}</p>
        <p>{r.asunto}</p>
        <div className="card-meta">
          <Badge value={r.semaforo} />
          <span>{r.responsables_detalle || r.area_asignada}</span>
          {r.fecha_limite_respuesta && (
            <span>Límite · {dateLabel(r.fecha_limite_respuesta)}</span>
          )}
        </div>
        {tab === "brecha" && (
          <small>
            {[
              r.falta_pdf_entrada && "Falta PDF de entrada",
              r.falta_acuse_respuesta && "Falta acuse de respuesta",
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        )}
        {r.ultimo_recordatorio_at && (
          <small>
            Último seguimiento · {dateLabel(r.ultimo_recordatorio_at)}
          </small>
        )}
        <div className="card-actions">
          <button
            onClick={() => onOpen(r.id, "documento", r.falta_acuse_respuesta)}
          >
            Abrir expediente/PDF
          </button>
          {canAssign && (
            <button onClick={() => onFollow({ kind: "plazo", record: r })}>
              Asignar plazo
            </button>
          )}
          {canPostpone && (
            <button onClick={() => onFollow({ kind: "posponer", record: r })}>
              Posponer 24h
            </button>
          )}
          {editable && (
            <button onClick={() => onOpen(r.id, "atencion")}>
              Registrar atención
            </button>
          )}
        </div>
      </article>
    );
  }
  return (
    <Modal title="Guardia del día" className="guard-drawer" onClose={onClose}>
      <div className="guard-body">
        <div className="guard-tabs">
          {[
            ["urgentes", "Urgentes", data?.total_urgentes_campana],
            [
              "rezago",
              "Rezago silencioso",
              data?.alertas_activas.filter(
                (r) => r.semaforo.codigo === "REZAGO_SIN_PLAZO",
              ).length,
            ],
            ["brecha", "Brecha documental", data?.brechas.length],
          ].map(([key, title, count]) => (
            <button
              key={key}
              aria-pressed={tab === key}
              onClick={() => {
                setTab(String(key));
                setLimit(25);
              }}
            >
              {title}
              <b className="mono">{count ?? "–"}</b>
            </button>
          ))}
        </div>
        <div className="guard-filters">
          <label>
            Área
            <select
              value={area}
              disabled={user.role === "Responsable_Area"}
              onChange={(e) => {
                setArea(e.target.value);
                setLimit(25);
              }}
            >
              <option value="">Todas las áreas</option>
              {Object.keys(data?.agrupado_por_area || {}).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Analista
            <input
              placeholder="Nombre del responsable"
              value={analyst}
              onChange={(e) => {
                setAnalyst(e.target.value);
                setLimit(25);
              }}
            />
          </label>
          <button
            className="button primary"
            disabled={busy || !data}
            onClick={copy}
          >
            Copiar recordatorio
          </button>
        </div>
        {message && (
          <p className="inline-status" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="error-box" role="alert">
            {error}
          </p>
        )}
        {text && (
          <label className="manual-copy">
            Texto del recordatorio
            <textarea
              readOnly
              value={text}
              onFocus={(e) => e.target.select()}
            />
          </label>
        )}
        <div className="guard-list">
          {items.slice(0, limit).map(card)}
          {!items.length && (
            <p className="empty-message">
              {data ? "Sin alertas para esta selección." : "Cargando alertas…"}
            </p>
          )}
          {items.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((v) => v + 25)}
            >
              Mostrar más ({items.length - limit})
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
