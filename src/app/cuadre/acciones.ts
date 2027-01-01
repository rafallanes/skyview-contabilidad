"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { declaraciones } from "@/db/schema";
import { exigirSesion } from "@/auth";
import { aCentimos } from "@/lib/importes";
import { CONCEPTOS } from "@/lib/conceptos-cuadre";
import { SOCIEDAD_IDS } from "@/lib/sociedades";

export type EstadoCuadre = { ok: boolean; texto: string } | null;

const Periodo = z.object({
  soc: z.enum(SOCIEDAD_IDS as [string, ...string[]]),
  anio: z.coerce.number().int().min(2020).max(2100),
  t: z.coerce.number().int().min(1).max(4),
});

/** Guarda las cifras que ha presentado la gestoría. Un campo vacío es «no lo sé todavía». */
export async function guardarDeclaracion(
  _: EstadoCuadre,
  form: FormData,
): Promise<EstadoCuadre> {
  let autor: string;
  try {
    autor = await exigirSesion();
  } catch (e) {
    return { ok: false, texto: (e as Error).message };
  }
  const p = Periodo.safeParse(Object.fromEntries(form));
  if (!p.success)
    return { ok: false, texto: "Revisa sociedad, año y trimestre." };
  const valores: Record<string, number | null> = {};
  for (const c of CONCEPTOS) {
    const v = String(form.get(c.clave) ?? "").trim();
    try {
      valores[c.clave] = v === "" ? null : aCentimos(v);
    } catch {
      return {
        ok: false,
        texto: `«${v}» no es un importe válido (${c.etiqueta}).`,
      };
    }
  }
  const fila = {
    sociedadId: p.data.soc,
    anio: p.data.anio,
    t: p.data.t,
    ...valores,
    autor,
    actualizadoEn: new Date(),
  };
  try {
    await db()
      .insert(declaraciones)
      .values(fila)
      .onConflictDoUpdate({
        target: [declaraciones.sociedadId, declaraciones.anio, declaraciones.t],
        set: fila,
      });
  } catch (e) {
    console.error("guardarDeclaracion", e);
    return {
      ok: false,
      texto: "No se ha podido guardar. Vuelve a intentarlo.",
    };
  }
  revalidatePath("/cuadre");
  return {
    ok: true,
    texto: "Guardado. La comparación de abajo ya usa estas cifras.",
  };
}
