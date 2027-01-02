import { aCentimos, fechaISO, textoLimpio } from "../importes";
import { normalizarNif, cuadra } from "../reglas";
import { registrar, recalcularAnomalias, type Db } from "../repositorio";
import { eq } from "drizzle-orm";
import { facturas, type NuevaFactura } from "@/db/schema";
import { parseCsv } from "./csv";

/**
 * Importa emitidas desde el listado de ventas (formato del Excel de cierre:
 * numero;fecha;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;file_id).
 * La columna "exenta" puede traer un importe o el motivo de exención; en ese caso la base es exenta.
 */
export function filaAFactura(
  r: Record<string, string>,
  sociedadId: string,
): NuevaFactura {
  if (!r.numero?.trim()) throw new Error("Fila sin número de factura.");
  const tipoTexto = (r.tipo_iva || "0")
    .replace("%", "")
    .replace(",", ".")
    .trim();
  const tipoIva = /^\d+(\.\d+)?$/.test(tipoTexto) ? Number(tipoTexto) : null;
  let base = aCentimos(r.base);
  let exenta = 0;
  if (r.exenta) {
    if (/^-?[\d.,]+$/.test(r.exenta)) exenta = aCentimos(r.exenta);
    else if (tipoIva === 0) {
      exenta = base;
      base = 0;
    }
  }
  const dudas: string[] = [];
  if (tipoIva === null)
    dudas.push(
      `Tipo de IVA no estándar ("${r.tipo_iva}"): revisar el desglose gravado/exento.`,
    );
  const importes = {
    base,
    cuotaIva: aCentimos(r.cuota_iva),
    exenta,
    retencion: Math.abs(aCentimos(r.irpf)),
    total: aCentimos(r.total),
  };
  if (!cuadra(importes))
    dudas.push("Base + IVA − retención no coincide con el total.");
  const esRect = r.numero.startsWith("R") || Boolean(r.rectifica_a);
  return {
    sociedadId,
    direccion: "emitida",
    tipo: esRect ? "rectificativa" : "ordinaria",
    numero: r.numero,
    fecha: fechaISO(r.fecha),
    terceroNif: normalizarNif(r.nif_cliente),
    terceroNombre: textoLimpio(r.cliente),
    concepto: r.concepto ? textoLimpio(r.concepto) : null,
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

/** Columnas sin las que una fila no se puede leer. */
const OBLIGATORIAS = ["numero", "fecha", "cliente", "base", "total"];

/** Campos que Facturel puede corregir después de la primera importación. */
export const CAMPOS = [
  "fecha",
  "terceroNombre",
  "concepto",
  "base",
  "tipoIva",
  "cuotaIva",
  "exenta",
  "retencion",
  "total",
  "rectificaA",
] as const;

// La base de datos devuelve el tipo de IVA como "21.00": se compara como número.
const norm = (k: string, v: unknown) =>
  k === "tipoIva" && v != null ? String(Number(v)) : String(v ?? "");

export async function importarEmitidasCsv(
  db: Db,
  csv: string,
  sociedadId: string,
) {
  const filas = parseCsv(csv);
  const faltan = filas.length
    ? OBLIGATORIAS.filter((k) => !(k in filas[0]))
    : [];
  if (faltan.length)
    throw new Error(
      `Al CSV le faltan columnas (${faltan.join(", ")}). Comprueba que está separado por punto y coma.`,
    );
  return importarFilas(
    db,
    filas,
    (r) => filaAFactura(r, sociedadId),
    sociedadId,
  );
}

/**
 * Guarda las filas sin duplicar. Si una factura ya estaba y vino del mismo facturador,
 * se actualiza con lo que haya cambiado allí (importes, fecha, cobro…): si no, la app se
 * queda con la primera versión y deja de cuadrar con el facturador.
 */
export async function importarFilas<
  T extends { numero?: unknown; Num?: unknown },
>(
  db: Db,
  filas: T[],
  convertir: (r: T) => NuevaFactura | null,
  sociedadId: string,
  campos: readonly (keyof NuevaFactura &
    keyof typeof facturas.$inferSelect)[] = CAMPOS,
) {
  const res = {
    creadas: 0,
    duplicadas: 0,
    actualizadas: 0,
    anteriores: 0,
    errores: [] as string[],
  };
  for (const r of filas) {
    try {
      const nueva = convertir(r);
      if (!nueva) {
        res.anteriores++;
        continue;
      }
      const out = await registrar(db, nueva);
      if (out.estado === "creada") res.creadas++;
      else if (out.estado === "duplicada") {
        const [vieja] = await db
          .select()
          .from(facturas)
          .where(eq(facturas.id, out.id));
        const cambios =
          vieja?.origen === nueva.origen
            ? campos.filter((k) => norm(k, vieja[k]) !== norm(k, nueva[k]))
            : [];
        if (cambios.length) {
          await db
            .update(facturas)
            .set(Object.fromEntries(cambios.map((k) => [k, nueva[k]])))
            .where(eq(facturas.id, out.id));
          res.actualizadas++;
        } else res.duplicadas++;
      }
    } catch (e) {
      res.errores.push(
        `${String(r.numero ?? r.Num ?? "") || "(sin número)"}: ${mensajeFila(e)}`,
      );
    }
  }
  await recalcularAnomalias(db, sociedadId);
  return res;
}

/** Lo que se enseña de una fila que no entra: nunca la consulta SQL, sí el motivo. */
function mensajeFila(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (!m.startsWith("Failed query")) return m;
  const causa = (e as { cause?: Error }).cause?.message;
  return `la base de datos la rechaza${causa ? ` (${causa})` : ""}. Revisa fecha e importes de esa fila.`;
}
