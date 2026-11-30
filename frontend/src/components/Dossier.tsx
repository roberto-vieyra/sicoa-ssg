import { useState, type FormEvent } from "react";
import { api, download, errorMessage } from "../api";
import type { Person, DocKind, Oficio, User, Config } from "../types";

import { formatReadableText } from "../utils/editorial";
import { FileDrop, PdfView } from "./Documents";
import type { FollowAction } from "./FollowUp";

type Props = {
  record: Oficio;
  user: User;
  config: Config;
  people: Person[];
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
  people,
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
  const has =
    doc === "entrada"
      ? r.documento_entrada_disponible
      : r.acuse_respuesta_disponible;
  const name =
    doc === "entrada" ? r.documento_entrada_nombre : r.acuse_respuesta_nombre;
  const pdfPath = path + "/documentos/" + doc + "?disposition=inline";
  async function operate(fn: () => Promise<unknown>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function change(body: object, suffix = "") {
    return operate(async () =>
      onSaved(
        await api<Oficio>(path + suffix, {
          method: suffix ? "POST" : "PATCH",
          body: JSON.stringify({ ...body, version: r.version }),
        }),
      ),
    );
  }
  function outlook() {
    return operate(async () => {
      await download(
        path + "/outlook-turno-eml",
        "Turno-" + r.folio_ssg + ".eml",
        { method: "POST" },
      );
      onSaved(await api<Oficio>(path));
    });
  }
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
    <main className="studio-case">
      <header className="case-head">
        <button onClick={onClose}>← Volver a oficios</button>
        <h1 className="mono">{r.folio_ssg}</h1>
        <span className="mono">{r.numero_oficio}</span>
        <div>
          <button
            aria-label="Expediente anterior"
            disabled={!previous || busy}
            onClick={() => onMove(-1)}
          >
            ↑
          </button>
          <button
            aria-label="Expediente siguiente"
            disabled={!next || busy}
            onClick={() => onMove(1)}
          >
            ↓
          </button>
          <button disabled={busy} onClick={outlook}>
            Enviar por Outlook
          </button>
        </div>
      </header>
      <nav aria-label="Panel del expediente" className="mobile-panel">
        {[
          ["documento", "Documento"],
          ["datos", "Detalles"],
        ].map(([key, label]) => (
          <button
            key={key}
            aria-pressed={mobile === key}
            onClick={() => setMobile(key)}
          >
            {label}
          </button>
        ))}
      </nav>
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
                ["entrada", "Oficio"],
                ["acuse", "Respuesta / Acuse"],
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
              label="Arrastra el PDF aquí o haz clic para seleccionarlo"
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
          <div className="case-content">
            <span className="state-line">{r.semaforo.etiqueta}</span>
            <h2 className="case-subject">{formatReadableText(r.asunto)}</h2>
            {r.ultimo_recordatorio_at && (
              <small>
                Último aviso Outlook ·{" "}
                {new Date(
                  r.ultimo_recordatorio_at.replace(/Z?$/, "Z"),
                ).toLocaleString("es-MX")}
              </small>
            )}
            <section className="properties">
              <h2>Plazo y seguimiento</h2>
              <div className="inline-line">
                <strong>{r.fecha_limite_respuesta || "Sin plazo"}</strong>
                <button
                  onClick={() =>
                    operate(() =>
                      download(
                        path + "/calendario-ics",
                        "Vencimiento-" + r.folio_ssg + ".ics",
                      ),
                    )
                  }
                >
                  Agendar (.ics)
                </button>
              </div>
              {writer &&
                r.requiere_respuesta &&
                !["ATENDIDO", "CANCELADO"].includes(r.estatus_atencion) && (
                  <div className="term-tools">
                    {[
                      ["24h", "HORAS_24"],
                      ["2d", "DIAS_HABILES_2"],
                      ["3d", "DIAS_HABILES_3"],
                      ["5d", "DIAS_HABILES_5"],
                      ["10d", "DIAS_HABILES_10"],
                    ].map(([l, t]) => (
                      <button
                        key={l}
                        disabled={busy}
                        onClick={() =>
                          change({ plazo_tipo: t }, "/asignar-plazo")
                        }
                      >
                        {l}
                      </button>
                    ))}
                    <input
                      aria-label="Fecha exacta"
                      type="date"
                      key={r.version}
                      defaultValue={r.fecha_limite_respuesta || ""}
                      disabled={busy}
                      onBlur={(e) => {
                        if (
                          e.target.value &&
                          e.target.value !== r.fecha_limite_respuesta
                        )
                          void change({
                            plazo_tipo: "FECHA_FIJA",
                            fecha_limite_respuesta: e.target.value,
                          });
                      }}
                    />
                  </div>
                )}
              <h2>Propiedades</h2>
              <fieldset
                key={r.id + "-" + r.version}
                disabled={!dispatcher || busy}
              >
                <label>
                  Turno
                  <select
                    defaultValue={r.area_asignada}
                    onChange={(e) =>
                      change({
                        area_asignada: e.target.value,
                        responsables_detalle: "",
                      })
                    }
                  >
                    {config.areas.map((a) => (
                      <option key={a.clave}>{a.clave}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Analista
                  <input
                    list="case-analysts"
                    placeholder="Sin analista"
                    defaultValue={
                      r.responsables_detalle === r.area_asignada
                        ? ""
                        : r.responsables_detalle
                    }
                    onBlur={(e) => {
                      if (
                        e.target.value !==
                        (r.responsables_detalle === r.area_asignada
                          ? ""
                          : r.responsables_detalle)
                      )
                        void change({ responsables_detalle: e.target.value });
                    }}
                  />
                </label>
                <datalist id="case-analysts">
                  {config.areas
                    .find((a) => a.clave === r.area_asignada)
                    ?.analistas_sugeridos_json.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                </datalist>
                <label>
                  Naturaleza
                  <select
                    aria-label="Naturaleza"
                    defaultValue={r.naturaleza}
                    onChange={(e) =>
                      change({
                        naturaleza: e.target.value,
                        requiere_respuesta: e.target.value === "ORIGINAL",
                        estatus_atencion:
                          e.target.value === "ORIGINAL"
                            ? "PENDIENTE"
                            : "CONOCIMIENTO",
                      })
                    }
                  >
                    <option value="ORIGINAL">Original</option>
                    <option value="CC">Copia (CC)</option>
                  </select>
                </label>
                <datalist id="case-people">
                  {people.map((p) => (
                    <option key={p.id} value={p.nombre_mostrar}>
                      {p.cargo}
                    </option>
                  ))}
                </datalist>
                {(
                  [
                    ["Firmante", "firmante_nombre"],
                    ["Cargo del firmante", "firmante_cargo"],
                    ["Dirigido a", "dirigido_nombre"],
                    ["Cargo del destinatario", "dirigido_cargo"],
                  ] as const
                ).map(([label, key]) => (
                  <label key={key}>
                    {label}
                    <input
                      defaultValue={formatReadableText(
                        r[key],
                        key.endsWith("_nombre"),
                      )}
                      onFocus={(e) => {
                        e.currentTarget.value = r[key];
                      }}
                      list={key.endsWith("_nombre") ? "case-people" : undefined}
                      onBlur={(e) => {
                        const v = e.target.value;
                        if (v === r[key]) {
                          e.currentTarget.value = formatReadableText(
                            v,
                            key.endsWith("_nombre"),
                          );
                          return;
                        }
                        const person = people.find(
                          (p) => p.nombre_mostrar === v,
                        );
                        void change({
                          [key]: v,
                          ...(person && key.endsWith("_nombre")
                            ? {
                                [key.replace("_nombre", "_cargo")]:
                                  person.cargo,
                              }
                            : {}),
                        });
                      }}
                    />
                  </label>
                ))}
                {r.copias_dirigido_json.map((c, i) => (
                  <div key={i} className="copy-fields">
                    {(["nombre", "cargo"] as const).map((k) => (
                      <label key={k}>
                        Co-destinatario · {k}
                        <input
                          list={k === "nombre" ? "case-people" : undefined}
                          defaultValue={c[k]}
                          onBlur={(e) => {
                            if (c[k] !== e.target.value)
                              void change({
                                copias_dirigido_json:
                                  r.copias_dirigido_json.map((item, n) =>
                                    n === i
                                      ? { ...item, [k]: e.target.value }
                                      : item,
                                  ),
                              });
                          }}
                        />
                      </label>
                    ))}
                  </div>
                ))}
                <label>
                  Observaciones físicas
                  <textarea
                    defaultValue={r.observaciones_fisicas}
                    onBlur={(e) => {
                      if (e.target.value !== r.observaciones_fisicas)
                        void change({ observaciones_fisicas: e.target.value });
                    }}
                  />
                </label>
              </fieldset>
              {dispatcher && (
                <button onClick={onEdit}>Editar ficha completa</button>
              )}
              {r.nota_atencion && (
                <p>
                  Atención · {r.nota_atencion} {r.oficio_respuesta_numero}
                </p>
              )}
            </section>
          </div>
          <footer className="case-foot">
            {tab === "atencion" && writer && (
              <form onSubmit={attend}>
                {" "}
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
            )}
            <div>
              {writer && r.estatus_atencion !== "ATENDIDO" && (
                <button
                  className="primary"
                  onClick={() =>
                    setTab(tab === "atencion" ? "datos" : "atencion")
                  }
                >
                  {tab === "atencion" ? "Cerrar atención" : "Marcar atendido"}
                </button>
              )}
              <button disabled={busy} onClick={outlook}>
                Enviar por Outlook
              </button>
              {writer &&
                r.requiere_respuesta &&
                !["ATENDIDO", "CANCELADO"].includes(r.estatus_atencion) &&
                r.semaforo.codigo !== "VERDE_EN_TIEMPO" && (
                  <button
                    onClick={() => onFollow({ kind: "posponer", record: r })}
                  >
                    Posponer 24h
                  </button>
                )}
            </div>
          </footer>
        </section>
      </div>
    </main>
  );
}
