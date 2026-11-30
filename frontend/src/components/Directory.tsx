import { useState, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { Area, Person } from "../types";
import { formatReadableText } from "../utils/editorial";
export function Directory({
  people,
  editable,
  areas,
  onSaved,
}: {
  people: Person[];
  editable: boolean;
  areas: Area[];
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
      correo_electronico: form.get("correo_electronico") || null,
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
    <section className="scroll-page directory">
      <div className="page-title">
        <h1>Directorio</h1>
      </div>
      <h2>Áreas y correos de notificación</h2>
      <div className="area-cards">
        {areas.map((a) => (
          <details key={a.clave}>
            <summary>
              <strong>{a.clave}</strong>
              <small>{a.correo_principal || "Sin correo registrado"}</small>
            </summary>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                try {
                  await api("/areas/" + a.clave, {
                    method: "PATCH",
                    body: JSON.stringify({
                      correo_principal: f.get("to") || null,
                      correos_cc: f.get("cc") || null,
                      titular_nombre: f.get("titular"),
                      analistas_sugeridos_json: String(f.get("analistas"))
                        .split(";")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    }),
                  });
                  await onSaved();
                  setError("");
                  setSaved("Área " + a.clave + " actualizada.");
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <fieldset disabled={!editable || busy}>
                <label>
                  Correo principal (Para)
                  <input
                    name="to"
                    type="email"
                    defaultValue={a.correo_principal || ""}
                  />
                </label>
                <label>
                  Correos en copia (CC)
                  <input name="cc" defaultValue={a.correos_cc || ""} />
                </label>
                <label>
                  Titular
                  <input name="titular" defaultValue={a.titular_nombre} />
                </label>
                <label>
                  Analistas (separados por punto y coma)
                  <input
                    name="analistas"
                    defaultValue={a.analistas_sugeridos_json.join("; ")}
                  />
                </label>
                {editable && <button>Guardar área</button>}
              </fieldset>
            </form>
          </details>
        ))}
      </div>
      <h2>Funcionarios</h2>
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
                  <b className="initials">
                    {item.nombre_mostrar
                      .split(" ")
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")}
                  </b>
                  <strong>
                    {formatReadableText(item.nombre_mostrar, true)}
                  </strong>
                  <small>
                    {formatReadableText(item.cargo)} ·{" "}
                    {item.prefijo_oficio_frecuente} {item.correo_electronico}
                  </small>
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
          <label>
            Correo electrónico
            <input
              type="email"
              name="correo_electronico"
              defaultValue={person?.correo_electronico || ""}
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
    </section>
  );
}
