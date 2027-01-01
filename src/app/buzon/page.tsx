import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { correosPendientes } from "@/lib/ingest/buzon";
import { pdfsPendientes } from "@/lib/ingest/drive";
import { Procesador } from "./Procesador";
import { documentosConError, ultimosCorreos } from "@/lib/consultas";
import { fechaHora } from "@/lib/importes";
import { ConError } from "./ConError";
import { Cabecera, Vacio } from "@/components/ui";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // también rige para la acción procesarLote

export default async function Buzon() {
  const [filas, conError] = await Promise.all([
    ultimosCorreos(),
    documentosConError(),
  ]);
  const d = db() as unknown as Db;
  const [enDrive, enCorreo] = await Promise.all([
    pdfsPendientes(d)
      .then((x) => x.length)
      .catch(() => null),
    correosPendientes().catch(() => null),
  ]);
  return (
    <>
      <Cabecera eyebrow="facturas@skyview.es" titulo="Buzón de facturas." />
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Cada día a las 7:00 se leen los correos con la etiqueta buzon/facturas y
        los PDF nuevos de las carpetas «03 Recibidas». Con «Procesar ahora» lo
        lanzas al momento y ves el avance. Los PDF se guardan en la carpeta de
        recibidas de la sociedad del destinatario y el correo queda marcado con
        buzon/procesado.
      </p>
      <Procesador
        inicial={
          enDrive === null || enCorreo === null
            ? null
            : { correos: enCorreo, pdfs: enDrive }
        }
      />
      <ConError
        docs={conError.map((d) => ({ ...d, fecha: fechaHora(d.fecha) }))}
      />
      {filas.length === 0 ? (
        <Vacio>Todavía no se ha procesado ningún correo.</Vacio>
      ) : (
        <div className="overflow-x-auto">
          <table className="sv-table">
            <thead>
              <tr>
                <th>Recibido</th>
                <th>Remitente</th>
                <th>Asunto</th>
                <th>Estado</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((c) => (
                <tr key={c.id}>
                  <td className="sv-num whitespace-nowrap">
                    {fechaHora(c.recibidoEn)}
                  </td>
                  <td>{c.remitente}</td>
                  <td>{c.asunto}</td>
                  <td className="text-[12px]">
                    {c.estado}
                    {c.facturaIds.length > 0 && ` · ${c.facturaIds.length}`}
                  </td>
                  <td className="text-[12px] text-fg-secondary">{c.detalle}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
