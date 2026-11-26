import { useCallback, useEffect, useRef, useState } from "react";
import { api, download, errorMessage } from "./api";
import type { Audit, Config, DocKind, Oficio, Person, User } from "./types";
import logo from "./assets/sello-ssg.png";
import { Directory } from "./components/Directory";
import { Icon } from "./components/Icon";
import { Modal } from "./components/Modal";
import { Dossier, History } from "./components/Dossier";
import { Inbox } from "./components/Inbox";
import { initialFilters, type Filters } from "./model/filters";
import { Guard } from "./components/Guard";
import { useGuard } from "./useGuard";
import { FollowUp, type FollowAction } from "./components/FollowUp";
import { Reports } from "./components/Reports";
import { Settings } from "./components/Settings";
import { OficioForm } from "./components/OficioForm";
import { dateLabel } from "./utils/labels";
import "./console.css";

type Panel = "guard" | "reports" | "directory" | "settings" | "audit" | null;
type Case = {
  record: Oficio;
  kind: DocKind;
  tab: "datos" | "documento" | "atencion";
  sequence?: number[];
};
type Page = { items: Oficio[]; total: number };
const pages = (filters: Filters, page: number) =>
  "/oficios?" +
  new URLSearchParams(
    Object.entries({ ...filters, page: String(page), page_size: "50" }).filter(
      ([, value]) => value !== "",
    ),
  ).toString();

