"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { exigirSesion } from "@/auth";
import { drive } from "@/lib/google";
import type { Db } from "@/lib/repositorio";
import { ordenarDrive } from "@/lib/orden/sincronizar";
import { registrarEjecucion } from "@/lib/orden/ejecuciones";
import { explicarError } from "@/lib/errores";

export type EstadoOrden = { ok: boolean; texto: string } | null;

/** Ordena y verifica Drive al momento (lo mismo que la pasada diaria). */
export async function ordenarAhora(): Promise<EstadoOrden> {
  try {
    await exigirSesion();
  } catch (e) {
    return { ok: false, texto: (e as Error).message };
  }
  const d = db() as unknown as Db;
  const inicio = new Date();
  try {
    const r = await ordenarDrive(d, drive(), Date.now() + 240_000);
    const { incidencias, ...n } = r;
    await registrarEjecucion(d, {
      tipo: "orden",
      origen: "manual",
      inicio,
      ok: true,
      resumen: { ...n, incidencias: incidencias.length },
      incidencias,
    });
    revalidatePath("/drive");
    revalidatePath("/");
    return {
      ok: true,
      texto:
        `Revisadas ${r.facturas} facturas: ${r.enOrden} ya estaban en orden y ${r.movidas} se han ordenado ahora. ` +
        (r.pendientes
          ? `Quedan ${r.pendientes} por falta de tiempo: vuelve a pulsar. `
          : "") +
        (incidencias.length
          ? `${incidencias.length} incidencias abajo.`
          : "Sin incidencias."),
    };
  } catch (e) {
    console.error(e);
    await registrarEjecucion(d, {
      tipo: "orden",
      origen: "manual",
      inicio,
      ok: false,
      resumen: {},
      incidencias: [{ tipo: "error", detalle: explicarError(e) }],
    }).catch(() => undefined);
    return {
      ok: false,
      texto: `No se ha podido completar: ${explicarError(e)}`,
    };
  }
}
