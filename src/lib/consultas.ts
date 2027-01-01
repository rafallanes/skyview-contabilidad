import { and, desc, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { facturas, buzon, anomalias, archivosDrive } from "@/db/schema";
import { rangoTrimestre } from "./resumen";
import { hoyMadrid } from "./importes";

export function trimestreActual(hoy = new Date()) {
  const { anio, mes } = hoyMadrid(hoy);
  return { anio, t: Math.floor((mes - 1) / 3) + 1 };
}

/**
 * El trimestre que toca mirar: durante el primer mes de cada trimestre, el anterior
 * (el que se declara ese mes); el resto del tiempo, el actual.
 */
export function trimestreADeclarar(hoy = new Date()) {
  const { anio, t } = trimestreActual(hoy);
  if ((hoyMadrid(hoy).mes - 1) % 3 !== 0) return { anio, t };
  return t === 1 ? { anio: anio - 1, t: 4 } : { anio, t: t - 1 };
}

/** Tope de filas por consulta; si se alcanza, la página lo avisa. */
export const LIMITE_LISTA = 5000;

/** Año y trimestre de la URL, validados: valores raros no deben romper la consulta. */
export function periodoDeUrl(
  sp: Record<string, string | undefined>,
  defecto: { anio: number; t?: number },
) {
  const a = Number(sp.anio);
  const t = Number(sp.t);
  return {
    anio: Number.isInteger(a) && a >= 2000 && a <= 2100 ? a : defecto.anio,
    t: Number.isInteger(t) && t >= 1 && t <= 4 ? t : defecto.t,
  };
}

export async function listarFacturas(f: {
  dir?: string;
  soc?: string;
  anio?: number;
  t?: number;
  revisar?: boolean;
  gestoria?: boolean;
}) {
  const c: SQL[] = [];
  if (f.dir === "emitida" || f.dir === "recibida")
    c.push(eq(facturas.direccion, f.dir));
  if (f.soc) c.push(eq(facturas.sociedadId, f.soc));
  if (f.anio && f.t) {
    const r = rangoTrimestre(f.anio, f.t);
    c.push(gte(facturas.fecha, r.desde), lte(facturas.fecha, r.hasta));
  } else if (f.anio) {
    c.push(
      gte(facturas.fecha, `${f.anio}-01-01`),
      lte(facturas.fecha, `${f.anio}-12-31`),
    );
  }
  if (f.revisar) c.push(eq(facturas.revisar, true));
  if (f.gestoria) c.push(eq(facturas.gestoria, true));
  return db()
    .select()
    .from(facturas)
    .where(and(...c))
    .orderBy(desc(facturas.fecha), desc(facturas.numero))
    .limit(LIMITE_LISTA);
}

export const ultimosCorreos = () =>
  db().select().from(buzon).orderBy(desc(buzon.procesadoEn)).limit(200);

/** PDF y correos que se dejaron de reintentar tras varios fallos. */
export async function documentosConError() {
  const [pdfs, correos] = await Promise.all([
    db()
      .select()
      .from(archivosDrive)
      .where(eq(archivosDrive.estado, "error"))
      .orderBy(desc(archivosDrive.procesadoEn))
      .limit(100),
    db()
      .select()
      .from(buzon)
      .where(eq(buzon.estado, "error"))
      .orderBy(desc(buzon.procesadoEn))
      .limit(100),
  ]);
  return [
    ...pdfs.map((p) => ({
      origen: "drive" as const,
      id: p.driveFileId,
      nombre: p.nombre,
      detalle: p.detalle,
      fecha: p.procesadoEn,
    })),
    ...correos.map((c) => ({
      origen: "correo" as const,
      id: c.gmailMessageId,
      nombre: c.asunto ?? "(sin asunto)",
      detalle: c.detalle,
      fecha: c.procesadoEn,
    })),
  ];
}

export const anomaliasPendientes = () =>
  db()
    .select()
    .from(anomalias)
    .where(eq(anomalias.estado, "pendiente"))
    .orderBy(desc(anomalias.creadaEn))
    .limit(100);

export async function contarRevisar() {
  const [r] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(facturas)
    .where(eq(facturas.revisar, true));
  return r?.n ?? 0;
}
