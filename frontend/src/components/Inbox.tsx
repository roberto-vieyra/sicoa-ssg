import { useEffect, useRef, useState } from "react";
import type { AlertCounts, Config, DocKind, Oficio } from "../types";
import { Badge } from "./Badge";
import { RiskTag } from "./Dossier";
import { Highlight } from "./Highlight";
import { Icon } from "./Icon";
import { dateLabel } from "../utils/labels";

import { initialFilters, type Filters } from "../model/filters";

const chips: [string, keyof AlertCounts, string][] = [
  ["", "total", "Todos"],
  ["vencidos", "vencidos", "Vencidos"],
  ["criticos_48h", "criticos_48h", "Críticos ≤48h"],
  ["sin_plazo_critico", "sin_plazo_critico", "Sin plazo crítico"],
  ["rezago_silencioso", "rezago_silencioso", "Rezago"],
  ["atendidos", "atendidos", "Atendidos"],
  ["informativos", "informativos", "Informativos"],
];
type Props = {
  filters: Filters;
  setFilters: (f: Filters) => void;
  metrics: AlertCounts | null;
  config: Config | null;
  items: Oficio[];
  total: number;
  page: number;
  setPage: (p: number) => void;
  loading: boolean;
  dispatcher: boolean;
  marked: number[];
  mark: (id: number) => void;
  open: (r: Oficio, kind: DocKind, doc: boolean) => void;
  create: () => void;
  importBook: () => void;
  exportBook: () => void;
  reports: () => void;
};
export function Inbox({
  filters: f,
  setFilters,
  metrics,
  config,
  items,
  total,
  page,
  setPage,
  loading,
  dispatcher,
  marked,
  mark,
  open,
  create,
  importBook,
  exportBook,
  reports,
}: Props) {
  const search = useRef<HTMLInputElement>(null);
  const [dates, setDates] = useState(false);
  const set = (k: keyof Filters, value: string) =>
    setFilters({ ...f, [k]: value });
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  return (
    <main className="inbox-main">
      <div className="inbox-heading">
        <div>
          <div className="context-label">OFICIALÍA DE PARTES</div>
          <h1>Bandeja de correspondencia</h1>
        </div>
        <div className="main-actions">
          {dispatcher && (
            <button
              type="button"
              className="button secondary"
              onClick={importBook}
            >
              <Icon name="upload" />
              Importar
            </button>
          )}
          <button
            type="button"
            className="button secondary"
            onClick={exportBook}
          >
            <Icon name="download" />
            Excel
          </button>
          {dispatcher && (
            <button
              type="button"
              className="button primary"
              onClick={create}
              disabled={!config}
            >
              <Icon name="plus" />
              Nuevo oficio
            </button>
          )}
        </div>
      </div>
      <div className="kpi-strip" aria-label="Indicadores de correspondencia">
        {chips.map(([key, field, label]) => (
          <button
            type="button"
            className={"kpi-pill " + (key || "todos")}
            key={field}
            aria-pressed={f.semaforo === key}
            onClick={() => set("semaforo", f.semaforo === key ? "" : key)}
          >
            <span>{label}</span>
            <b className="mono">{metrics?.[field] ?? "–"}</b>
          </button>
        ))}
      </div>
      <section className="inbox-panel" aria-label="Bandeja de oficios">
        <div className="inbox-controls">
          <label className="instant-search">
            <Icon name="search" />
            <input
              ref={search}
              type="search"
              aria-label="Buscar correspondencia"
              placeholder="Buscar folio, asunto, persona…"
              value={f.q}
              onChange={(e) => set("q", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  set("q", "");
                  search.current?.blur();
                }
              }}
            />
            <kbd>Ctrl K</kbd>
          </label>
          <label>
            Área
            <select
              value={f.area}
              onChange={(e) => set("area", e.target.value)}
            >
              <option value="">Todas</option>
              {config?.areas.map((a) => (
                <option key={a.clave}>{a.clave}</option>
              ))}
            </select>
          </label>
          <label>
            Riesgo
            <select
              value={f.nivel_riesgo}
              onChange={(e) => set("nivel_riesgo", e.target.value)}
            >
              <option value="">Todos</option>
              <option value="CRITICO">Crítico</option>
              <option value="ALTO">Alto</option>
              <option value="ESTANDAR">Estándar</option>
            </select>
          </label>
          <label>
            Documento PDF
            <select
              value={f.doc_status}
              onChange={(e) => set("doc_status", e.target.value)}
            >
              {[
                ["todos", "Todos"],
                ["con_entrada", "Con entrada"],
                ["sin_entrada", "Sin entrada"],
                ["con_acuse", "Con acuse"],
                ["sin_acuse", "Sin acuse"],
              ].map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Naturaleza
            <select
              value={f.naturaleza}
              onChange={(e) => set("naturaleza", e.target.value)}
            >
              <option value="todos">Todas</option>
              <option value="ORIGINAL">Original</option>
              <option value="CC">CC</option>
            </select>
          </label>
          <label>
            Ordenar por
            <select
              value={f.sort_by}
              onChange={(e) => set("sort_by", e.target.value)}
            >
              <option value="consecutivo_desc">Más recientes</option>
              <option value="urgencia_asc">Urgencia</option>
              <option value="recepcion_desc">Recepción</option>
            </select>
          </label>
          <button
            className="icon-button"
            aria-label="Fechas de recepción"
            title="Fechas de recepción"
            aria-expanded={dates}
            onClick={() => setDates((v) => !v)}
          >
            <Icon name="calendar" />
          </button>
          <button
            className="reset-filters"
            onClick={() => {
              setFilters(initialFilters);
              setDates(false);
            }}
          >
            Limpiar filtros
          </button>
        </div>
        {dates && (
          <div className="date-filters">
            <label>
              Recibido desde
              <input
                type="date"
                value={f.fecha_desde}
                max={f.fecha_hasta || undefined}
                onChange={(e) => set("fecha_desde", e.target.value)}
              />
            </label>
            <label>
              Hasta
              <input
                type="date"
                min={f.fecha_desde || undefined}
                value={f.fecha_hasta}
                onChange={(e) => set("fecha_hasta", e.target.value)}
              />
            </label>
          </div>
        )}
        <div
          className="inbox-scroll"
          tabIndex={0}
          role="region"
          aria-label="Oficios recibidos"
        >
          <table className="mail-table" aria-label="Correspondencia">
            <colgroup>
              {[
                "pick",
                "folio",
                "subject",
                "turn",
                "dates",
                "state",
                "files",
              ].map((k) => (
                <col key={k} className={"col-" + k} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {[
                  "Selección",
                  "Folio / No. oficio",
                  "Asunto / Origen",
                  "Turno",
                  "Fechas",
                  "Semáforo",
                  "Documentos",
                ].map((v, i) => (
                  <th key={v} scope="col">
                    {i === 0 ? <span className="visually-hidden">{v}</span> : v}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} onClick={() => open(r, "entrada", false)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={"Marcar " + r.folio_ssg + " para entrega"}
                      checked={marked.includes(r.id)}
                      onChange={() => mark(r.id)}
                    />
                  </td>
                  <td>
                    <div className="folio-line">
                      <button
                        className="folio-link mono"
                        onClick={(e) => {
                          e.stopPropagation();
                          open(r, "entrada", false);
                        }}
                      >
                        {r.folio_ssg}
                      </button>
                      {r.nivel_riesgo !== "ESTANDAR" && (
                        <RiskTag value={r.nivel_riesgo} />
                      )}
                    </div>
                    <span className="table-number mono" title={r.numero_oficio}>
                      <Highlight text={r.numero_oficio} query={f.q} />
                    </span>
                  </td>
                  <td>
                    <div className="subject-lines">
                      <Highlight text={r.asunto} query={f.q} />
                    </div>
                    <small
                      className="origin-line"
                      title={r.firmante_nombre + " → " + r.dirigido_nombre}
                    >
                      <Highlight
                        text={r.firmante_nombre || "Sin firmante"}
                        query={f.q}
                      />{" "}
                      →{" "}
                      <Highlight
                        text={r.dirigido_nombre || "Sin destinatario"}
                        query={f.q}
                      />
                    </small>
                  </td>
                  <td>
                    <span className="turn-chip">{r.area_asignada}</span>
                    <small className="origin-line">
                      <Highlight text={r.responsables_detalle} query={f.q} />
                    </small>
                  </td>
                  <td className="dates-cell">
                    <time className="mono">{dateLabel(r.fecha_recepcion)}</time>
                    <small className="mono">
                      {r.fecha_limite_respuesta
                        ? "Lím. " + dateLabel(r.fecha_limite_respuesta)
                        : "Sin plazo"}
                    </small>
                  </td>
                  <td>
                    <Badge value={r.semaforo} />
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="file-buttons">
                      <button
                        aria-label={
                          (r.documento_entrada_disponible
                            ? "Ver PDF de "
                            : "PDF de entrada de ") + r.folio_ssg
                        }
                        onClick={() => open(r, "entrada", true)}
                      >
                        <Icon
                          size={14}
                          name={r.documento_entrada_disponible ? "eye" : "file"}
                        />
                        {r.documento_entrada_disponible
                          ? "Ver PDF"
                          : dispatcher
                            ? "+ Subir"
                            : "Entrada"}
                      </button>
                      {(r.acuse_respuesta_disponible ||
                        r.estatus_atencion === "ATENDIDO") && (
                        <button onClick={() => open(r, "acuse", true)}>
                          Acuse
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!items.length && (
            <p className="empty-message" role="status">
              {loading
                ? "Cargando correspondencia…"
                : "Ningún oficio coincide con estos filtros."}
            </p>
          )}
        </div>
        <div className="inbox-pagination">
          <span className="mono">
            {total ? (page - 1) * 50 + 1 : 0}–{Math.min(page * 50, total)} de{" "}
            {total}
          </span>
          {marked.length > 0 && (
            <button onClick={reports}>Entrega ({marked.length})</button>
          )}
          <div>
            <button
              aria-label="Página anterior"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              ‹
            </button>
            <span className="mono">
              {page} / {Math.max(1, Math.ceil(total / 50))}
            </span>
            <button
              aria-label="Página siguiente"
              disabled={page * 50 >= total}
              onClick={() => setPage(page + 1)}
            >
              ›
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
