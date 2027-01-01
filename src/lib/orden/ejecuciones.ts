import { desc, eq } from "drizzle-orm";
import { ejecuciones, type Incidencia } from "@/db/schema";
import type { Db } from "../repositorio";

type Tipo = "ingesta" | "orden";

/** Guarda el resultado de una pasada: así se ve en la app si las automatizaciones funcionan. */
export async function registrarEjecucion(
  db: Db,
  e: {
    tipo: Tipo;
    origen: "cron" | "manual";
    inicio: Date;
    ok: boolean;
    resumen: Record<string, number | string>;
    incidencias?: Incidencia[];
  },
) {
  await db
    .insert(ejecuciones)
    .values({ ...e, incidencias: (e.incidencias ?? []).slice(0, 500) });
}

export async function ultimaEjecucion(db: Db, tipo: Tipo, soloOk = false) {
  const filas = await db
    .select()
    .from(ejecuciones)
    .where(eq(ejecuciones.tipo, tipo))
    .orderBy(desc(ejecuciones.fin))
    .limit(20);
  return (soloOk ? filas.find((f) => f.ok) : filas[0]) ?? null;
}

/** Horas sin una pasada correcta a partir de las que se avisa (el cron corre una vez al día). */
export const HORAS_ALERTA = 30;

export async function saludAutomatizaciones(db: Db, ahora = new Date()) {
  const avisos: string[] = [];
  for (const [tipo, nombre] of [
    ["ingesta", "La lectura del buzón y de Drive"],
    ["orden", "El orden y la verificación de Drive"],
  ] as const) {
    const ok = await ultimaEjecucion(db, tipo, true);
    const ultima = await ultimaEjecucion(db, tipo);
    if (!ok) avisos.push(`${nombre} aún no se ha ejecutado nunca con éxito.`);
    else if (ahora.getTime() - ok.fin.getTime() > HORAS_ALERTA * 3600_000)
      avisos.push(
        `${nombre} no funciona desde hace más de ${HORAS_ALERTA} horas.`,
      );
    else if (ultima && !ultima.ok)
      avisos.push(`${nombre} falló en su última pasada.`);
  }
  return avisos;
}
