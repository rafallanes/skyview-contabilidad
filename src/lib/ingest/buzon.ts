import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import type { gmail_v1 } from "googleapis";
import { buzon, archivosDrive, facturas } from "@/db/schema";
import { gmail, drive } from "../google";
import { extraerFactura } from "../extraccion";
import { aFactura, registrar, type Db } from "../repositorio";
import {
  carpetaRecibidas,
  facturaConMismoPdf,
  shaDe,
  type ItemIngesta,
} from "./drive";

export const ETIQUETA_FACTURAS = "buzon/facturas";
export const ETIQUETA_PROCESADO = "buzon/procesado";

type Adjunto = { nombre: string; attachmentId?: string; data?: string };

function adjuntosPdf(
  part: gmail_v1.Schema$MessagePart | undefined,
  out: Adjunto[] = [],
): Adjunto[] {
  if (!part) return out;
  const esPdf =
    part.mimeType === "application/pdf" ||
    part.filename?.toLowerCase().endsWith(".pdf");
  if (esPdf && (part.body?.attachmentId || part.body?.data)) {
    out.push({
      nombre: part.filename || "factura.pdf",
      attachmentId: part.body?.attachmentId ?? undefined,
      data: part.body?.data ?? undefined,
    });
  }
  for (const p of part.parts ?? []) adjuntosPdf(p, out);
  return out;
}

const cabecera = (m: gmail_v1.Schema$Message, n: string) =>
  m.payload?.headers?.find((h) => h.name?.toLowerCase() === n.toLowerCase())
    ?.value ?? null;

async function idEtiqueta(g: gmail_v1.Gmail, nombre: string, crear: boolean) {
  const { data } = await g.users.labels.list({ userId: "me" });
  const l = data.labels?.find(
    (x) => x.name?.toLowerCase() === nombre.toLowerCase(),
  );
  if (l?.id) return l.id;
  if (!crear) throw new Error(`No existe la etiqueta ${nombre} en Gmail`);
  const { data: nueva } = await g.users.labels.create({
    userId: "me",
    requestBody: { name: nombre },
  });
  return nueva.id!;
}

const nombreArchivo = (fecha: string, tercero: string, numero: string) =>
  `${fecha} ${tercero} ${numero}`.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 150) +
  ".pdf";

/**
 * Procesa los correos de facturas@: extrae cada PDF, lo guarda en la carpeta de
 * recibidas de la sociedad que corresponda, lo registra y etiqueta el correo como procesado.
 */
