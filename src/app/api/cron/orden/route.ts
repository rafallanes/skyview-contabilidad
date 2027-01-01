import { NextResponse } from "next/server";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { drive } from "@/lib/google";
import { ordenarDrive } from "@/lib/orden/sincronizar";
import { registrarEjecucion } from "@/lib/orden/ejecuciones";
import { esCronValido } from "@/lib/cron";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Cada día, después de la ingesta: ordena Drive, comprueba que cuadra con la app y rehace los índices. */
export async function GET(req: Request) {
  if (!esCronValido(req))
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const d = db() as unknown as Db;
  const inicio = new Date();
  try {
    const r = await ordenarDrive(d, drive());
    await registrarEjecucion(d, {
      tipo: "orden",
      origen: "cron",
      inicio,
      ok: true,
      resumen: resumenOrden(r),
      incidencias: r.incidencias,
    });
    return NextResponse.json(r);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await registrarEjecucion(d, {
      tipo: "orden",
      origen: "cron",
      inicio,
      ok: false,
      resumen: {},
      incidencias: [{ tipo: "error", detalle: msg }],
    }).catch(() => undefined);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

function resumenOrden(r: Awaited<ReturnType<typeof ordenarDrive>>) {
  const { incidencias, ...n } = r;
  return { ...n, incidencias: incidencias.length };
}
