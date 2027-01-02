/** Utilidades de importes. Todo se guarda en céntimos. */

export function aCentimos(valor: number | string | null | undefined): number {
  if (valor === null || valor === undefined || valor === "") return 0;
  if (typeof valor === "number") {
    if (!Number.isFinite(valor) || Math.abs(valor) >= 1e10)
      throw new Error(`Importe no válido: ${valor}`);
    return redondear(valor);
  }
  // Admite "1.234,56", "1234,56", "1234.56" y "-537,74 €"
  let s = valor.replace(/[€\s]/g, "");
  // Con los dos separadores, el último es el decimal: "1.234,56" (español) o "1,234.56" (inglés).
  if (
    s.includes(",") &&
    s.includes(".") &&
    s.lastIndexOf(".") > s.lastIndexOf(",")
  )
    s = s.replace(/,/g, "");
  else if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  // "1.500" o "12.345.678" sin decimales: los puntos son de miles, no decimales.
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  // Solo cifras con signo y decimales: fuera "Infinity", "1e30", "0x10" o un "€" suelto.
  if (!/^[-+]?\d+(\.\d+)?$/.test(s))
    throw new Error(`Importe no válido: ${valor}`);
  const n = Number(s);
  if (Math.abs(n) >= 1e10) throw new Error(`Importe fuera de rango: ${valor}`);
  return redondear(n);
}

/** Euros a céntimos redondeando el medio céntimo hacia fuera (1,005 → 1,01), sin el error del flotante. */
function redondear(euros: number): number {
  const c = Math.round(Math.abs(Number((euros * 100).toFixed(6))));
  return euros < 0 ? -c : c;
}

/** Quita caracteres de control (nulos incluidos, que la base de datos rechaza); respeta saltos de línea y tabuladores. */
export function textoLimpio(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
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
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const es = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const [a, m, d] = iso
    ? [iso[1], iso[2], iso[3]]
    : es
      ? [es[3], es[2], es[1]]
      : [];
  if (!a || !m || !d) throw new Error(`Fecha no válida: ${valor}`);
  // Que exista en el calendario: fuera el 32/13 o el 30 de febrero.
  const f = new Date(Date.UTC(+a, +m - 1, +d));
  if (
    f.getUTCFullYear() !== +a ||
    f.getUTCMonth() !== +m - 1 ||
    f.getUTCDate() !== +d
  )
    throw new Error(`Fecha no válida: ${valor}`);
  return `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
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
