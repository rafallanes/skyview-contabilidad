import { SOCIEDADES } from "./sociedades";

/** NIF normalizado: mayúsculas, sin espacios, guiones ni prefijo de país ES. */
export function normalizarNif(nif: string | null | undefined): string | null {
  if (!nif) return null;
  let n = nif.toUpperCase().replace(/[\s.\-]/g, "");
  if (/^ES[0-9A-Z]{9}$/.test(n)) n = n.slice(2);
  return n || null;
}

/** Fecha real en formato AAAA-MM-DD (rechaza "2026-02-30" o cadenas vacías). */
export function esFechaISO(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function sociedadPorNif(nif: string | null | undefined) {
  const n = normalizarNif(nif);
  if (!n) return undefined;
  return SOCIEDADES.find((s) => s.nif === n);
}

/**
 * Para una factura recibida, la sociedad es la del NIF del DESTINATARIO,
 * no la de quien reenvía el correo.
 */
export function sociedadDeRecibida(nifDestinatario: string | null | undefined) {
  return sociedadPorNif(nifDestinatario)?.id;
}

/** Una factura es entre sociedades del grupo si emisor y receptor son ambos nuestros. */
export function esIntragrupo(
  nifEmisor: string | null | undefined,
  nifReceptor: string | null | undefined,
) {
  const a = sociedadPorNif(nifEmisor);
  const b = sociedadPorNif(nifReceptor);
  return a && b && a.id !== b.id ? { emisor: a.id, receptor: b.id } : null;
}

/**
 * Inversión del sujeto pasivo en servicios recibidos: proveedor fuera de España
 * que no repercute IVA español (Workana, Spaceship, etc.).
 */
export function esInversionSujetoPasivo(
  paisProveedor: string,
  cuotaIvaCentimos: number,
) {
  return paisProveedor.toUpperCase() !== "ES" && cuotaIvaCentimos === 0;
}

/** Comprueba que base + IVA − retención ≈ total (tolerancia de 2 céntimos por redondeos). */
export function cuadra(f: {
  base: number;
  cuotaIva: number;
  exenta: number;
  retencion: number;
  total: number;
}) {
  return Math.abs(f.base + f.cuotaIva + f.exenta - f.retencion - f.total) <= 2;
}

export type FacturaNumerada = { id: number; numero: string; fecha: string };

/**
 * Anomalías de numeración en una serie de emitidas: huecos y fechas que no crecen con el número.
 * Agrupa por prefijo (F2026-, R2026-…) y usa la parte numérica final.
 */
export function anomaliasNumeracion(facturas: FacturaNumerada[]) {
  const out: { clave: string; facturaId?: number; detalle: string }[] = [];
  const series = new Map<string, { n: number; f: FacturaNumerada }[]>();
  for (const f of facturas) {
    const m = f.numero.match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const lista = series.get(m[1]) ?? [];
    lista.push({ n: Number(m[2]), f });
    series.set(m[1], lista);
  }
  for (const [prefijo, lista] of series) {
    lista.sort((a, b) => a.n - b.n);
    for (let i = 1; i < lista.length; i++) {
      const prev = lista[i - 1];
      const cur = lista[i];
      if (cur.n === prev.n) {
        out.push({
          clave: `dup:${prefijo}${cur.n}`,
          facturaId: cur.f.id,
          detalle: `El número ${cur.f.numero} está repetido.`,
        });
      } else if (cur.n > prev.n + 1) {
        const desde = prev.n + 1;
        const hasta = cur.n - 1;
        out.push({
          clave: `hueco:${prefijo}${desde}-${hasta}`,
          detalle:
            desde === hasta
              ? `Falta el número ${prefijo}${desde} en la serie.`
              : `Faltan los números ${prefijo}${desde} a ${prefijo}${hasta} en la serie.`,
        });
      }
      if (cur.n !== prev.n && cur.f.fecha < prev.f.fecha) {
        out.push({
          clave: `orden:${cur.f.numero}`,
          facturaId: cur.f.id,
          detalle: `${cur.f.numero} (${cur.f.fecha}) tiene fecha anterior a ${prev.f.numero} (${prev.f.fecha}).`,
        });
      }
    }
  }
  return out;
}
