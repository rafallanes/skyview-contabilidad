import { euros } from "@/lib/importes";
import { SOCIEDADES } from "@/lib/sociedades";

export function Importe({
  c,
  className = "",
}: {
  c: number;
  className?: string;
}) {
  return (
    <span className={`sv-num whitespace-nowrap ${className}`}>{euros(c)}</span>
  );
}

export function Cabecera({
  eyebrow,
  titulo,
  children,
}: {
  eyebrow: string;
  titulo: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div>
        <p className="sv-eyebrow mb-2">{eyebrow}</p>
        <h1 className="sv-h1">{titulo}</h1>
      </div>
      {children}
    </header>
  );
}

export function SelectorSociedad({
  name = "soc",
  value,
  todas = true,
}: {
  name?: string;
  value?: string;
  todas?: boolean;
}) {
  return (
    <select
      name={name}
      defaultValue={value ?? ""}
      className="sv-input"
      aria-label="Sociedad"
    >
      {todas && <option value="">Todas las sociedades</option>}
      {SOCIEDADES.map((s) => (
        <option key={s.id} value={s.id}>
          {s.nombre}
        </option>
      ))}
    </select>
  );
}

export const nombreSociedad = (id: string) =>
  SOCIEDADES.find((s) => s.id === id)?.nombre ?? id;

/** Aviso cuando una consulta llega al tope de filas: mejor decirlo que enseñar totales incompletos. */
export function AvisoTope({ n, tope }: { n: number; tope: number }) {
  if (n < tope) return null;
  return (
    <p role="alert" className="mb-4 border-l-2 border-onyx pl-3">
      Se muestran solo las primeras {tope.toLocaleString("es-ES")} facturas: los
      totales están incompletos. Filtra por sociedad o trimestre.
    </p>
  );
}

export function Vacio({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md border border-graphite-40 bg-graphite-10 p-6 text-fg-secondary">
      {children}
    </p>
  );
}
