import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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
  let error = "";
  try {
    await ingestarBuzonFacturas(d);
    await ingestarDrive(d);
  } catch (e) {
    console.error(e);
    error = explicarError(e);
  }
  revalidatePath("/buzon");
  revalidatePath("/");
  redirect(error ? `/buzon?error=${encodeURIComponent(error)}` : "/buzon?ok=1");
}

function explicarError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes("invalid_client")) return "Google rechaza GOOGLE_CLIENT_ID o GOOGLE_CLIENT_SECRET. Revisa que sean los del mismo cliente OAuth con el que se generó el refresh token.";
  if (m.includes("invalid_grant")) return "El GOOGLE_REFRESH_TOKEN ha caducado o se revocó. Genera uno nuevo en OAuth Playground.";
  if (m.startsWith("Faltan")) return m;
  return `Error al procesar: ${m.slice(0, 200)}`;
}

export default async function Buzon({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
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
      {error && <p role="alert" className="sv-card mb-6 border-onyx">{error}</p>}
      {ok && !error && <p className="mb-6 text-fg-secondary">Procesado. Abajo, lo último que ha entrado.</p>}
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
