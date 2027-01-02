import Link from "next/link";

/** Dirección que no existe: en castellano y con salida, en vez de la pantalla genérica en inglés. */
export default function NoEncontrada() {
  return (
    <div className="mx-auto mt-16 max-w-xl">
      <p className="sv-eyebrow mb-2">Error 404</p>
      <h1 className="sv-h1 mb-3">Esta página no existe.</h1>
      <p className="mb-6 text-fg-secondary">
        Puede que el enlace esté mal copiado o que la página se haya movido.
      </p>
      <Link href="/" className="sv-btn sv-btn-primary">
        Volver al inicio →
      </Link>
    </div>
  );
}
