"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { comentarios, facturas, type Comentario, type Factura } from "@/db/schema";
import { auth } from "@/auth";

export type Decision = Comentario["accion"];

const CAMBIOS: Record<Decision, Partial<Factura>> = {
  confirmada: { revisar: false },
  gestoria: { revisar: false, gestoria: true },
  resuelta_gestoria: { gestoria: false },
  comentario: {},
  descartada: { revisar: false, gestoria: false, estadoPago: "anulada" },
};

/** Registra la decisión (y el comentario, si lo hay) con autor y fecha. */
export async function decidir(id: number, accion: Decision, comentario: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isInteger(id) || !(accion in CAMBIOS)) return { ok: false, error: "Petición no válida." };
  const texto = comentario.trim() || null;
  if ((accion === "comentario" || accion === "descartada") && !texto) return { ok: false, error: "Escribe antes el comentario." };
  const autor = (await auth())?.user?.email;
  if (!autor) return { ok: false, error: "La sesión ha caducado. Vuelve a entrar." };
  try {
    await db().transaction(async (tx) => {
      const cambios = CAMBIOS[accion];
      if (Object.keys(cambios).length) await tx.update(facturas).set(cambios).where(eq(facturas.id, id));
      await tx.insert(comentarios).values({ facturaId: id, autor, accion, texto });
    });
  } catch (e) {
    console.error(e);
    return { ok: false, error: "No se ha podido guardar. Vuelve a intentarlo." };
  }
  revalidatePath("/revisar");
  revalidatePath("/");
  return { ok: true };
}
