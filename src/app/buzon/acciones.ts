"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { archivosDrive, buzon, ingestaIntentos } from "@/db/schema";
import { exigirSesion } from "@/auth";
import type { Db } from "@/lib/repositorio";
import {
  correosPendientes,
  ingestarBuzonFacturas,
  quitarProcesado,
} from "@/lib/ingest/buzon";
import {
  ingestarDrive,
  pdfsPendientes,
  type ItemIngesta,
} from "@/lib/ingest/drive";
import { explicarError } from "@/lib/errores";

export type Lote = {
  items: ItemIngesta[];
  pendientes: { correos: number; pdfs: number };
  error?: string;
};

/**
 * Procesa una tanda corta (hasta 3 correos o 4 PDF, un minuto aprox.) y devuelve
 * lo hecho y lo que queda. La página la llama en bucle para mostrar el avance.
 */
export async function procesarLote(saltar: string[] = []): Promise<Lote> {
  if (!Array.isArray(saltar) || saltar.some((s) => typeof s !== "string"))
    saltar = [];
  try {
    await exigirSesion();
    const d = db() as unknown as Db;
    const saltarCorreos = saltar
      .filter((s) => s.startsWith("correo:"))
      .map((s) => s.slice(7));
    const saltarPdfs = saltar
      .filter((s) => s.startsWith("drive:"))
      .map((s) => s.slice(6));
    let items: ItemIngesta[];
    let pdfs: number;
    if ((await correosPendientes()) > saltarCorreos.length) {
      items = (
        await ingestarBuzonFacturas(d, 3, Date.now() + 45_000, saltarCorreos)
      ).items;
      pdfs = (await pdfsPendientes(d)).filter(
        (f) => !saltarPdfs.includes(f.id),
      ).length;
    } else {
      // La propia pasada ya sabe cuántos quedan: no hace falta recorrer Drive otra vez.
      const r = await ingestarDrive(d, Date.now() + 10 * 60_000, 4, saltarPdfs);
      items = r.items;
      pdfs = r.pendientes;
    }
    const correos = Math.max(
      0,
      (await correosPendientes()) - saltarCorreos.length,
    );
    revalidatePath("/");
    revalidatePath("/buzon");
    // Lo que ya ha fallado en esta sesión no cuenta como pendiente: se reintenta en la siguiente.
    return { items, pendientes: { correos, pdfs } };
  } catch (e) {
    console.error(e);
    return {
      items: [],
      pendientes: { correos: 0, pdfs: 0 },
      error: explicarError(e),
    };
  }
}

/** Vuelve a poner en cola un PDF o correo que se dejó de reintentar tras varios fallos. */
export async function reintentar(
  origen: "drive" | "correo",
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  if (
    (origen !== "drive" && origen !== "correo") ||
    typeof id !== "string" ||
    !id
  )
    return { ok: false, error: "Petición no válida." };
  try {
    await exigirSesion();
    const d = db();
    if (origen === "drive") {
      await d
        .delete(archivosDrive)
        .where(
          and(
            eq(archivosDrive.driveFileId, id),
            eq(archivosDrive.estado, "error"),
          ),
        );
    } else {
      await d
        .delete(buzon)
        .where(and(eq(buzon.gmailMessageId, id), eq(buzon.estado, "error")));
      await quitarProcesado(id);
    }
    await d
      .delete(ingestaIntentos)
      .where(eq(ingestaIntentos.clave, `${origen}:${id}`));
    revalidatePath("/buzon");
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, error: explicarError(e) };
  }
}
