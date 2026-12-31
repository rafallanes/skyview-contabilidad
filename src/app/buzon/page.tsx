import { ultimosCorreos } from "@/lib/consultas";
import { Cabecera, Vacio } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Buzon() {
  const filas = await ultimosCorreos();
  return (
    <>
      <Cabecera eyebrow="facturas@skyview.es" titulo="Buzón de facturas." />
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Cada 15 minutos se leen los correos con la etiqueta buzon/facturas. Los PDF se guardan en la carpeta de recibidas de la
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
