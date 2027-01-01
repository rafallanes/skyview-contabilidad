/** Se ve mientras el servidor prepara la página (algunas consultan Drive y tardan unos segundos). */
export default function Cargando() {
  return (
    <div role="status" aria-live="polite" className="py-16 text-fg-secondary">
      <div className="mb-4 h-1 w-48 overflow-hidden rounded-sm bg-graphite-40">
        <div className="h-full w-1/3 animate-pulse bg-onyx" />
      </div>
      Cargando…
    </div>
  );
}
