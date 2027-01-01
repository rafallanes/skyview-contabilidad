import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { correosPendientes, ingestarBuzonFacturas } from "@/lib/ingest/buzon";
import {
  ingestarDrive,
  pdfsPendientes,
  PRESUPUESTO_MS,
} from "@/lib/ingest/drive";
import { ultimosCorreos } from "@/lib/consultas";
import { Cabecera, Vacio } from "@/components/ui";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function procesarAhora(): Promise<void> {
  "use server";
  const d = db() as unknown as Db;
  let error = "";
  let resumen = "";
  const hasta = Date.now() + PRESUPUESTO_MS;
  try {
    const b = await ingestarBuzonFacturas(d, 25, Date.now() + 90_000);
    const r = await ingestarDrive(d, hasta);
    resumen = `Correos leídos: ${b.correos}. Facturas nuevas: ${b.creadas + r.creadas}. Repetidas: ${b.duplicadas + r.duplicadas}. No eran factura: ${b.noFactura + r.noFactura}.`;
    const errores = [...b.errores, ...r.errores];
    if (errores.length)
      resumen += ` Con problema: ${errores.length} (${errores.slice(0, 3).join(" · ").slice(0, 300)}).`;
  } catch (e) {
    console.error(e);
    error = explicarError(e);
  }
  revalidatePath("/buzon");
  revalidatePath("/");
  redirect(
    error
      ? `/buzon?error=${encodeURIComponent(error)}`
      : `/buzon?ok=${encodeURIComponent(resumen)}`,
  );
}

function explicarError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes("invalid_client"))
    return "Google rechaza GOOGLE_CLIENT_ID o GOOGLE_CLIENT_SECRET. Revisa que sean los del mismo cliente OAuth con el que se generó el refresh token.";
  if (m.includes("invalid_grant"))
    return "El GOOGLE_REFRESH_TOKEN ha caducado o se revocó. Genera uno nuevo en OAuth Playground.";
  if (m.startsWith("Faltan")) return m;
  return `Error al procesar: ${m.slice(0, 200)}`;
}

export default async function Buzon({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { error, ok } = await searchParams;
  const filas = await ultimosCorreos();
  const d = db() as unknown as Db;
  const [enDrive, enCorreo] = await Promise.all([
    pdfsPendientes(d)
      .then((x) => x.length)
      .catch(() => null),
    correosPendientes().catch(() => null),
  ]);
  const quedan = (enDrive ?? 0) + (enCorreo ?? 0);
  return (
    <>
      <Cabecera eyebrow="facturas@skyview.es" titulo="Buzón de facturas.">
        <form action={procesarAhora}>
          <button className="sv-btn sv-btn-primary">Procesar ahora</button>
        </form>
      </Cabecera>
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Cada día a las 7:00 (o al pulsar «Procesar ahora») se leen los correos
        con la etiqueta buzon/facturas. Los PDF se guardan en la carpeta de
        recibidas de la sociedad del destinatario y el correo queda marcado con
        buzon/procesado.
      </p>
      {error && (
        <p role="alert" className="sv-card mb-6 border-onyx">
          {error}
        </p>
      )}
      {ok && !error && (
        <p className="sv-card mb-6">{ok === "1" ? "Procesado." : ok}</p>
      )}
      {enDrive !== null && (
        <p className="mb-6">
          <span className="sv-num">{quedan}</span> por leer:{" "}
          <span className="sv-num">{enCorreo ?? "?"}</span> correos y{" "}
          <span className="sv-num">{enDrive}</span> PDF en Drive.
          {quedan > 0
            ? " Cada pasada lee unos 20 PDF en 4 minutos; pulsa «Procesar ahora» hasta que llegue a 0."
            : " Todo al día."}
        </p>
      )}
      {filas.length === 0 ? (
        <Vacio>Todavía no se ha procesado ningún correo.</Vacio>
      ) : (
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
                  {c.recibidoEn?.toISOString().slice(0, 16).replace("T", " ")}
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
      )}
    </>
  );
}
