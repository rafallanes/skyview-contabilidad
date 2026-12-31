/** Utilidades de importes. Todo se guarda en céntimos. */

export function aCentimos(valor: number | string | null | undefined): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") return Math.round(valor * 100);
  // Admite "1.234,56", "1234,56", "1234.56" y "-537,74 €"
  let s = valor.replace(/[€\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  if (Number.isNaN(n)) throw new Error(`Importe no válido: ${valor}`);
  return Math.round(n * 100);
}

const fmt = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  useGrouping: "always",
});

export function euros(centimos: number): string {
  return fmt.format(centimos / 100);
}

export function trimestre(fechaISO: string): 1 | 2 | 3 | 4 {
  const mes = Number(fechaISO.slice(5, 7));
  return (Math.floor((mes - 1) / 3) + 1) as 1 | 2 | 3 | 4;
}

/** "25/12/2026" o "2026-12-25" → "2026-12-25" */
export function fechaISO(valor: string): string {
  const v = valor.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) throw new Error(`Fecha no válida: ${valor}`);
  return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}
