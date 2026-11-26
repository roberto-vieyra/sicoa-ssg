import { useState } from "react";
import { download, errorMessage } from "../api";
import { Modal } from "./Modal";
import { PdfView } from "./Documents";
import { Icon } from "./Icon";

export function Reports({
  ids,
  onClose,
}: {
  ids: number[];
  onClose: () => void;
}) {
  const [view, setView] = useState(-1);
  const [error, setError] = useState("");
  const reports = [
    {
      title: "Semáforo ejecutivo y alertas",
      name: "alertas-ssg.pdf",
      path: "/reportes/alertas-pdf?",
      summary: "Vencimientos, plazos críticos y cumplimiento por área.",
    },
    {
      title: "Hoja de entrega física",
      name: "acuse-entrega.pdf",
      path:
        "/reportes/acuse-entrega-pdf?" +
        (ids.length ? "ids=" + ids.join(",") + "&" : ""),
      summary: ids.length
        ? ids.length + " oficios seleccionados para firma."
        : "Primer lote de hasta diez oficios pendientes.",
    },
  ];
  return (
    <Modal
      title="Reportes y entrega"
      wide
      className={view >= 0 ? "report-preview" : ""}
      onClose={onClose}
    >
      <div className="report-list">
        {reports.map((r, i) => (
          <div key={r.name}>
            <Icon name="file" />
            <section>
              <h3>{r.title}</h3>
              <p>{r.summary}</p>
            </section>
            <button
              className="button secondary"
              aria-label={"Previsualizar PDF · " + r.title}
              onClick={() => setView(i)}
            >
              Previsualizar PDF
            </button>
            <button
              aria-label={"Descargar · " + r.title}
              className="text-button"
              onClick={() =>
                download(r.path + "disposition=attachment", r.name).catch((e) =>
                  setError(errorMessage(e)),
                )
              }
            >
              Descargar
            </button>
          </div>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {view >= 0 && (
        <PdfView
          key={view}
          path={reports[view].path + "disposition=inline"}
          name={reports[view].name}
        />
      )}
    </Modal>
  );
}
