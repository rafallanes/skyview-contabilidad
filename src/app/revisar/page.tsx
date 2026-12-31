import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { facturas } from "@/db/schema";
import { listarFacturas } from "@/lib/consultas";
import { Cabecera, Importe, Vacio, nombreSociedad } from "@/components/ui";
import { urlDrive } from "@/lib/google";

export const dynamic = "force-dynamic";

async function marcarRevisada(form: FormData) {
  "use server";
  const id = Number(form.get("id"));
  if (!Number.isInteger(id)) return;
  await db().update(facturas).set({ revisar: false }).where(eq(facturas.id, id));
  revalidatePath("/revisar");
}

async function descartar(form: FormData) {
  "use server";
  const id = Number(form.get("id"));
  if (!Number.isInteger(id)) return;
  await db().update(facturas).set({ revisar: false, estadoPago: "anulada", notas: "Descartada en revisión." }).where(eq(facturas.id, id));
  revalidatePath("/revisar");
}

export default async function Revisar() {
  const filas = await listarFacturas({ revisar: true });
  return (
    <>
      <Cabecera eyebrow="Cola de revisión" titulo="Facturas a revisar." />
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Entran aquí las facturas leídas con poca seguridad, las que no cuadran y las que están en otra moneda. Comprueba el PDF y
        confírmala o descártala.
      </p>
      {filas.length === 0 ? (
        <Vacio>No hay nada pendiente.</Vacio>
      ) : (
        <ul className="grid gap-4">
          {filas.map((f) => (
            <li key={f.id} className="sv-card flex flex-wrap items-start justify-between gap-6">
              <div className="min-w-0 flex-1">
                <p className="sv-eyebrow mb-1">
                  {nombreSociedad(f.sociedadId)} · {f.direccion}{f.confianza != null && ` · confianza ${Math.round(f.confianza * 100)} %`}
                </p>
                <p className="sv-h3">{f.terceroNombre} · <span className="sv-num">{f.numero}</span></p>
                <p className="sv-num text-fg-secondary">{f.fecha} · {f.terceroNif ?? "sin NIF"}</p>
                {f.notas && <p className="mt-2">{f.notas}</p>}
              </div>
              <div className="text-right">
                <p className="text-[16px] font-semibold"><Importe c={f.total} /></p>
                <p className="text-fg-secondary">base <Importe c={f.base + f.exenta} /> · IVA <Importe c={f.cuotaIva} /></p>
              </div>
              <div className="flex w-full gap-2">
                {f.driveFileId && (
                  <a className="sv-btn sv-btn-secondary" href={urlDrive(f.driveFileId)} target="_blank" rel="noreferrer">Ver PDF</a>
                )}
                <form action={marcarRevisada}>
                  <input type="hidden" name="id" value={f.id} />
                  <button className="sv-btn sv-btn-primary">Confirmar</button>
                </form>
                <form action={descartar}>
                  <input type="hidden" name="id" value={f.id} />
                  <button className="sv-btn sv-btn-secondary">Descartar</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
