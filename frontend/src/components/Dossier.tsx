import { useEffect, useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { Audit, DocKind, Oficio, User, Config, Risk } from "../types";
import { Badge } from "./Badge";
import { Modal } from "./Modal";
import { FileDrop, PdfView } from "./Documents";
import type { FollowAction } from "./FollowUp";

import { riskLabel, dateLabel } from "../utils/labels";
export function RiskTag({ value }: { value: Risk }) {
  return <span className={"risk-tag " + value}>{riskLabel(value)}</span>;
}

export function History({ entries }: { entries: Audit[] }) {
  return (
    <div className="timeline">
      {entries.length ? (
        entries.map((e) => (
          <details key={e.id}>
            <summary>
              <strong>{e.action.replaceAll("_", " ")}</strong>
              <small>
                {e.actor_username} ·{" "}
                <time className="mono">
                  {e.created_at.replace("T", " ").slice(0, 19)} UTC
                </time>
              </small>
            </summary>
            <div className="audit-snapshots">
              <pre>{JSON.stringify(e.before_json, null, 2)}</pre>
              <pre>{JSON.stringify(e.after_json, null, 2)}</pre>
            </div>
          </details>
        ))
      ) : (
        <p>Sin movimientos registrados.</p>
      )}
    </div>
  );
}

type Props = {
  record: Oficio;
  user: User;
  config: Config;
  initialDoc: DocKind;
  initialTab: "datos" | "documento" | "atencion";
  onSaved: (r: Oficio) => void;
  onClose: () => void;
  onEdit: () => void;
  onFollow: (a: FollowAction) => void;
  onMove: (offset: number) => void;
  previous: boolean;
  next: boolean;
};
export function Dossier({
  record: r,
  user,
  config,
  initialDoc,
  initialTab,
  onSaved,
  onClose,
  onEdit,
  onFollow,
  onMove,
  previous,
  next,
}: Props) {
  const [doc, setDoc] = useState<DocKind>(initialDoc);
  const [mobile, setMobile] = useState(
    initialTab === "documento" ? "documento" : "datos",
  );
  const [tab, setTab] = useState(
    initialTab === "atencion" ? "atencion" : "datos",
  );
  const [history, setHistory] = useState<Audit[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<File>();
  const [note, setNote] = useState(r.nota_atencion || "");
  const [answer, setAnswer] = useState(r.oficio_respuesta_numero || "");
  const dispatcher =
    user.role === "Administrador" || user.role === "Oficialia_Despachador";
  const writer =
    user.role !== "Auditor" &&
    (user.role !== "Responsable_Area" || user.area === r.area_asignada);
  const canUpload = doc === "entrada" ? dispatcher : doc === "acuse" && writer;
  const path = "/oficios/" + r.id;
  useEffect(() => {
    if (tab !== "historial") return;
    const c = new AbortController();
    api<Audit[]>(path + "/historial", { signal: c.signal })
      .then(setHistory)
      .catch((e) => {
        if (!c.signal.aborted) setError(errorMessage(e));
      });
    return () => c.abort();
  }, [path, tab, r.version]);
  const has =
    doc === "volante" ||
    (doc === "entrada"
      ? r.documento_entrada_disponible
      : r.acuse_respuesta_disponible);
  const name =
    doc === "entrada"
      ? r.documento_entrada_nombre
      : doc === "acuse"
        ? r.acuse_respuesta_nombre
        : "Volante-" + r.folio_ssg + ".pdf";
  const pdfPath =
    path +
    "/" +
    {
      entrada: "documento-entrada",
      acuse: "acuse-respuesta",
      volante: "volante-pdf",
    }[doc] +
    "?disposition=inline";
  async function storeFile(file: File) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = new FormData();
      data.set("file", file);
      data.set("version", String(r.version));
      onSaved(
        await api<Oficio>(
          path + "/" + (doc === "entrada" ? "documento" : "acuse-respuesta"),
          { method: "POST", body: data },
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function attend(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    data.set("version", String(r.version));
    if (receipt) data.set("file", receipt);
    try {
      onSaved(
        await api<Oficio>(path + "/atencion", { method: "POST", body: data }),
      );
      setReceipt(undefined);
      setTab("datos");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={"Expediente " + r.folio_ssg}
      className="dossier"
      onClose={onClose}
    >
      <div className="case-bar">
        <span className="mono">{r.numero_oficio}</span>
        <div>
          <button
            type="button"
            disabled={!previous || busy}
            onClick={() => onMove(-1)}
          >
            ← Anterior
          </button>
          <button
            type="button"
            disabled={!next || busy}
            onClick={() => onMove(1)}
          >
            Siguiente →
          </button>
        </div>
      </div>
      <div className="mobile-case-tabs">
        <button
          aria-pressed={mobile === "datos"}
          onClick={() => setMobile("datos")}
        >
          Datos
        </button>
        <button
          aria-pressed={mobile === "documento"}
          onClick={() => setMobile("documento")}
        >
          Documento
        </button>
      </div>
      {error && (
        <div role="alert" className="error-box">
          {error}{" "}
          <button
            onClick={() =>
              api<Oficio>(path)
                .then(onSaved)
                .then(() => setError(""))
                .catch((e) => setError(errorMessage(e)))
            }
          >
            Actualizar expediente
          </button>
        </div>
      )}
      <div className={"case-split mobile-" + mobile}>
        <section aria-label="Documentos del expediente" className="case-doc">
          <div className="subtabs">
            {(
              [
                ["entrada", "Oficio de entrada"],
                ["acuse", "Acuse de respuesta"],
                ["volante", "Volante de turno (PDF)"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                disabled={busy}
                aria-pressed={doc === key}
                onClick={() => setDoc(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {has ? (
            <PdfView
              key={pdfPath + ":" + r.version}
              path={pdfPath}
              name={name || doc + ".pdf"}
              onReplace={canUpload ? storeFile : undefined}
            />
          ) : canUpload ? (
            <FileDrop
              label={
                doc === "entrada"
                  ? "Subir oficio de entrada"
                  : "Subir acuse de respuesta"
              }
              suggested={name}
              busy={busy}
              onFile={storeFile}
            />
          ) : (
            <div className="missing-doc">
              <strong>PDF pendiente de carga</strong>
              <p>
                {name || "Este expediente aún no tiene un archivo disponible."}
              </p>
            </div>
          )}
        </section>
        <section aria-label="Ficha operativa" className="case-data">
          <div className="subtabs">
            {[
              ["datos", "Expediente y turno"],
              ["atencion", "Atención y acuse"],
              ["historial", "Bitácora"],
            ].map(([key, label]) => (
              <button
                key={key}
                aria-pressed={key === tab}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="case-content">
            {tab === "historial" ? (
              <History entries={history} />
            ) : tab === "atencion" ? (
              <>
                <h3>Atención y acuse</h3>
                {writer ? (
                  <form onSubmit={attend}>
                    <label>
                      Nota de atención
                      <textarea
                        name="nota_atencion"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        required
                        maxLength={20000}
                      />
                    </label>
                    <label>
                      Oficio de respuesta
                      <input
                        name="oficio_respuesta_numero"
                        maxLength={500}
                        value={answer}
                        onChange={(e) => setAnswer(e.target.value)}
                      />
                    </label>
                    <label>
                      Fecha de atención
                      <input
                        type="date"
                        name="fecha_atencion"
                        required
                        defaultValue={r.fecha_atencion || config.today}
                      />
                    </label>
                    <FileDrop
                      compact
                      label="Adjuntar acuse de respuesta"
                      onFile={setReceipt}
                      suggested={receipt?.name || r.acuse_respuesta_nombre}
                    />
                    {receipt && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => setReceipt(undefined)}
                      >
                        Quitar {receipt.name}
                      </button>
                    )}
                    <button className="button primary" disabled={busy}>
                      Guardar atención y acuse
                    </button>
                  </form>
                ) : (
                  <>
                    <p>{r.nota_atencion || "Sin atención registrada."}</p>
                    <p>{r.oficio_respuesta_numero}</p>
                  </>
                )}
              </>
            ) : (
              <>
                <div className="record-flags">
                  <Badge value={r.semaforo} />
                  <RiskTag value={r.nivel_riesgo} />
                  <span className="mono">V{r.version}</span>
                </div>
                <h3>Asunto</h3>
                <p className="full-subject">{r.asunto}</p>
                <dl className="record-dl">
                  {[
                    ["Firmante", r.firmante_nombre],
                    ["Cargo del firmante", r.firmante_cargo],
                    ["Dirigido a", r.dirigido_nombre],
                    ["Cargo del destinatario", r.dirigido_cargo],
                    [
                      "Co-destinatarios",
                      r.copias_dirigido_json
                        .map((p) => p.nombre + " · " + p.cargo)
                        .join("; "),
                    ],
                    [
                      "Turno",
                      [r.area_asignada, r.responsables_detalle]
                        .filter(Boolean)
                        .join(" / "),
                    ],
                    ["Naturaleza", r.naturaleza],
                    ["Observaciones físicas", r.observaciones_fisicas],
                    ["Recepción", dateLabel(r.fecha_recepcion)],
                    ["Límite", dateLabel(r.fecha_limite_respuesta)],
                    [
                      "Riesgo",
                      riskLabel(r.nivel_riesgo) +
                        (r.riesgo_manual ? " · Manual" : " · Automático"),
                    ],
                    [
                      "Último seguimiento",
                      r.ultimo_recordatorio_at
                        ? dateLabel(r.ultimo_recordatorio_at) +
                          " · " +
                          r.recordatorios_count +
                          " recordatorios"
                        : "Sin recordatorios",
                    ],
                    [
                      "Pospuesta hasta",
                      r.alerta_pospuesta_hasta
                        ? dateLabel(r.alerta_pospuesta_hasta) +
                          " · " +
                          r.alerta_pospuesta_motivo
                        : "",
                    ],
                  ]
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                </dl>
                <div className="case-buttons">
                  {writer &&
                    r.requiere_respuesta &&
                    !r.fecha_limite_respuesta &&
                    !["ATENDIDO", "CANCELADO"].includes(r.estatus_atencion) && (
                      <button
                        className="button secondary"
                        onClick={() => onFollow({ kind: "plazo", record: r })}
                      >
                        Asignar plazo
                      </button>
                    )}
                  {dispatcher && (
                    <button className="button secondary" onClick={onEdit}>
                      Editar expediente
                    </button>
                  )}
                  {writer && (
                    <button
                      className="button primary"
                      onClick={() => setTab("atencion")}
                    >
                      Registrar atención
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </Modal>
  );
}
