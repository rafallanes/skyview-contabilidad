import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { facturas, buzon, anomalias } from "@/db/schema";
import { rangoTrimestre } from "./resumen";

export function trimestreActual(hoy = new Date()) {
  return { anio: hoy.getFullYear(), t: Math.floor(hoy.getMonth() / 3) + 1 };
}

/**
 * El trimestre que toca mirar: durante el primer mes de cada trimestre, el anterior
 * (el que se declara ese mes); el resto del tiempo, el actual.
 */
export function trimestreADeclarar(hoy = new Date()) {
  const { anio, t } = trimestreActual(hoy);
  if (hoy.getMonth() % 3 !== 0) return { anio, t };
  return t === 1 ? { anio: anio - 1, t: 4 } : { anio, t: t - 1 };
}

export async function listarFacturas(f: { dir?: string; soc?: string; anio?: number; t?: number; revisar?: boolean; gestoria?: boolean }) {
  const c: SQL[] = [];
  if (f.dir === "emitida" || f.dir === "recibida") c.push(eq(facturas.direccion, f.dir));
  if (f.soc) c.push(eq(facturas.sociedadId, f.soc));
  if (f.anio && f.t) {
    const r = rangoTrimestre(f.anio, f.t);
    c.push(gte(facturas.fecha, r.desde), lte(facturas.fecha, r.hasta));
  } else if (f.anio) {
    c.push(gte(facturas.fecha, `${f.anio}-01-01`), lte(facturas.fecha, `${f.anio}-12-31`));
  }
  if (f.revisar) c.push(eq(facturas.revisar, true));
  if (f.gestoria) c.push(eq(facturas.gestoria, true));
  return db().select().from(facturas).where(and(...c)).orderBy(desc(facturas.fecha), desc(facturas.numero)).limit(1000);
}

export const ultimosCorreos = () => db().select().from(buzon).orderBy(desc(buzon.procesadoEn)).limit(200);

export const anomaliasPendientes = () =>
  db().select().from(anomalias).where(eq(anomalias.estado, "pendiente")).orderBy(desc(anomalias.creadaEn)).limit(100);

export async function contarRevisar() {
  const [r] = await db().select({ n: sql<number>`count(*)::int` }).from(facturas).where(eq(facturas.revisar, true));
  return r?.n ?? 0;
}
