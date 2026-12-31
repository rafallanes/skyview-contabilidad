import { aCentimos, fechaISO } from "../importes";
import { normalizarNif, cuadra } from "../reglas";
import { registrar, recalcularAnomalias, type Db } from "../repositorio";
import type { NuevaFactura } from "@/db/schema";
import { parseCsv } from "./csv";

/**
 * Importa emitidas desde el listado de ventas (formato del Excel de cierre:
 * numero;fecha;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;file_id).
 * La columna "exenta" puede traer un importe o el motivo de exención; en ese caso la base es exenta.
 */
export function filaAFactura(r: Record<string, string>, sociedadId: string): NuevaFactura {
  const tipoTexto = (r.tipo_iva || "0").replace("%", "").replace(",", ".").trim();
  const tipoIva = /^\d+(\.\d+)?$/.test(tipoTexto) ? Number(tipoTexto) : null;
  let base = aCentimos(r.base);
  let exenta = 0;
  if (r.exenta) {
    if (/^-?[\d.,]+$/.test(r.exenta)) exenta = aCentimos(r.exenta);
    else if (tipoIva === 0) { exenta = base; base = 0; }
  }
  const dudas: string[] = [];
  if (tipoIva === null) dudas.push(`Tipo de IVA no estándar ("${r.tipo_iva}"): revisar el desglose gravado/exento.`);
  const importes = { base, cuotaIva: aCentimos(r.cuota_iva), exenta, retencion: Math.abs(aCentimos(r.irpf)), total: aCentimos(r.total) };
  if (!cuadra(importes)) dudas.push("Base + IVA − retención no coincide con el total.");
  const esRect = r.numero.startsWith("R") || Boolean(r.rectifica_a);
  return {
    sociedadId,
    direccion: "emitida",
    tipo: esRect ? "rectificativa" : "ordinaria",
    numero: r.numero,
    fecha: fechaISO(r.fecha),
    terceroNif: normalizarNif(r.nif_cliente),
    terceroNombre: r.cliente,
    concepto: r.concepto || null,
    ...importes,
    tipoIva: tipoIva === null ? null : String(tipoIva),
    rectificaA: r.rectifica_a?.split(" ")[0] || null,
    estadoPago: "pendiente",
    origen: "facturel",
    driveFileId: r.file_id || null,
    revisar: dudas.length > 0,
    notas: dudas.join(" ") || null,
  };
}

export async function importarEmitidasCsv(db: Db, csv: string, sociedadId: string) {
  const res = { creadas: 0, duplicadas: 0, errores: [] as string[] };
  for (const r of parseCsv(csv)) {
    try {
      const out = await registrar(db, filaAFactura(r, sociedadId));
      if (out.estado === "creada") res.creadas++;
      else if (out.estado === "duplicada") res.duplicadas++;
    } catch (e) {
      res.errores.push(`${r.numero}: ${(e as Error).message}`);
    }
  }
  await recalcularAnomalias(db, sociedadId);
  return res;
}
