import { useState } from "react";
import type { Config, Oficio } from "../types";
import type { Filters } from "../model/filters";
import { Highlight } from "./Highlight";
import { Icon } from "./Icon";
import { formatReadableText, assigned, status } from "../utils/editorial";
type Props = {
  filters: Filters;
  setFilters: (f: Filters) => void;
  config: Config | null;
  items: Oficio[];
  total: number;
  page: number;
  setPage: (p: number) => void;
  loading: boolean;
  dispatcher: boolean;
  open: (r: Oficio) => void;
};
export function Inbox({
  filters: f,
  setFilters,
  config,
  items,
  total,
  page,
  setPage,
  loading,
  dispatcher,
  open,
}: Props) {
  const [show, setShow] = useState(false);
  const set = (k: keyof Filters, v: string) => setFilters({ ...f, [k]: v });
  const tabs = [
    ["Por atender", "por_atender", ""],
    ["Urgentes", "", "urgentes"],
    ["Todos", "", ""],
    ["Informativos CC", "informativos_cc", ""],
  ];
  const fields = [
    ["area", "Área"],
    ["doc_status", "PDF"],
    ["fecha_desde", "Desde"],
    ["fecha_hasta", "Hasta"],
  ] as const;
  return (
    <section className="inbox-screen">
      <div className="page-title">
        <h1>Oficios</h1>
        <span>Correspondencia</span>
      </div>
      <div className="inbox-controls">
        <div className="text-tabs">
          {tabs.map(([label, estado, semaforo]) => (
            <button
              key={label}
              aria-pressed={f.estado === estado && f.semaforo === semaforo}
              onClick={() => setFilters({ ...f, estado, semaforo })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="list-tools">
          <select
            aria-label="Orden"
            value={f.sort_by}
            onChange={(e) => set("sort_by", e.target.value)}
          >
            <option value="recepcion_desc">Recientes</option>
            <option value="urgencia_asc">Más urgentes</option>
          </select>
          <span className="mono">
            {total ? (page - 1) * 50 + 1 : 0}–{Math.min(total, page * 50)} de{" "}
            {total}
          </span>
          <button
            aria-label="Página anterior"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            ‹
          </button>
          <button
            aria-label="Página siguiente"
            disabled={page * 50 >= total}
            onClick={() => setPage(page + 1)}
          >
            ›
          </button>
          <div className="menu-wrap">
            <button aria-expanded={show} onClick={() => setShow(!show)}>
              <Icon name="filter" size={14} /> Filtros
            </button>
            {show && (
              <div className="popover">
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
                  PDF
                  <select
                    value={f.doc_status}
                    onChange={(e) => set("doc_status", e.target.value)}
                  >
                    <option value="todos">Todos</option>
                    <option value="con_entrada">Con PDF</option>
                    <option value="sin_entrada">Sin PDF</option>
                  </select>
                </label>
                {fields.slice(2).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="date"
                      value={f[key]}
                      onChange={(e) => set(key, e.target.value)}
                    />
                  </label>
                ))}
                <button onClick={() => setShow(false)}>Listo</button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="chips">
        {fields
          .filter(([k]) => f[k] && f[k] !== "todos")
          .map(([k, l]) => (
            <button
              key={k}
              onClick={() => set(k, k === "doc_status" ? "todos" : "")}
            >
              {l} · {f[k]} ×
            </button>
          ))}
      </div>
      <div
        className="mail-list"
        role="region"
        aria-label="Lista de oficios"
        aria-busy={loading}
      >
        {items.map((r) => (
          <article className="mail-row" key={r.id}>
            <button className="row-open" onClick={() => open(r)}>
              <span className="row-folio">
                <i className={"dot " + r.semaforo.codigo} />
                <b>{r.folio_ssg}</b>
              </span>
              <span className="row-body">
                <strong>
                  <Highlight text={formatReadableText(r.asunto)} query={f.q} />
                </strong>
                <small>
                  <span className="mono">{r.numero_oficio}</span> ·{" "}
                  {formatReadableText(r.firmante_nombre, true)} →{" "}
                  {formatReadableText(r.dirigido_nombre, true)}
                </small>
              </span>
              <span className="row-side">
                {assigned(r)}
                <small>{status(r)}</small>
              </span>
            </button>
            {(dispatcher || r.documento_entrada_disponible) && (
              <button
                className={
                  r.documento_entrada_disponible ? "row-file" : "row-add"
                }
                aria-label={
                  (r.documento_entrada_disponible ? "Ver PDF " : "Subir PDF ") +
                  r.folio_ssg
                }
                onClick={() => open(r)}
              >
                {r.documento_entrada_disponible ? (
                  <Icon name="file" />
                ) : (
                  "+ PDF"
                )}
              </button>
            )}
          </article>
        ))}
        {!items.length && (
          <p className="empty">
            {loading ? "Cargando oficios…" : "Sin oficios para esta selección."}
          </p>
        )}
      </div>
    </section>
  );
}
