import { and, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "@/db/schema";
import { facturas, anomalias, sociedades } from "@/db/schema";
import type { FacturaExtraida } from "./extraccion";
import { aCentimos, textoLimpio } from "./importes";
import { SOCIEDADES } from "./sociedades";
import {
  normalizarNif,
  sociedadPorNif,
  esInversionSujetoPasivo,
  cuadra,
  anomaliasNumeracion,
  esFechaISO,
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
        set: {
          nombre: s.nombre,
          nif: s.nif,
          driveRecibidas: s.driveRecibidas,
          driveEmitidas: s.driveEmitidas,
        },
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
  meta: {
    origen: schema.NuevaFactura["origen"];
    driveFileId?: string;
    pdfSha256?: string;
  },
): schema.NuevaFactura | { ajena: string } {
  const receptor = sociedadPorNif(x.receptor_nif);
  const emisor = sociedadPorNif(x.emisor_nif);
  const recibida = Boolean(receptor);
  const sociedad = receptor ?? emisor;
  if (!sociedad)
    return {
      ajena: `Ni emisor (${x.emisor_nif || "?"}) ni receptor (${x.receptor_nif || "?"}) son sociedades del grupo.`,
    };

  const importes = {
    base: aCentimos(x.base_imponible),
    cuotaIva: aCentimos(x.cuota_iva),
    exenta: aCentimos(x.importe_exento),
    retencion: aCentimos(x.retencion_irpf),
    total: aCentimos(x.total),
  };
  // Sin fecha válida no se puede asignar trimestre: mejor un error visible que una fecha inventada.
  if (!esFechaISO(x.fecha))
    throw new Error(
      `No se ha podido leer la fecha de la factura («${x.fecha || "vacía"}»).`,
    );
  const pais = ((recibida ? x.emisor_pais : "ES") || "ES").trim().toUpperCase();
  const dudas: string[] = [];
  if (x.dudas) dudas.push(textoLimpio(x.dudas));
  if (emisor && receptor && emisor.id === receptor.id)
    dudas.push("El emisor y el receptor son la misma sociedad.");
  // Sin número, dos facturas distintas del mismo proveedor se tomarían por duplicadas.
  let numero = textoLimpio(x.numero).trim();
  if (!numero || /^[?\-–.\s]+$/.test(numero)) {
    numero = `SIN-NUMERO-${(meta.pdfSha256 ?? crypto.randomUUID()).slice(0, 8)}`;
    dudas.push("No se ha podido leer el número de factura.");
  }
  // Una factura española sin NIF del emisor no sirve para deducir el IVA.
  if (recibida && pais === "ES" && !normalizarNif(x.emisor_nif))
    dudas.push("La factura no trae el NIF del emisor.");
  if (!cuadra(importes))
    dudas.push("Base + IVA − retención no coincide con el total.");
  if (x.tipo === "proforma")
    dudas.push(
      "Es una proforma: no es factura fiscal y no cuenta para el IVA.",
    );
  if (x.moneda && x.moneda !== "EUR")
    dudas.push(`Factura en ${x.moneda}: revisar el cambio a euros.`);

  return {
    sociedadId: sociedad.id,
    direccion: recibida ? "recibida" : "emitida",
    tipo: x.tipo,
    numero,
    fecha: x.fecha,
    terceroNif: normalizarNif(recibida ? x.emisor_nif : x.receptor_nif),
    terceroNombre: textoLimpio(
      recibida ? x.emisor_nombre : x.receptor_nombre,
    ).trim(),
    terceroPais: pais,
    concepto: textoLimpio(x.concepto),
    ...importes,
    tipoIva: String(x.tipo_iva),
    moneda: x.moneda || "EUR",
    inversionSujetoPasivo:
      recibida && esInversionSujetoPasivo(pais, importes.cuotaIva),
    rectificaA: textoLimpio(x.rectifica_a) || null,
    origen: meta.origen,
    driveFileId: meta.driveFileId,
    pdfSha256: meta.pdfSha256,
    confianza: x.confianza,
    // Una confianza fuera de 0–1 es una lectura rara: se revisa.
    revisar:
      !(x.confianza >= UMBRAL_CONFIANZA && x.confianza <= 1) ||
      dudas.length > 0,
    notas: dudas.join(" ") || null,
  };
}

/** Inserta sin duplicar: mismo PDF, o misma sociedad + dirección + tercero + número. */
export async function registrar(
  db: Db,
  f: schema.NuevaFactura,
): Promise<Resultado> {
  if (f.pdfSha256) {
    const [mismoPdf] = await db
      .select({ id: facturas.id })
      .from(facturas)
      .where(eq(facturas.pdfSha256, f.pdfSha256));
    if (mismoPdf) return { estado: "duplicada", id: mismoPdf.id };
  }
  const [existente] = await db
    .select({ id: facturas.id })
    .from(facturas)
    .where(
      and(
        eq(facturas.sociedadId, f.sociedadId),
        eq(facturas.direccion, f.direccion),
        f.terceroNif
          ? eq(facturas.terceroNif, f.terceroNif)
          : sql`${facturas.terceroNif} is null`,
        eq(facturas.numero, f.numero),
      ),
    );
  if (existente) return { estado: "duplicada", id: existente.id };

  // Si otro proceso la acaba de insertar, el índice único lo detecta: se trata como duplicada.
  const [nueva] = await db
    .insert(facturas)
    .values(f)
    .onConflictDoNothing()
    .returning({ id: facturas.id });
  if (nueva)
    return { estado: "creada", id: nueva.id, revisar: Boolean(f.revisar) };
  const [otra] = await db
    .select({ id: facturas.id })
    .from(facturas)
    .where(
      f.pdfSha256
        ? eq(facturas.pdfSha256, f.pdfSha256)
        : and(
            eq(facturas.sociedadId, f.sociedadId),
            eq(facturas.direccion, f.direccion),
            eq(facturas.numero, f.numero),
          ),
    );
  if (!otra) throw new Error("No se ha podido guardar la factura.");
  return { estado: "duplicada", id: otra.id };
}

export async function registrarExtraida(
  db: Db,
  x: FacturaExtraida,
  meta: Parameters<typeof aFactura>[1],
): Promise<Resultado> {
  const f = aFactura(x, meta);
  if ("ajena" in f) return { estado: "ajena", motivo: f.ajena };
  // Cualquiera puede escribir a facturas@: la primera factura de un proveedor se revisa a mano.
  if (meta.origen === "buzon" && f.direccion === "recibida" && f.terceroNif) {
    const [conocido] = await db
      .select({ id: facturas.id })
      .from(facturas)
      .where(
        and(
          eq(facturas.sociedadId, f.sociedadId),
          eq(facturas.terceroNif, f.terceroNif),
        ),
      )
      .limit(1);
    if (!conocido) {
      f.revisar = true;
      f.notas = [
        f.notas,
        "Proveedor nuevo: comprueba que la factura es legítima.",
      ]
        .filter(Boolean)
        .join(" ");
    }
  }
  return registrar(db, f);
}

/** Recalcula las anomalías de numeración de las emitidas de una sociedad. */
export async function recalcularAnomalias(db: Db, sociedadId: string) {
  const emitidas = await db
    .select({ id: facturas.id, numero: facturas.numero, fecha: facturas.fecha })
    .from(facturas)
    .where(
      and(
        eq(facturas.sociedadId, sociedadId),
        eq(facturas.direccion, "emitida"),
      ),
    );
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
  // Las que ya no aparecen (p. ej. tras importar la factura que faltaba) se dan por resueltas.
  const vigentes = new Set(halladas.map((a) => `${sociedadId}:${a.clave}`));
  const abiertas = await db
    .select({ id: anomalias.id, clave: anomalias.clave })
    .from(anomalias)
    .where(
      and(
        eq(anomalias.sociedadId, sociedadId),
        eq(anomalias.estado, "pendiente"),
        inArray(anomalias.tipo, ["duplicado", "numeracion"]),
      ),
    );
  const cerradas = abiertas
    .filter((a) => !vigentes.has(a.clave))
    .map((a) => a.id);
  if (cerradas.length)
    await db
      .update(anomalias)
      .set({ estado: "resuelta" })
      .where(inArray(anomalias.id, cerradas));
  return halladas.length;
}
