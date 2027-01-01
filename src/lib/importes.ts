/** Utilidades de importes. Todo se guarda en céntimos. */

export function aCentimos(valor: number | string | null | undefined): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") return Math.round(valor * 100);
  // Admite "1.234,56", "1234,56", "1234.56" y "-537,74 €"
  let s = valor.replace(/[€\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  // "1.500" o "12.345.678" sin decimales: los puntos son de miles, no decimales.
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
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

const fmtFechaHora = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Madrid",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

/** "2026-12-31 23:30" en hora de Madrid (el servidor trabaja en UTC). */
export function fechaHora(d: Date | null | undefined): string {
  return d ? fmtFechaHora.format(d) : "";
}

/** Año y mes (1-12) de hoy en Madrid, no en la hora UTC del servidor. */
export function hoyMadrid(hoy = new Date()): { anio: number; mes: number } {
  const [anio, mes] = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Madrid",
    year: "numeric",
    month: "2-digit",
  })
    .format(hoy)
    .split("-")
    .map(Number);
  return { anio, mes };
}