export async function ingestarBuzonFacturas(
  db: Db,
  limite = 10,
  hasta = Date.now() + 120_000,
  saltar: string[] = [],
) {
  const g = gmail();
  const d = drive();
  const etiqueta = await idEtiqueta(g, ETIQUETA_FACTURAS, false);
  const procesado = await idEtiqueta(g, ETIQUETA_PROCESADO, true);
  const { data } = await g.users.messages.list({
    userId: "me",
    labelIds: [etiqueta],
    q: `-label:${ETIQUETA_PROCESADO.replace("/", "-")}`,
    maxResults: limite + saltar.length,
  });
  const resumen = {
    correos: 0,
    creadas: 0,
    duplicadas: 0,
    noFactura: 0,
    errores: [] as string[],
    items: [] as ItemIngesta[],
  };

  for (const ref of (data.messages ?? [])
    .filter((m) => !m.id || !saltar.includes(m.id))
    .slice(0, limite)) {
    if (!ref.id) continue;
    if (Date.now() > hasta) break;
    const [ya] = await db
      .select({ id: buzon.id })
      .from(buzon)
      .where(eq(buzon.gmailMessageId, ref.id));
    if (ya) {
      await g.users.messages.modify({
        userId: "me",
        id: ref.id,
        requestBody: { addLabelIds: [procesado] },
      });
      continue;
    }
    resumen.correos++;
    const { data: m } = await g.users.messages.get({
      userId: "me",
      id: ref.id,
      format: "full",
    });
    const base = {
      gmailMessageId: ref.id,
      buzon: "facturas" as const,
      remitente: cabecera(m, "From"),
      asunto: cabecera(m, "Subject"),
      recibidoEn: m.internalDate ? new Date(Number(m.internalDate)) : null,
    };
    try {
      const pdfs = adjuntosPdf(m.payload);
      if (pdfs.length === 0) {
        resumen.noFactura++;
        resumen.items.push({
          origen: "correo",
          nombre: base.asunto ?? "(sin asunto)",
          resultado: "no es factura",
          detalle: "El correo no trae ningún PDF.",
        });
        await db.insert(buzon).values({
          ...base,
          estado: "no_factura",
          detalle: "El correo no trae ningún PDF.",
        });
      } else {
        const ids: number[] = [];
        const notas: string[] = [];
        let estado: "procesado" | "no_factura" | "duplicado" | "error" =
          "no_factura";
        for (const a of pdfs) {
          const b64 =
            a.data ??
            (
              await g.users.messages.attachments.get({
                userId: "me",
                messageId: ref.id,
                id: a.attachmentId!,
              })
            ).data.data!;
          const pdf = Buffer.from(b64, "base64url");
          const sha = shaDe(pdf);
          // Mismo PDF ya registrado (p. ej. subido antes a Drive): no se vuelve a leer.
          const previa = await facturaConMismoPdf(db, sha);
          if (previa) {
            resumen.duplicadas++;
            ids.push(previa);
            if (estado !== "procesado") estado = "duplicado";
            continue;
          }
          const x = await extraerFactura(pdf, a.nombre);
          if (!x.es_factura) {
            notas.push(`${a.nombre}: no es una factura.`);
            continue;
          }
          const f = aFactura(x, { origen: "buzon", pdfSha256: sha });
          if ("ajena" in f) {
            notas.push(`${a.nombre}: ${f.ajena}`);
            estado = "error";
            continue;
          }
          // Solo se sube a Drive si la factura es nueva y la sociedad tiene carpeta.
          const prueba = await registrar(db, { ...f, driveFileId: null });
          if (prueba.estado === "duplicada") {
            resumen.duplicadas++;
            ids.push(prueba.id);
            if (estado !== "procesado") estado = "duplicado";
            continue;
          }
          if (prueba.estado !== "creada") continue;
          resumen.creadas++;
          ids.push(prueba.id);
          estado = "procesado";
          const carpeta =
            f.direccion === "recibida"
              ? await carpetaRecibidas(db, f.sociedadId)
              : null;
          if (carpeta) {
            const subido = await d.files.create({
              requestBody: {
                name: nombreArchivo(
                  f.fecha as string,
                  f.terceroNombre,
                  f.numero,
                ),
                parents: [carpeta],
              },
              media: { mimeType: "application/pdf", body: Readable.from(pdf) },
              fields: "id",
              supportsAllDrives: true,
            });
            const fileId = subido.data.id!;
            await db
              .update(facturas)
              .set({ driveFileId: fileId })
              .where(eq(facturas.id, prueba.id));
            await db
              .insert(archivosDrive)
              .values({
                driveFileId: fileId,
                sociedadId: f.sociedadId,
                nombre: a.nombre,
                estado: "procesado",
                facturaId: prueba.id,
              })
              .onConflictDoNothing();
          } else {
            notas.push(
              `${a.nombre}: la sociedad no tiene carpeta de recibidas en Drive; el PDF sigue en el correo.`,
            );
          }
        }
        if (estado === "no_factura") resumen.noFactura++;
        resumen.items.push({
          origen: "correo",
          nombre: base.asunto ?? "(sin asunto)",
          resultado:
            estado === "procesado"
              ? "nueva"
              : estado === "duplicado"
                ? "repetida"
                : estado === "no_factura"
                  ? "no es factura"
                  : "error",
          detalle: notas.join(" ") || undefined,
        });
        await db.insert(buzon).values({
          ...base,
          estado,
          facturaIds: ids,
          detalle: notas.join(" ") || null,
        });
      }
      await g.users.messages.modify({
        userId: "me",
        id: ref.id,
        requestBody: { addLabelIds: [procesado] },
      });
    } catch (e) {
      // Sin etiqueta de procesado: se reintenta en la siguiente ejecución.
      resumen.errores.push(`${base.asunto ?? ref.id}: ${(e as Error).message}`);
      resumen.items.push({
        id: ref.id,
        origen: "correo",
        nombre: base.asunto ?? ref.id,
        resultado: "error",
        detalle: (e as Error).message.slice(0, 200),
      });
    }
  }
  return resumen;
}

/** Correos con la etiqueta de facturas que aún no se han procesado. */
export async function correosPendientes() {
  const g = gmail();
  const { data } = await g.users.messages.list({
    userId: "me",
    q: `label:${ETIQUETA_FACTURAS.replace("/", "-")} -label:${ETIQUETA_PROCESADO.replace("/", "-")}`,
    maxResults: 100,
  });
  return data.resultSizeEstimate ?? data.messages?.length ?? 0;
}
