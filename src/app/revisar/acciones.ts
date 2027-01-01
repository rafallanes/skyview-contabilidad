"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  comentarios,
  facturas,
  type Comentario,
  type Factura,
} from "@/db/schema";
import { exigirSesion } from "@/auth";
import { drive } from "@/lib/google";
import { ordenarUna } from "@/lib/orden/sincronizar";
import type { Db } from "@/lib/repositorio";

export type Decision = Comentario["accion"];

const CAMBIOS: Record<Decision, Partial<Factura>> = {
  confirmada: { revisar: false },
  gestoria: { revisar: false, gestoria: true },
  resuelta_gestoria: { gestoria: false },
  comentario: {},
  descartada: { revisar: false, gestoria: false, estadoPago: "anulada" },
};

/** Registra la decisión (y el comentario, si lo hay) con autor y fecha. */
export async function decidir(
  id: number,
  accion: Decision,
  comentario: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (
    !Number.isInteger(id) ||
    !Object.hasOwn(CAMBIOS, accion) ||
    typeof comentario !== "string"
  )
    return { ok: false, error: "Petición no válida." };
  const texto = comentario.trim().slice(0, 2000) || null;
  if ((accion === "comentario" || accion === "descartada") && !texto)
    return { ok: false, error: "Escribe antes el comentario." };
  let autor: string;
  try {
    autor = await exigirSesion();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  try {
    const existe = await db().transaction(async (tx) => {
      const [f] = await tx
        .select({ id: facturas.id })
        .from(facturas)
        .where(eq(facturas.id, id));
      if (!f) return false;
      const cambios = CAMBIOS[accion];
      if (Object.keys(cambios).length)
        await tx.update(facturas).set(cambios).where(eq(facturas.id, id));
      await tx
        .insert(comentarios)
        .values({ facturaId: id, autor, accion, texto });
      return true;
    });
    if (!existe)
      return {
        ok: false,
        error: "Esa factura ya no existe. Recarga la página.",
      };
  } catch (e) {
    console.error(e);
    return {
      ok: false,
      error: "No se ha podido guardar. Vuelve a intentarlo.",
    };
  }
  // Una factura descartada sale de su trimestre y va a «Descartadas» en Drive.
  if (accion === "descartada")
    await ordenarUna(db() as unknown as Db, drive(), id);
  revalidatePath("/revisar");
  revalidatePath("/");
  return { ok: true };
}
