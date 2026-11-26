import { useEffect, useState, type FormEvent } from "react";
import { api, clearSession, errorMessage, hasSession, login } from "./api";
import type { User } from "./types";
import logo from "./assets/sello-ssg.png";
import { Icon } from "./components/Icon";
import { Console } from "./Console";
function LoginScreen({ onLogin }: { onLogin: (user: User) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      onLogin(
        await login(String(data.get("username")), String(data.get("password"))),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page">
      <section className="login-intro">
        <div className="brand">
          <img src={logo} alt="Emblema SSG" />
          <div>
            <strong>
              SICOA<span>—SSG</span>
            </strong>
            <small>SERVICIOS GENERALES</small>
          </div>
        </div>
        <div className="login-message">
          <div className="login-title">
            Control de oficios,
            <br />
            <em>turnos y alertas</em>
          </div>
          <div className="login-flow">
            <span>
              <Icon name="inbox" />
              Recepción
            </span>
            <i />
            <span>
              <Icon name="clock" />
              Seguimiento
            </span>
            <i />
            <span>
              <Icon name="check" />
              Atención
            </span>
          </div>
        </div>
        <p className="login-footer">
          SUBDIRECCIÓN DE SERVICIOS GENERALES{" "}
          <span className="mono">/ 2026</span>
        </p>
      </section>
      <section className="login-form-panel">
        <form onSubmit={submit}>
          <span className="login-symbol">
            <Icon name="shield" size={28} />
          </span>
          <span className="eyebrow">ACCESO AL SISTEMA</span>
          <h1>Bienvenido a SICOA-SSG</h1>
          <p className="muted">Ingresa con tu cuenta de operación.</p>
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <label>
            Usuario
            <input
              name="username"
              autoComplete="username"
              autoFocus
              required
              placeholder="Tu usuario"
            />
          </label>
          <label>
            Contraseña
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="Tu contraseña"
            />
          </label>
          <button className="button primary" disabled={busy}>
            {busy ? "Validando acceso…" : "Iniciar sesión"}
            <Icon name="arrow" />
          </button>
          <p className="login-note">
            El acceso y las operaciones se limitan al rol de tu cuenta.
          </p>
        </form>
      </section>
    </main>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(hasSession());
  useEffect(() => {
    const expired = () => {
      setUser(null);
      setChecking(false);
    };
    window.addEventListener("sicoa-session-expired", expired);
    if (hasSession())
      api<User>("/auth/me")
        .then(setUser)
        .catch(() => clearSession())
        .finally(() => setChecking(false));
    return () => window.removeEventListener("sicoa-session-expired", expired);
  }, []);
  if (checking)
    return (
      <main className="loading-screen" role="status">
        Verificando sesión…
      </main>
    );
  return user ? (
    <Console
      user={user}
      onLogout={() => {
        clearSession();
        setUser(null);
      }}
    />
  ) : (
    <LoginScreen onLogin={setUser} />
  );
}
