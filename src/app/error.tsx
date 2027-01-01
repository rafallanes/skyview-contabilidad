"use client";

/** Error al cargar una página: mensaje en castellano y opción de reintentar, en vez de la pantalla genérica. */
export default function ErrorPagina({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-xl">
      <p className="sv-eyebrow mb-2">Error</p>
      <h1 className="sv-h1 mb-3">No se ha podido cargar la página.</h1>
      <p className="mb-6 text-fg-secondary">
        Suele ser un fallo momentáneo de la base de datos o de Google. Lo que ya
        estaba guardado no se ha perdido.
        {error.digest && (
          <span className="sv-num block mt-2">Código: {error.digest}</span>
        )}
      </p>
      <button className="sv-btn sv-btn-primary" onClick={reset}>
        Reintentar →
      </button>
    </div>
  );
}
