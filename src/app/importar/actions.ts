"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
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
    return { ok: false, error: "Elige un archivo CSV." };
  try {
    const texto = await archivo.text();
    if (!texto.split(/\r?\n/)[0]?.toLowerCase().includes("numero"))
      return {
        ok: false,
        error:
          "El archivo no tiene la cabecera esperada (numero;fecha;cliente;…).",
      };
    const r = await importarEmitidasCsv(db() as unknown as Db, texto, soc);
    revalidatePath("/", "layout");
    return { ok: true, archivo: archivo.name, ...r };
  } catch (e) {
    console.error("importar", e);
    return { ok: false, error: `No se pudo importar: ${(e as Error).message}` };
  }
}
