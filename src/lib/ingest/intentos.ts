import { eq, sql } from "drizzle-orm";
import { ingestaIntentos } from "@/db/schema";
import type { Db } from "../repositorio";

/** Tras este número de fallos seguidos un documento deja de reintentarse solo. */
export const MAX_INTENTOS = 3;
/** Tiempo que un proceso tiene reservado un documento; si muere, otro lo retoma después. */
const RESERVA = sql`now() + interval '5 minutes'`;

/**
 * Reserva un documento para leerlo. Devuelve el número de intento, o null si otro
 * proceso lo está leyendo o ya agotó los reintentos.
 */
export async function reservar(db: Db, clave: string): Promise<number | null> {
  const [r] = await db
    .insert(ingestaIntentos)
    .values({ clave, intentos: 1, enCursoHasta: RESERVA })
    .onConflictDoUpdate({
      target: ingestaIntentos.clave,
      set: {
        intentos: sql`${ingestaIntentos.intentos} + 1`,
        enCursoHasta: RESERVA,
      },
      setWhere: sql`${ingestaIntentos.enCursoHasta} <= now() and ${ingestaIntentos.intentos} < ${MAX_INTENTOS}`,
    })
    .returning({ intentos: ingestaIntentos.intentos });
  return r?.intentos ?? null;
}

/** Lectura terminada (con o sin factura): se olvida la reserva. */
export async function liberar(db: Db, clave: string) {
  await db.delete(ingestaIntentos).where(eq(ingestaIntentos.clave, clave));
}

/** Lectura fallida: se guarda el motivo y se suelta la reserva para el siguiente intento. */
export async function anotarFallo(db: Db, clave: string, error: string) {
  await db
    .update(ingestaIntentos)
    .set({ error: error.slice(0, 500), enCursoHasta: sql`now()` })
    .where(eq(ingestaIntentos.clave, clave));
}
