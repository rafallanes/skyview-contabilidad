import { NextResponse } from "next/server";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { ingestarBuzonFacturas } from "@/lib/ingest/buzon";
import { ingestarDrive } from "@/lib/ingest/drive";
import { registrarEjecucion } from "@/lib/orden/ejecuciones";
import { esCronValido } from "@/lib/cron";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!esCronValido(req))
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const d = db() as unknown as Db;
  const inicio = new Date();
  const fallos: string[] = [];
  const buzon = await ingestarBuzonFacturas(d, 25, Date.now() + 90_000).catch(
    (e: Error) => {
      fallos.push(`Buzón: ${e.message}`);
      return null;
    },
  );
  const drive = await ingestarDrive(d).catch((e: Error) => {
    fallos.push(`Drive: ${e.message}`);
    return null;
  });
  const errores = [
    ...fallos,
    ...(buzon?.errores ?? []),
    ...(drive?.errores ?? []),
  ];
  await registrarEjecucion(d, {
    tipo: "ingesta",
    origen: "cron",
    inicio,
    // Un PDF ilegible no es un fallo de la automatización; que no se pueda leer el buzón o Drive, sí.
    ok: fallos.length === 0,
    resumen: {
      correos: buzon?.correos ?? 0,
      pdfs: drive?.revisados ?? 0,
      nuevas: (buzon?.creadas ?? 0) + (drive?.creadas ?? 0),
      pendientes: drive?.pendientes ?? 0,
    },
    incidencias: errores.map((detalle) => ({
      tipo: "error" as const,
      detalle: detalle.slice(0, 300),
    })),
  }).catch((e) => console.error(e));
  return NextResponse.json({ buzon, drive, fallos });
}
