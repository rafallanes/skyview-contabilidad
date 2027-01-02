"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { importarHolded } from "@/lib/importers/holded";
import { importarEmitidasCsv } from "@/lib/importers/emitidas";
import { SOCIEDAD_IDS } from "@/lib/sociedades";
import { exigirSesion } from "@/auth";

export type ResultadoImportacion =
  | {
      ok: true;
      archivo: string;
      creadas: number;
      duplicadas: number;
      actualizadas: number;
      anteriores: number;
      holded: boolean;
      errores: string[];
    }
  | { ok: false; error: string }
  | null;

export async function importar(
  _prev: ResultadoImportacion,
  form: FormData,
): Promise<ResultadoImportacion> {
  try {
    await exigirSesion();
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const soc = String(form.get("soc") ?? "");
  const archivo = form.get("csv");
  if (!SOCIEDAD_IDS.includes(soc))
    return { ok: false, error: "Elige la sociedad emisora." };
  if (!(archivo instanceof File) || archivo.size === 0)
    return { ok: false, error: "Elige un archivo CSV o el Excel de Holded." };
  try {
    const bytes = await archivo.arrayBuffer();
    // Un .xlsx es un zip: empieza por «PK». Es el listado de ingresos de Holded (el autónomo).
    if (new Uint8Array(bytes.slice(0, 2)).join() === "80,75") {
      const r = await importarHolded(db() as unknown as Db, bytes, "rafa");
      revalidatePath("/", "layout");
      return { ok: true, archivo: archivo.name, holded: true, ...r };
    }
    const texto = new TextDecoder().decode(bytes);
    if (!texto.split(/\r?\n/)[0]?.toLowerCase().includes("numero"))
      return {
        ok: false,
        error:
          "El archivo no tiene la cabecera esperada (numero;fecha;cliente;…).",
      };
    const r = await importarEmitidasCsv(db() as unknown as Db, texto, soc);
    revalidatePath("/", "layout");
    return { ok: true, archivo: archivo.name, holded: false, ...r };
  } catch (e) {
    console.error("importar", e);
    return { ok: false, error: `No se pudo importar: ${(e as Error).message}` };
  }
}