export function Console({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const [compact, setCompact] = useState(
    () => localStorage.getItem("sicoa-sidebar") === "compact",
  );
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [detail, setDetail] = useState<Case | null>(null);
  const [follow, setFollow] = useState<FollowAction | null>(null);
  const [capture, setCapture] = useState<{
    next: string;
    record?: Oficio;
  } | null>(null);
  const [initialConfig, setConfig] = useState<Config | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [marked, setMarked] = useState<number[]>([]);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<Page>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const dispatcher =
    user.role === "Administrador" || user.role === "Oficialia_Despachador";
  const guard = useGuard(user, revision, panel === "guard");
  const config =
    initialConfig && guard.data
      ? { ...initialConfig, today: guard.data.fecha_referencia }
      : initialConfig;
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  const refreshPeople = useCallback(
    () => api<Person[]>("/funcionarios").then(setPeople),
    [],
  );
  const refreshConfig = useCallback(
    () => api<Config>("/config").then(setConfig),
    [],
  );
  useEffect(() => {
    Promise.all([refreshPeople(), refreshConfig()]).catch((e) =>
      setError(errorMessage(e)),
    );
  }, [refreshPeople, refreshConfig]);
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(
      () => {
        setLoading(true);
        api<Page>(pages(filters, page), { signal: c.signal })
          .then((result) => {
            setList(result);
            if (page > 1 && !result.items.length)
              setPage(Math.max(1, Math.ceil(result.total / 50)));
          })
          .catch((e) => {
            if (!c.signal.aborted) setError(errorMessage(e));
          })
          .finally(() => {
            if (!c.signal.aborted) setLoading(false);
          });
      },
      filters.q ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [filters, page, revision]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5500);
    return () => clearTimeout(timer);
  }, [notice]);
  async function act(work: () => Promise<unknown>) {
    setError("");
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function navigate(p: Panel) {
    setMenu(false);
    setPanel(p);
    if (p === "audit")
      void act(async () => setAudit(await api<Audit[]>("/audit-logs")));
    if (!p) {
      setFilters(initialFilters);
      setPage(1);
    }
  }
  async function openById(
    id: number,
    kind: DocKind,
    tab: Case["tab"],
    ids?: number[],
  ) {
    const ticket = ++sequence.current;
    const record = await api<Oficio>("/oficios/" + id);
    if (ticket === sequence.current)
      setDetail({ record, kind, tab, sequence: ids });
  }
  function openAlert(
    id: number,
    view: "documento" | "atencion",
    receipt = false,
  ) {
    const ids = [
      ...new Set(
        [
          ...(guard.data?.alertas_activas || []),
          ...(guard.data?.brechas || []),
        ].map((r) => r.id),
      ),
    ];
    void act(() =>
      openById(
        id,
        receipt ? "acuse" : "entrada",
        view,
        ids.includes(id) ? ids : undefined,
      ),
    );
    guard.clearTurn();
  }
  function saved(record: Oficio) {
    setDetail((current) =>
      current?.record.id === record.id ? { ...current, record } : current,
    );
    setCapture(null);
    setFollow(null);
    setNotice(record.folio_ssg + " guardado · V" + record.version);
    reload();
  }
  const position = detail
    ? (detail.sequence || list.items.map((r) => r.id)).indexOf(detail.record.id)
    : -1;
  function move(offset: number) {
    if (!detail || position < 0) return;
    const ids = detail.sequence || list.items.map((r) => r.id);
    const next = ids[position + offset];
    if (next) {
      void act(() => openById(next, detail.kind, detail.tab, detail.sequence));
      return;
    }
    const target = page + offset;
    void act(async () => {
      const other = await api<Page>(pages(filters, target));
      const item = offset < 0 ? other.items.at(-1) : other.items[0];
      if (item) {
        setPage(target);
        await openById(item.id, detail.kind, detail.tab);
      }
    });
  }
  function mark(id: number) {
    if (marked.includes(id)) setMarked(marked.filter((x) => x !== id));
    else if (marked.length < 10) setMarked([...marked, id]);
    else setNotice("Cada hoja de entrega admite hasta 10 oficios.");
  }
  async function importBook(file?: File) {
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    await act(async () => {
      const result = await api<{ importados: number; correcciones: string[] }>(
        "/oficios/import-excel",
        { method: "POST", body: data },
      );
      setNotice(
        result.importados +
          " oficios incorporados · " +
          result.correcciones.length +
          " filas corregidas en el libro.",
      );
      reload();
      await refreshPeople();
    });
  }
  const nav: [Panel, string, string][] = [
    [null, "inbox", "Correspondencia"],
    ["directory", "users", "Directorio"],
    ["reports", "file", "Reportes y entrega"],
  ];
  if (user.role === "Administrador" || user.role === "Auditor")
    nav.push(["audit", "history", "Bitácora"]);
  if (user.role === "Administrador")
    nav.push(["settings", "settings", "Configuración"]);
  const navButtons = nav.map(([key, icon, label]) => (
    <button
      key={label}
      className={panel === key ? "active" : ""}
      title={label}
      aria-label={label}
      aria-current={panel === key ? "page" : undefined}
      onClick={() => navigate(key)}
    >
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  ));
  return (
    <div className={"doc-console" + (compact ? " nav-compact" : "")}>
      <aside className="doc-sidebar">
        <div className="brand">
          <img src={logo} alt="Emblema SSG" />
          <div>
            <strong>
              SICOA<span>—SSG</span>
            </strong>
            <small>Servicios Generales</small>
          </div>
        </div>
        <nav aria-label="Navegación principal">{navButtons}</nav>
        <button
          className="collapse-nav"
          aria-label={
            compact ? "Expandir barra lateral" : "Contraer barra lateral"
          }
          title={compact ? "Expandir barra lateral" : "Contraer barra lateral"}
          onClick={() => {
            setCompact(!compact);
            localStorage.setItem(
              "sicoa-sidebar",
              compact ? "expanded" : "compact",
            );
          }}
        >
          <Icon name="panel" />
          <span>Contraer menú</span>
        </button>
      </aside>
      <div className="doc-shell">
        <header className="doc-topbar">
          <button
            className="icon-button mobile-nav"
            onClick={() => setMenu(true)}
            aria-label="Abrir menú de operación"
          >
            <Icon name="menu" />
          </button>
          <span className="crumb">
            <Icon name="inbox" />
            Mesa de control <i>/</i> <b>Correspondencia</b>
          </span>
          <div className="top-tools">
            <time className="mono top-date">
              {dateLabel(config?.today || null)}
            </time>
            <button
              className="guard-button"
              aria-label={
                "Guardia del día, " +
                (guard.data?.total_urgentes_campana ?? 0) +
                " alertas urgentes"
              }
              onClick={() => setPanel("guard")}
            >
              <Icon name="bell" />
              <span>Guardia del día</span>
              <b className="mono">
                {guard.data?.total_urgentes_campana ?? "–"}
              </b>
            </button>
            <span className="user-stamp" title={user.display_name}>
              {user.username.slice(0, 2).toUpperCase()}
            </span>
            <span className="top-user">
              {user.username}
              <small>{user.role.replaceAll("_", " ")}</small>
            </span>
            <button
              className="icon-button"
              aria-label="Cerrar sesión"
              onClick={onLogout}
            >
              <Icon name="exit" />
            </button>
          </div>
        </header>
        {(error || guard.error) && (
          <div className="error-box" role="alert">
            {error || guard.error}
            <button
              onClick={() => {
                setError("");
                reload();
              }}
            >
              Actualizar
            </button>
          </div>
        )}
        <Inbox
          filters={filters}
          setFilters={(f) => {
            setFilters(f);
            setPage(1);
          }}
          metrics={guard.data}
          config={config}
          items={list.items}
          total={list.total}
          page={page}
          setPage={setPage}
          loading={loading}
          dispatcher={dispatcher}
          marked={marked}
          mark={mark}
          open={(r, kind, doc) => {
            setDetail({ record: r, kind, tab: doc ? "documento" : "datos" });
          }}
          reports={() => setPanel("reports")}
          importBook={() => importInput.current?.click()}
          exportBook={() =>
            act(() => download("/oficios/export-excel", "correspondencia.xlsx"))
          }
          create={() =>
            act(async () => {
              const n = await api<{ disponible: boolean; folio_ssg: string }>(
                "/oficios/next-folio",
              );
              if (!n.disponible) throw Error("Se agotó el rango de folios.");
              setCapture({ next: n.folio_ssg });
            })
          }
        />
      </div>
      <input
        hidden
        type="file"
        accept=".xlsx"
        aria-label="Importar correspondencia"
        ref={importInput}
        onChange={(e) => {
          void importBook(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {menu && (
        <Modal title="Menú de operación" onClose={() => setMenu(false)}>
          <nav className="mobile-links">{navButtons}</nav>
        </Modal>
      )}
      {panel === "directory" && (
        <Directory
          people={people}
          editable={dispatcher}
          onSaved={refreshPeople}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "audit" && (
        <Modal
          title="Bitácora de operaciones"
          wide
          onClose={() => setPanel(null)}
        >
          <div className="modal-content">
            <History entries={audit} />
          </div>
        </Modal>
      )}
      {panel === "reports" && (
        <Reports ids={marked} onClose={() => setPanel(null)} />
      )}
      {panel === "settings" && (
        <Settings
          onClose={() => setPanel(null)}
          onChange={() => {
            void act(refreshConfig);
            reload();
          }}
        />
      )}
      {panel === "guard" && (
        <Guard
          data={guard.data}
          user={user}
          onClose={() => setPanel(null)}
          onOpen={openAlert}
          onFollow={setFollow}
          onUpdate={reload}
        />
      )}
      {detail && config && (
        <Dossier
          key={detail.record.id}
          record={detail.record}
          user={user}
          config={config}
          initialDoc={detail.kind}
          initialTab={detail.tab}
          onSaved={saved}
          onEdit={() =>
            setCapture({ next: detail.record.folio_ssg, record: detail.record })
          }
          onFollow={setFollow}
          previous={
            position > 0 || (!detail.sequence && position === 0 && page > 1)
          }
          next={
            position >= 0 &&
            (position < (detail.sequence || list.items).length - 1 ||
              (!detail.sequence && page * 50 < list.total))
          }
          onMove={move}
          onClose={() => {
            sequence.current++;
            setDetail(null);
          }}
        />
      )}
      {capture && config && (
        <OficioForm
          config={config}
          people={people}
          nextFolio={capture.next}
          record={capture.record}
          onClose={() => setCapture(null)}
          onSaved={(r) => {
            saved(r);
            if (!capture.record) {
              setFilters(initialFilters);
              setPage(1);
              setDetail({ record: r, kind: "entrada", tab: "datos" });
            }
          }}
        />
      )}
      {follow && config && (
        <FollowUp
          config={config}
          action={follow}
          onSaved={saved}
          onClose={() => setFollow(null)}
        />
      )}
      {guard.turn && (
        <aside className="turn-toast" role="status">
          <strong>Nuevo turno prioritario · {guard.turn.folio_ssg}</strong>
          <span>
            {guard.turn.area} · {guard.turn.numero_oficio}
          </span>
          <button onClick={() => openAlert(guard.turn!.id, "documento")}>
            Abrir expediente
          </button>
          <button aria-label="Cerrar aviso de turno" onClick={guard.clearTurn}>
            ×
          </button>
        </aside>
      )}
      {notice && !guard.turn && (
        <div role="status" className="notice-toast">
          {notice}
        </div>
      )}
    </div>
  );
}
