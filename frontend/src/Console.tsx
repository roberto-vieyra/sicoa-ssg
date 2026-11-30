import { useCallback, useEffect, useRef, useState } from "react";
import { api, download, errorMessage } from "./api";
import type { Config, DocKind, Oficio, Person, User } from "./types";

import { Directory } from "./components/Directory";
import { Icon } from "./components/Icon";

import { Dossier } from "./components/Dossier";
import { Inbox } from "./components/Inbox";
import { initialFilters, type Filters } from "./model/filters";
import { Guard } from "./components/Guard";
import { useGuard } from "./useGuard";
import { FollowUp, type FollowAction } from "./components/FollowUp";

import { Settings } from "./components/Settings";
import { OficioForm } from "./components/OficioForm";
import "./studio.css";

type Panel = "guard" | "directory" | null;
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
  const [settings, setSettings] = useState(false);
  const search = useRef<HTMLInputElement>(null);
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
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<Page>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPanel(null);
        setDetail(null);
        requestAnimationFrame(() => search.current?.focus());
      }
      if (e.key === "Escape") {
        setMenu(false);
        if (document.activeElement === search.current) {
          setFilters((f) => ({ ...f, q: "" }));
          setPage(1);
        }
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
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
    const ids = Object.values(guard.data?.grupos || {})
      .flat()
      .map((r) => r.id);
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
  const count = guard.data?.contador_por_vencer || 0;
  const changeFilters = (f: Filters) => {
    setFilters(f);
    setPage(1);
  };
  return (
    <div className="studio">
      {!detail && (
        <>
          <header className="studio-top">
            <strong className="wordmark">SICOA</strong>
            <nav aria-label="Navegación principal">
              {(
                [
                  [null, "Oficios"],
                  ["guard", "Por vencer"],
                  ["directory", "Directorio"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={label}
                  aria-current={panel === key ? "page" : undefined}
                  onClick={() => navigate(key)}
                >
                  {label}
                  {key === "guard" && count > 0 && (
                    <b className="due-count">{count}</b>
                  )}
                </button>
              ))}
            </nav>
            <label className="command">
              <Icon name="search" />
              <input
                ref={search}
                aria-label="Buscar oficios"
                placeholder="Buscar oficios…"
                value={filters.q}
                onChange={(e) => {
                  setPanel(null);
                  changeFilters({ ...filters, q: e.target.value });
                }}
              />
              <kbd>Ctrl K</kbd>
            </label>
            {dispatcher && (
              <button
                className="primary"
                onClick={() =>
                  act(async () => {
                    const n = await api<{
                      disponible: boolean;
                      folio_ssg: string;
                    }>("/oficios/next-folio");
                    if (!n.disponible)
                      throw Error("Se agotó el rango de folios.");
                    setCapture({ next: n.folio_ssg });
                  })
                }
              >
                + Nuevo oficio
              </button>
            )}
            <div className="menu-wrap">
              <button
                aria-label="Más opciones"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                ···
              </button>
              {menu && (
                <div className="popover">
                  {dispatcher && (
                    <button
                      onClick={() => {
                        setMenu(false);
                        importInput.current?.click();
                      }}
                    >
                      Importar Excel
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setMenu(false);
                      void act(() =>
                        download(
                          "/oficios/export-excel",
                          "correspondencia.xlsx",
                        ),
                      );
                    }}
                  >
                    Exportar Excel
                  </button>
                  {user.role === "Administrador" && (
                    <button
                      onClick={() => {
                        setMenu(false);
                        setSettings(true);
                      }}
                    >
                      Días inhábiles y ajustes
                    </button>
                  )}
                  <button onClick={onLogout}>Cerrar sesión</button>
                </div>
              )}
            </div>
          </header>
          <main className="studio-main">
            {panel === null && (
              <Inbox
                filters={filters}
                setFilters={changeFilters}
                config={config}
                items={list.items}
                total={list.total}
                page={page}
                setPage={setPage}
                loading={loading}
                dispatcher={dispatcher}
                open={(r) =>
                  setDetail({ record: r, kind: "entrada", tab: "documento" })
                }
              />
            )}
            {panel === "directory" && (
              <Directory
                people={people}
                editable={dispatcher}
                areas={config?.areas || []}
                onSaved={() => Promise.all([refreshPeople(), refreshConfig()])}
              />
            )}
            {panel === "guard" && (
              <Guard
                data={guard.data}
                user={user}
                onOpen={(id) => openAlert(id, "documento")}
                onUpdate={reload}
              />
            )}
          </main>
        </>
      )}
      {(error || guard.error) && (
        <div className="error-box notice-toast" role="alert">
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
      {settings && (
        <Settings
          onClose={() => setSettings(false)}
          onChange={() => {
            void act(refreshConfig);
            reload();
          }}
        />
      )}
      {detail && config && (
        <Dossier
          key={detail.record.id}
          record={detail.record}
          user={user}
          config={config}
          people={people}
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
