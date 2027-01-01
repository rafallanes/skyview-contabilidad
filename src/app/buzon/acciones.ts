"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { correosPendientes, ingestarBuzonFacturas } from "@/lib/ingest/buzon";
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
  const d = db() as unknown as Db;
  try {
    let items: ItemIngesta[];
    const saltarCorreos = saltar
      .filter((s) => s.startsWith("correo:"))
      .map((s) => s.slice(7));
    const saltarPdfs = saltar
      .filter((s) => s.startsWith("drive:"))
      .map((s) => s.slice(6));
    if ((await correosPendientes()) > saltarCorreos.length) {
      items = (
        await ingestarBuzonFacturas(d, 3, Date.now() + 45_000, saltarCorreos)
      ).items;
    } else {
      items = (await ingestarDrive(d, Date.now() + 10 * 60_000, 4, saltarPdfs))
        .items;
    }
    const [correos, pdfs] = await Promise.all([
      correosPendientes(),
      pdfsPendientes(d).then((x) => x.length),
    ]);
    revalidatePath("/");
    return {
      items,
      // Lo que ya ha fallado en esta sesión no cuenta como pendiente: se reintenta otro día.
      pendientes: {
        correos: Math.max(0, correos - saltarCorreos.length),
        pdfs: Math.max(0, pdfs - saltarPdfs.length),
      },
    };
  } catch (e) {
    console.error(e);
    return {
      items: [],
      pendientes: { correos: 0, pdfs: 0 },
      error: explicarError(e),
    };
  }
}
