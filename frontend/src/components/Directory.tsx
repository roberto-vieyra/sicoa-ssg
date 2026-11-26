import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { Person } from "../types";
import { Modal } from "./Modal";
export function Directory({
  people,
  editable,
  onClose,
  onSaved,
}: {
  people: Person[];
  editable: boolean;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [search, setSearch] = useState("");
  const [person, setPerson] = useState<Person | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const body = {
      nombre_mostrar: form.get("nombre_mostrar"),
      cargo: form.get("cargo"),
      dependencia_unidad: form.get("dependencia_unidad"),
      prefijo_oficio_frecuente: form.get("prefijo_oficio_frecuente"),
      ...(person ? { version: person.version } : {}),
    };
    try {
      const result = await api<Person>(
        person ? `/funcionarios/${person.id}` : "/funcionarios",
        { method: person ? "PATCH" : "POST", body: JSON.stringify(body) },
      );
      setPerson(result);
      setSaved("Directorio actualizado.");
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Directorio institucional" onClose={onClose} wide>
      <div className="modal-content directory-grid">
        <div>
          <label>
            Buscar funcionario
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <div className="people-list">
            {people
              .filter((p) =>
                p.nombre_mostrar
                  .toLocaleLowerCase()
                  .includes(search.toLocaleLowerCase()),
              )
              .map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setPerson(item);
                    setError("");
                    setSaved("");
                  }}
                  aria-pressed={person?.id === item.id}
                >
                  <strong>{item.nombre_mostrar}</strong>
                  <small>{item.cargo}</small>
                </button>
              ))}
          </div>
        </div>
        <form
          key={`${person?.id || "new"}-${person?.version || 0}`}
          onSubmit={submit}
        >
          {editable && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setPerson(null);
                setSaved("");
              }}
            >
              + Nuevo funcionario
            </button>
          )}
          {error && (
            <div role="alert" className="error-box">
              {error}
            </div>
          )}
          {saved && <p role="status">{saved}</p>}
          <label>
            Nombre
            <input
              name="nombre_mostrar"
              required
              defaultValue={person?.nombre_mostrar || ""}
              readOnly={!editable}
            />
          </label>
          <label>
            Cargo
            <input
              name="cargo"
              defaultValue={person?.cargo || ""}
              readOnly={!editable}
            />
          </label>
          <label>
            Dependencia / unidad
            <input
              name="dependencia_unidad"
              defaultValue={person?.dependencia_unidad || ""}
              readOnly={!editable}
            />
          </label>
          <label>
            Prefijo frecuente de oficio
            <input
              className="mono"
              name="prefijo_oficio_frecuente"
              defaultValue={person?.prefijo_oficio_frecuente || ""}
              readOnly={!editable}
            />
          </label>
          {person && <p className="mono muted">Versión {person.version}</p>}
          {editable && (
            <button className="button primary" disabled={busy}>
              {busy ? "Guardando…" : "Guardar funcionario"}
            </button>
          )}
        </form>
      </div>
    </Modal>
  );
}
