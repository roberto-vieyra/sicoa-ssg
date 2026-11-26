import { useEffect, useRef, useState } from "react";
import { errorMessage, fetchPdf } from "../api";
import { Icon } from "./Icon";

export function FileDrop({
  onFile,
  label,
  suggested,
  compact = false,
  busy = false,
}: {
  onFile: (file: File) => void;
  label: string;
  suggested?: string | null;
  compact?: boolean;
  busy?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  function choose(file?: File) {
    if (!file || busy) return;
    if (
      (!file.name.toLowerCase().endsWith(".pdf") &&
        file.type !== "application/pdf") ||
      file.size > 20 * 1024 * 1024 ||
      !file.size
    ) {
      setError("Seleccione un PDF de hasta 20 MB con contenido.");
      return;
    }
    setError("");
    onFile(file);
  }
  return (
    <div
      className={[
        "file-drop",
        compact ? "compact" : "",
        over ? "over" : "",
      ].join(" ")}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        choose(e.dataTransfer.files[0]);
      }}
    >
      <span className="upload-glyph">
        <Icon name="upload" size={24} />
      </span>
      <div>
        <strong>{label}</strong>
        {suggested && (
          <p className="file-reference">Referencia · {suggested}</p>
        )}
        <p>Arrastre un PDF aquí o seleccione el archivo. Hasta 20 MB.</p>
      </div>
      <input
        ref={input}
        type="file"
        accept=".pdf,application/pdf"
        aria-label={label}
        hidden
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => input.current?.click()}
      >
        {busy ? "Subiendo…" : "Seleccionar PDF"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function PdfView({
  path,
  file,
  name,
  onReplace,
}: {
  path?: string;
  file?: File;
  name: string;
  onReplace?: (file: File) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const source = file || path;
  const [loaded, setLoaded] = useState<{
    source?: File | string;
    url: string;
  }>();
  const url = loaded?.source === source ? loaded?.url : undefined;
  const [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const replacement = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    let objectUrl = "";
    const load = async () => {
      const blob = file
        ? file.slice(0, file.size, "application/pdf")
        : await fetchPdf(path!, abort.signal);
      if (abort.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setLoaded({ source: file || path, url: objectUrl });
    };
    load().catch((err) => {
      if (!abort.signal.aborted) setError(errorMessage(err));
    });
    return () => {
      abort.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path, file, attempt]);
  return (
    <div className="pdf-view">
      <div className="pdf-toolbar">
        <span className="pdf-filename" title={name}>
          <Icon name="file" />
          {name}
        </span>
        {url && (
          <div className="pdf-actions">
            <a href={url} target="_blank" rel="noopener noreferrer">
              Abrir en pestaña
            </a>
            <button
              type="button"
              onClick={() => {
                try {
                  frame.current?.contentWindow?.focus();
                  frame.current?.contentWindow?.print();
                } catch {
                  setError(
                    "Abra el PDF en una pestaña para imprimirlo con los controles del navegador.",
                  );
                }
              }}
            >
              Imprimir
            </button>
            <a href={url} download={name}>
              Descargar
            </a>
          </div>
        )}
        {onReplace && (
          <>
            <button type="button" onClick={() => replacement.current?.click()}>
              Reemplazar PDF
            </button>
            <input
              hidden
              ref={replacement}
              aria-label="Reemplazar PDF"
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onReplace(f);
                e.target.value = "";
              }}
            />
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="error-box">
          {error}{" "}
          {!url && (
            <button
              type="button"
              onClick={() => {
                setError("");
                setAttempt((v) => v + 1);
              }}
            >
              Reintentar
            </button>
          )}
        </div>
      )}
      {url ? (
        <iframe
          ref={frame}
          title="Previsualización PDF"
          src={`${url}#navpanes=0&view=FitH`}
        />
      ) : (
        !error && (
          <p className="pdf-wait" role="status">
            Cargando documento…
          </p>
        )
      )}
    </div>
  );
}
