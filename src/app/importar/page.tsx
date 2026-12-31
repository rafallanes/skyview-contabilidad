import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { importarEmitidasCsv } from "@/lib/importers/emitidas";
import { SOCIEDAD_IDS } from "@/lib/sociedades";
import { Cabecera, SelectorSociedad } from "@/components/ui";

export const maxDuration = 120;

async function importar(form: FormData): Promise<void> {
  "use server";
  const soc = String(form.get("soc"));
  const archivo = form.get("csv");
  if (!SOCIEDAD_IDS.includes(soc) || !(archivo instanceof File)) return;
  await importarEmitidasCsv(db() as unknown as Db, await archivo.text(), soc);
  revalidatePath("/");
}

export default function Importar() {
  return (
    <>
      <Cabecera eyebrow="Emitidas" titulo="Importar facturas emitidas." />
      <p className="mb-8 max-w-2xl text-fg-secondary">
        Sube el CSV de ventas (separado por punto y coma, con las columnas numero, fecha, cliente, nif_cliente, concepto, base,
        tipo_iva, cuota_iva, exenta, irpf, total, rectifica_a y file_id). Las facturas que ya existen no se duplican.
      </p>
      <form action={importar} className="sv-card flex max-w-2xl flex-wrap items-end gap-3">
        <label className="grid gap-1"><span className="sv-eyebrow">Sociedad emisora</span><SelectorSociedad todas={false} /></label>
        <label className="grid gap-1"><span className="sv-eyebrow">Archivo CSV</span><input type="file" name="csv" accept=".csv,text/csv" required className="text-[13px]" /></label>
        <button className="sv-btn sv-btn-primary">Importar →</button>
      </form>
    </>
  );
}
