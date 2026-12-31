import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { ingestarBuzonFacturas } from "@/lib/ingest/buzon";
import { ingestarDrive } from "@/lib/ingest/drive";
import { ultimosCorreos } from "@/lib/consultas";
import { Cabecera, Vacio } from "@/components/ui";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function procesarAhora(): Promise<void> {
  "use server";
  const d = db() as unknown as Db;
  await ingestarBuzonFacturas(d);
  await ingestarDrive(d);
  revalidatePath("/buzon");
  revalidatePath("/");
}

export default async function Buzon() {
  const filas = await ultimosCorreos();
  return (
    <>
      <Cabecera eyebrow="facturas@skyview.es" titulo="Buzón de facturas.">
        <form action={procesarAhora}>
          <button className="sv-btn sv-btn-primary">Procesar ahora</button>
        </form>
      </Cabecera>
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Cada día a las 7:00 (o al pulsar «Procesar ahora») se leen los correos con la etiqueta buzon/facturas. Los PDF se guardan en la carpeta de recibidas de la
        sociedad del destinatario y el correo queda marcado con buzon/procesado.
      </p>
      {filas.length === 0 ? (
        <Vacio>Todavía no se ha procesado ningún correo.</Vacio>
      ) : (
        <table className="sv-table">
          <thead>
            <tr><th>Recibido</th><th>Remitente</th><th>Asunto</th><th>Estado</th><th>Detalle</th></tr>
          </thead>
          <tbody>
            {filas.map((c) => (
              <tr key={c.id}>
                <td className="sv-num whitespace-nowrap">{c.recibidoEn?.toISOString().slice(0, 16).replace("T", " ")}</td>
                <td>{c.remitente}</td>
                <td>{c.asunto}</td>
                <td className="text-[12px]">{c.estado}{c.facturaIds.length > 0 && ` · ${c.facturaIds.length}`}</td>
                <td className="text-[12px] text-fg-secondary">{c.detalle}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
