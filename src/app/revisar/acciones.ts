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
    const problema = await db().transaction(async (tx) => {
      const [f] = await tx
        .select({
          revisar: facturas.revisar,
          gestoria: facturas.gestoria,
          estadoPago: facturas.estadoPago,
        })
        .from(facturas)
        .where(eq(facturas.id, id))
        .for("update");
      if (!f) return "Esa factura ya no existe. Recarga la página.";
      // Otra pestaña (u otra persona) pudo decidir antes: no se pisa su decisión.
      if (f.estadoPago === "anulada" && accion !== "comentario")
        return "Esta factura ya está descartada, quizá desde otra pestaña. Recarga la página.";
      if (
        (accion === "confirmada" && !f.revisar) ||
        (accion === "gestoria" && f.gestoria) ||
        (accion === "resuelta_gestoria" && !f.gestoria)
      )
        return "Esta factura ya se ha revisado, quizá desde otra pestaña. Recarga la página.";
      const cambios = CAMBIOS[accion];
      if (Object.keys(cambios).length)
        await tx.update(facturas).set(cambios).where(eq(facturas.id, id));
      await tx
        .insert(comentarios)
        .values({ facturaId: id, autor, accion, texto });
      return null;
    });
    if (problema) return { ok: false, error: problema };
  } catch (e) {
    console.error(e);
    return {
      ok: false,
      error: "No se ha podido guardar. Vuelve a intentarlo.",
    };
  }
  // Una factura descartada sale de su trimestre y va a «Descartadas» en Drive.
  // Ya está guardada: si Google falla, lo recoge la próxima pasada del orden.
  if (accion === "descartada")
    try {
      await ordenarUna(db() as unknown as Db, drive(), id);
    } catch (e) {
      console.error("ordenarUna", id, e);
    }
  revalidatePath("/revisar");
  revalidatePath("/");
  return { ok: true };
}
