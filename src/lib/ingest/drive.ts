import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { archivosDrive, sociedades } from "@/db/schema";
import { drive } from "../google";
import { extraerFactura } from "../extraccion";
import { registrarExtraida, type Db } from "../repositorio";

export type ResumenIngesta = {
  revisados: number;
  creadas: number;
  duplicadas: number;
  noFactura: number;
  errores: string[];
};

const nuevoResumen = (): ResumenIngesta => ({
  revisados: 0,
  creadas: 0,
  duplicadas: 0,
  noFactura: 0,
  errores: [],
});

/**
 * Lee los PDF nuevos de las carpetas de recibidas de cada sociedad.
 * `limite` acota el trabajo por ejecución para no pasarse del tiempo de la función.
 */
export async function ingestarDrive(
  db: Db,
  limite = 15,
): Promise<ResumenIngesta> {
  const r = nuevoResumen();
  const d = drive();
  const vistos = new Set(
    (
      await db.select({ id: archivosDrive.driveFileId }).from(archivosDrive)
    ).map((x) => x.id),
  );
  const socs = (await db.select().from(sociedades)).filter(
    (s) => s.activa && s.driveRecibidas,
  );

  for (const s of socs) {
    // Recorre la carpeta y sus subcarpetas: la gestoría puede clasificar los PDF en ellas.
    const pendientes = [s.driveRecibidas!];
    for (
      let carpeta = pendientes.shift();
      carpeta;
      carpeta = pendientes.shift()
    ) {
      let pageToken: string | undefined;
      do {
        const { data } = await d.files.list({
          q: `'${carpeta}' in parents and (mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.folder') and trashed = false`,
          fields: "nextPageToken, files(id, name, mimeType)",
          pageSize: 200,
          pageToken,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        });
        for (const f of data.files ?? []) {
          if (f.mimeType === "application/vnd.google-apps.folder") {
            if (f.id) pendientes.push(f.id);
            continue;
          }
          if (!f.id || vistos.has(f.id)) continue;
          if (r.revisados >= limite) return r;
          r.revisados++;
          try {
            const res = await d.files.get(
              { fileId: f.id, alt: "media", supportsAllDrives: true },
              { responseType: "arraybuffer" },
            );
            const pdf = Buffer.from(res.data as ArrayBuffer);
            const x = await extraerFactura(pdf, f.name ?? f.id);
            if (!x.es_factura) {
              r.noFactura++;
              await db
                .insert(archivosDrive)
                .values({
                  driveFileId: f.id,
                  sociedadId: s.id,
                  nombre: f.name ?? "",
                  estado: "no_factura",
                  detalle: x.dudas,
                });
              continue;
            }
            const sha = createHash("sha256").update(pdf).digest("hex");
            const out = await registrarExtraida(db, x, {
              origen: "drive",
              driveFileId: f.id,
              pdfSha256: sha,
            });
            const estado =
              out.estado === "creada"
                ? "procesado"
                : out.estado === "duplicada"
                  ? "duplicado"
                  : "error";
            if (out.estado === "creada") r.creadas++;
            if (out.estado === "duplicada") r.duplicadas++;
            if (out.estado === "ajena")
              r.errores.push(`${f.name}: ${out.motivo}`);
            await db.insert(archivosDrive).values({
              driveFileId: f.id,
              sociedadId: s.id,
              nombre: f.name ?? "",
              estado,
              facturaId: "id" in out ? out.id : null,
              detalle: out.estado === "ajena" ? out.motivo : null,
            });
          } catch (e) {
            // No se marca como visto: se reintenta en la siguiente ejecución.
            r.errores.push(`${f.name}: ${(e as Error).message}`);
          }
        }
        pageToken = data.nextPageToken ?? undefined;
      } while (pageToken);
    }
  }
  return r;
}

export async function carpetaRecibidas(db: Db, sociedadId: string) {
  const [s] = await db
    .select()
    .from(sociedades)
    .where(eq(sociedades.id, sociedadId));
  return s?.driveRecibidas ?? null;
}
