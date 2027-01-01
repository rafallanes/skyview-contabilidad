import { and, eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { facturas, anomalias, sociedades } from "@/db/schema";
import type { FacturaExtraida } from "./extraccion";
import { aCentimos } from "./importes";
import { SOCIEDADES } from "./sociedades";
import {
  normalizarNif,
  sociedadPorNif,
  esInversionSujetoPasivo,
  cuadra,
  anomaliasNumeracion,
} from "./reglas";

// Vale tanto para postgres-js (producción) como para PGlite (pruebas).
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const UMBRAL_CONFIANZA = 0.8;

export async function sembrarSociedades(db: Db) {
  for (const s of SOCIEDADES) {
    await db
      .insert(sociedades)
      .values(s)
      .onConflictDoUpdate({
        target: sociedades.id,
        set: { nombre: s.nombre, nif: s.nif, driveRecibidas: s.driveRecibidas, driveEmitidas: s.driveEmitidas },
      });
  }
}

export type Resultado =
  | { estado: "creada"; id: number; revisar: boolean }
  | { estado: "duplicada"; id: number }
  | { estado: "ajena"; motivo: string };

/**
 * Convierte lo extraído en una factura del grupo. Decide la dirección por los NIF:
 * si el receptor es una sociedad nuestra es recibida (también entre sociedades);
 * si solo el emisor es nuestro, es emitida.
 */
export function aFactura(
  x: FacturaExtraida,
  meta: { origen: schema.NuevaFactura["origen"]; driveFileId?: string; pdfSha256?: string },
): schema.NuevaFactura | { ajena: string } {
  const receptor = sociedadPorNif(x.receptor_nif);
  const emisor = sociedadPorNif(x.emisor_nif);
  const recibida = Boolean(receptor);
  const sociedad = receptor ?? emisor;
  if (!sociedad) return { ajena: `Ni emisor (${x.emisor_nif || "?"}) ni receptor (${x.receptor_nif || "?"}) son sociedades del grupo.` };

  const importes = {
    base: aCentimos(x.base_imponible),
    cuotaIva: aCentimos(x.cuota_iva),
    exenta: aCentimos(x.importe_exento),
    retencion: aCentimos(x.retencion_irpf),
    total: aCentimos(x.total),
  };
  const pais = (recibida ? x.emisor_pais : "ES") || "ES";
  const dudas: string[] = [];
  if (x.dudas) dudas.push(x.dudas);
  if (!cuadra(importes)) dudas.push("Base + IVA − retención no coincide con el total.");
  if (x.tipo === "proforma") dudas.push("Es una proforma: no es factura fiscal y no cuenta para el IVA.");
  if (x.moneda && x.moneda !== "EUR") dudas.push(`Factura en ${x.moneda}: revisar el cambio a euros.`);

  return {
    sociedadId: sociedad.id,
    direccion: recibida ? "recibida" : "emitida",
    tipo: x.tipo,
    numero: x.numero.trim(),
    fecha: x.fecha,
    terceroNif: normalizarNif(recibida ? x.emisor_nif : x.receptor_nif),
    terceroNombre: (recibida ? x.emisor_nombre : x.receptor_nombre).trim(),
    terceroPais: pais.toUpperCase(),
    concepto: x.concepto,
    ...importes,
    tipoIva: String(x.tipo_iva),
    moneda: x.moneda || "EUR",
    inversionSujetoPasivo: recibida && esInversionSujetoPasivo(pais, importes.cuotaIva),
    rectificaA: x.rectifica_a || null,
    origen: meta.origen,
    driveFileId: meta.driveFileId,
    pdfSha256: meta.pdfSha256,
    confianza: x.confianza,
    revisar: x.confianza < UMBRAL_CONFIANZA || dudas.length > 0,
    notas: dudas.join(" ") || null,
  };
}

/** Inserta sin duplicar: mismo PDF, o misma sociedad + dirección + tercero + número. */
export async function registrar(db: Db, f: schema.NuevaFactura): Promise<Resultado> {
  if (f.pdfSha256) {
    const [mismoPdf] = await db.select({ id: facturas.id }).from(facturas).where(eq(facturas.pdfSha256, f.pdfSha256));
    if (mismoPdf) return { estado: "duplicada", id: mismoPdf.id };
  }
  const [existente] = await db
    .select({ id: facturas.id })
    .from(facturas)
    .where(
      and(
        eq(facturas.sociedadId, f.sociedadId),
        eq(facturas.direccion, f.direccion),
        f.terceroNif ? eq(facturas.terceroNif, f.terceroNif) : sql`${facturas.terceroNif} is null`,
        eq(facturas.numero, f.numero),
      ),
    );
  if (existente) return { estado: "duplicada", id: existente.id };

  const [nueva] = await db.insert(facturas).values(f).returning({ id: facturas.id });
  return { estado: "creada", id: nueva.id, revisar: Boolean(f.revisar) };
}

export async function registrarExtraida(
  db: Db,
  x: FacturaExtraida,
  meta: Parameters<typeof aFactura>[1],
): Promise<Resultado> {
  const f = aFactura(x, meta);
  if ("ajena" in f) return { estado: "ajena", motivo: f.ajena };
  return registrar(db, f);
}

/** Recalcula las anomalías de numeración de las emitidas de una sociedad. */
export async function recalcularAnomalias(db: Db, sociedadId: string) {
  const emitidas = await db
    .select({ id: facturas.id, numero: facturas.numero, fecha: facturas.fecha })
    .from(facturas)
    .where(and(eq(facturas.sociedadId, sociedadId), eq(facturas.direccion, "emitida")));
  const halladas = anomaliasNumeracion(emitidas);
  for (const a of halladas) {
    await db
      .insert(anomalias)
      .values({
        clave: `${sociedadId}:${a.clave}`,
        sociedadId,
        facturaId: a.facturaId,
        tipo: a.clave.startsWith("dup") ? "duplicado" : "numeracion",
        detalle: a.detalle,
      })
      .onConflictDoNothing();
  }
  return halladas.length;
}
