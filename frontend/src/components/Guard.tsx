import { useState } from "react";
import { api, download, errorMessage } from "../api";
import type { AlertSummary, AlertCard, User } from "../types";
import { outlookMailto } from "../utils/mailto";
import { safeCopyToClipboard } from "../utils/clipboard";
import { assigned, formatReadableText, status } from "../utils/editorial";
export function Guard({
  data,
  user,
  onOpen,
  onUpdate,
}: {
  data: AlertSummary | null;
  user: User;
  onOpen: (id: number) => void;
  onUpdate: () => void;
}) {
  const areaRestringida = user.role === "Responsable_Area";
  const [area, setArea] = useState(areaRestringida ? user.area : ""),
    [analyst, setAnalyst] = useState(""),
    [menu, setMenu] = useState(false),
    [message, setMessage] = useState(""),
    [manual, setManual] = useState(""),
    [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const writer = user.role !== "Auditor",
    dispatcher = writer && user.role !== "Responsable_Area";
  const sections = [
    ["vencidos", "Vencidos"],
    ["proximos_48h", "Vencen en 24–48 horas"],
    ["sin_plazo_recientes", "Originales recientes sin plazo"],
    ["rezago_historico", "Rezago histórico sin plazo"],
  ];
  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
      onUpdate();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function reminder(mode: string) {
    setMenu(false);
    const options = {
      method: "POST",
      body: JSON.stringify({
        area: area || null,
        responsable: analyst || null,
      }),
    };
    if (mode === "eml") {
      await download(
        "/alertas/outlook-recordatorio-eml",
        "Recordatorio-" + (area || "SSG") + ".eml",
        options,
      );
      return;
    }
    const r = await api<{
      body_text: string;
      mailto_url: string;
      to: string[];
      cc: string[];
    }>("/alertas/recordatorio-express", options);
    if (mode === "mailto") {
      const link = outlookMailto(r.mailto_url, r.to, r.cc);
      if (link) window.location.assign(link);
      else {
        setManual(r.body_text);
        setMessage(
          "La lista de destinatarios supera el límite de apertura rápida. Use el borrador Outlook para incluirla completa.",
        );
      }
    } else if (await safeCopyToClipboard(r.body_text))
      setMessage("Recordatorio copiado.");
    else setManual(r.body_text);
  }
  function rows(records: AlertCard[], group: string) {
    return records.length ? (
      records.map((r) => {
        const path = "/oficios/" + r.id;
        const change = (suffix: string, body: object) =>
          run(() =>
            api(path + suffix, {
              method: "POST",
              body: JSON.stringify({ version: r.version, ...body }),
            }),
          );
        return (
          <article key={r.id} className={"due-card " + group}>
            <div>
              <small className="mono">
                {r.folio_ssg} · {r.numero_oficio}
              </small>
              <strong>{formatReadableText(r.asunto)}</strong>
              <small>
                {assigned(r)} · {status(r)}
              </small>
            </div>
            <div className="due-actions">
              <button onClick={() => onOpen(r.id)}>Ver expediente</button>
              <button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    download(
                      path + "/outlook-turno-eml",
                      "Turno-" + r.folio_ssg + ".eml",
                      { method: "POST" },
                    ),
                  )
                }
              >
                Outlook (.eml)
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run(() =>
                    download(
                      path + "/calendario-ics",
                      "Vencimiento-" + r.folio_ssg + ".ics",
                    ),
                  )
                }
              >
                Calendario (.ics)
              </button>
              {writer && (
                <button
                  disabled={busy}
                  onClick={() =>
                    change("/posponer-alerta", {
                      motivo: "Seguimiento al siguiente día hábil",
                    })
                  }
                >
                  Posponer 24h
                </button>
              )}
              {!r.fecha_limite_respuesta &&
                writer &&
                [
                  ["24h", "HORAS_24"],
                  ["3d", "DIAS_HABILES_3"],
                  ["5d", "DIAS_HABILES_5"],
                ].map(([l, t]) => (
                  <button
                    key={l}
                    disabled={busy}
                    onClick={() => change("/asignar-plazo", { plazo_tipo: t })}
                  >
                    {l}
                  </button>
                ))}
              {!r.fecha_limite_respuesta && dispatcher && (
                <button
                  disabled={busy}
                  onClick={() => change("/sin-seguimiento", { accion: "CC" })}
                >
                  Pasar a CC
                </button>
              )}
              {group === "rezago_historico" && dispatcher && (
                <button
                  disabled={busy}
                  onClick={() =>
                    change("/sin-seguimiento", { accion: "ARCHIVAR" })
                  }
                >
                  Archivar sin seguimiento
                </button>
              )}
            </div>
          </article>
        );
      })
    ) : (
      <p className="empty">Sin oficios en este grupo.</p>
    );
  }
  return (
    <section className="scroll-page">
      <div className="page-title">
        <h1>Por vencer</h1>
      </div>
      <div className="page-tools">
        <label>
          Área
          <select
            aria-label="Área"
            disabled={areaRestringida}
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">Todas</option>
            {["SSG", "GAI", "GSA", "DRM", "SA"].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Analista
          <input value={analyst} onChange={(e) => setAnalyst(e.target.value)} />
        </label>
        <div className="menu-wrap">
          <button onClick={() => setMenu(!menu)}>Recordatorio Outlook</button>
          {menu && (
            <div className="popover">
              {[
                ["eml", "Borrador Outlook .eml"],
                ["mailto", "Abrir rápido mailto:"],
                ["copy", "Copiar para Teams/WhatsApp"],
              ].map(([k, l]) => (
                <button
                  key={k}
                  disabled={busy}
                  onClick={() => run(() => reminder(k))}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {message && <p role="status">{message}</p>}
      {manual && (
        <label>
          Texto del recordatorio
          <textarea
            readOnly
            value={manual}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
      {!data ? (
        <p>Cargando…</p>
      ) : (
        sections.map(([key, label]) => {
          const records = (data.grupos?.[key] || []).filter(
            (r) =>
              (!area || area === r.area_asignada) &&
              (!analyst ||
                r.responsables_detalle
                  .toLocaleLowerCase()
                  .includes(analyst.toLocaleLowerCase())),
          );
          return key === "rezago_historico" ? (
            <details
              className="historical"
              key={key}
              onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
            >
              <summary>
                {label} ({records.length})
              </summary>
              {historyOpen && rows(records, key)}
            </details>
          ) : (
            <section key={key}>
              <h2>
                {label} <small>{records.length}</small>
              </h2>
              {rows(records, key)}
            </section>
          );
        })
      )}
    </section>
  );
}
