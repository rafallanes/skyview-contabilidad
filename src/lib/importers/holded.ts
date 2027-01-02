import ExcelJS from "exceljs";
import type { NuevaFactura } from "@/db/schema";
import { aCentimos, textoLimpio } from "../importes";
import { cuadra } from "../reglas";
import { SOCIEDADES } from "../sociedades";
import type { Db } from "../repositorio";
import { CAMPOS, importarFilas } from "./emitidas";

/** La app empieza con el ejercicio 2026: lo anterior ya está cerrado con la gestoría. */
export const PRIMER_EJERCICIO = 2026;

/** Columnas del listado «Ingresos» que exporta Holded (Ventas → Facturas → Exportar → Excel). */
const COLUMNAS = [
  "Fecha",
  "Num",
  "Cliente",
  "Subtotal",
  "IVA",
  "Retención",
  "Total",
  "Estado",
];

export type FilaHolded = Record<string, string | number | Date | null>;

/** Lee el Excel de Holded: busca la fila de cabecera (hay un título encima) y devuelve las filas. */
export async function leerHolded(buffer: ArrayBuffer): Promise<FilaHolded[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as never);
  } catch {
    throw new Error("El archivo no es un Excel válido.");
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("El Excel está vacío.");
  let cab: string[] | null = null;
  const filas: FilaHolded[] = [];
  ws.eachRow((row) => {
    const valores = (row.values as unknown[]).slice(1).map((v) => valor(v));
    if (!cab) {
      if (valores[0] === "Fecha" && valores.includes("Num"))
        cab = valores.map((v) => String(v ?? "").trim());
      return;
    }
    if (valores.every((v) => v === null || v === "")) return;
    // Pie del informe («Informe creado automáticamente con Holded…»): no es una factura.
    if (!(valores[0] instanceof Date) && !valores[cab.indexOf("Num")]) return;
    filas.push(Object.fromEntries(cab.map((h, i) => [h, valores[i] ?? null])));
  });
  const faltan = COLUMNAS.filter((c) => !(cab as string[] | null)?.includes(c));
  if (faltan.length)
    throw new Error(
      `No parece el listado de ingresos de Holded: faltan las columnas ${faltan.join(", ")}.`,
    );
  return filas;
}

/** Celdas de exceljs (texto enriquecido, fórmulas) a un valor plano. */
function valor(v: unknown): string | number | Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === "number") return v;
  if (typeof v === "object") {
    const o = v as {
      result?: unknown;
      richText?: { text: string }[];
      text?: string;
    };
    if (o.richText) return o.richText.map((t) => t.text).join("");
    if (o.result !== undefined) return valor(o.result);
    if (o.text !== undefined) return o.text;
  }
  return String(v);
}

/**
 * Holded guarda el día con una hora arrastrada (08:28:32). El Excel lo lleva como fecha local,
 * que exceljs entrega en UTC: basta con el día en UTC.
 */
function dia(v: FilaHolded[string]): string {
  if (v instanceof Date && !Number.isNaN(v.getTime()))
    return v.toISOString().slice(0, 10);
  const m = String(v ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  throw new Error(`Fecha no válida: ${v ?? "vacía"}`);
}

const plano = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** «SKYVIEW IBERIA SL. (SkyView Iberia SL)» → nombre y, si es del grupo, su NIF. */
function cliente(texto: string) {
  const limpio = textoLimpio(texto).trim();
  const m = limpio.match(/^(.*?)\s*\(([^()]*)\)$/);
  const nombre = (m ? m[1] : limpio).trim() || limpio;
  const candidatos = [nombre, m?.[2] ?? ""].map(plano);
  const grupo = SOCIEDADES.find((s) => candidatos.includes(plano(s.nombre)));
  return { nombre, nif: grupo?.nif ?? null };
}

const euros = (v: FilaHolded[string]) =>
  aCentimos(typeof v === "number" ? v : String(v ?? ""));

/** Fila del Excel → factura emitida del autónomo. Devuelve null si es de un ejercicio anterior. */
export function filaHoldedAFactura(
  r: FilaHolded,
  sociedadId: string,
): NuevaFactura | null {
  const numero = textoLimpio(String(r.Num ?? "")).trim();
  if (!numero) throw new Error("Fila sin número de factura.");
  const fecha = dia(r.Fecha);
  if (Number(fecha.slice(0, 4)) < PRIMER_EJERCICIO) return null;
  const base = euros(r.Subtotal);
  const cuotaIva = euros(r.IVA);
  const retencion = Math.abs(euros(r["Retención"]));
  const recargo = euros(r["Rec. de eq."]);
  const total = euros(r.Total);
  const estado = String(r.Estado ?? "")
    .trim()
    .toLowerCase();
  const { nombre, nif } = cliente(String(r.Cliente ?? ""));

  const dudas: string[] = [];
  let tipoIva: number | null = base
    ? Math.round((cuotaIva / base) * 1000) / 10
    : 0;
  if (tipoIva !== null && ![0, 4, 10, 21].includes(tipoIva)) {
    dudas.push(`El IVA no corresponde a un tipo estándar (${tipoIva} %).`);
    tipoIva = null;
  }
  // Sin IVA puede ser una exportación de servicios o una operación exenta: lo confirma la gestoría.
  const sinIva = cuotaIva === 0 && base !== 0;
  if (sinIva)
    dudas.push(
      "Sin IVA: confirma si es una exportación de servicios, una operación exenta o un error.",
    );
  if (recargo) dudas.push("Lleva recargo de equivalencia: revisa el desglose.");
  const importes = {
    base: sinIva ? 0 : base,
    cuotaIva,
    exenta: sinIva ? base : 0,
    retencion,
    total: total - recargo,
  };
  if (!cuadra(importes))
    dudas.push("Base + IVA − retención no coincide con el total.");
  const anulada = estado === "anulado";
  if (anulada)
    dudas.push(
      "Anulada en Holded: si llegó a enviarse al cliente, hace falta una factura rectificativa.",
    );

  return {
    sociedadId,
    direccion: "emitida",
    tipo: total < 0 ? "rectificativa" : "ordinaria",
    numero,
    fecha,
    terceroNif: nif,
    terceroNombre: nombre,
    concepto: r["Descripción"] ? textoLimpio(String(r["Descripción"])) : null,
    ...importes,
    tipoIva: tipoIva === null ? null : String(tipoIva),
    estadoPago: anulada
      ? "anulada"
      : estado === "pagado"
        ? "pagada"
        : "pendiente",
    origen: "holded",
    revisar: dudas.length > 0,
    notas: dudas.join(" ") || null,
  };
}

/** Importa el Excel de ingresos de Holded en el autónomo. */
export async function importarHolded(
  db: Db,
  buffer: ArrayBuffer,
  sociedadId = "rafa",
) {
  const filas = await leerHolded(buffer);
  return importarFilas(
    db,
    filas,
    (r) => filaHoldedAFactura(r, sociedadId),
    sociedadId,
    [...CAMPOS, "estadoPago"],
  );
}
