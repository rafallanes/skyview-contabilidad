import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import type { drive_v3, gmail_v1 } from "googleapis";
import { buzon, archivosDrive, facturas } from "@/db/schema";
import { gmail, drive } from "../google";
import { extraerFactura } from "../extraccion";
import { aFactura, registrarExtraida, type Db } from "../repositorio";
import { MAX_INTENTOS, anotarFallo, liberar, reservar } from "./intentos";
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

/** Máximo de PDF que se leen de un mismo correo: evita que un correo con cien adjuntos dispare el gasto. */
const MAX_PDF_POR_CORREO = 10;

/** Sube el PDF a la carpeta de recibidas de su sociedad y lo enlaza a la factura. */
async function subirPdf(
  db: Db,
  d: drive_v3.Drive,
  factura: {
    id: number;
    sociedadId: string;
    fecha: string;
    terceroNombre: string;
    numero: string;
  },
  pdf: Buffer,
  nombreOriginal: string,
) {
  const carpeta = await carpetaRecibidas(db, factura.sociedadId);
  if (!carpeta) return false;
  const subido = await d.files.create({
    requestBody: {
      name: nombreArchivo(factura.fecha, factura.terceroNombre, factura.numero),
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
    .where(eq(facturas.id, factura.id));
  await db
    .insert(archivosDrive)
    .values({
      driveFileId: fileId,
      sociedadId: factura.sociedadId,
      nombre: nombreOriginal,
      estado: "procesado",
      facturaId: factura.id,
    })
    .onConflictDoNothing();
  return true;
}

type Estado = "procesado" | "no_factura" | "duplicado" | "error";

async function procesarCorreo(
  db: Db,
  g: gmail_v1.Gmail,
  d: drive_v3.Drive,
  id: string,
  m: gmail_v1.Schema$Message,
) {
  const out = {
    estado: "no_factura" as Estado,
    ids: [] as number[],
    notas: [] as string[],
    creadas: 0,
    duplicadas: 0,
    revisar: false,
  };
  const todos = adjuntosPdf(m.payload);
  if (todos.length === 0) {
    out.notas.push("El correo no trae ningún PDF.");
    return out;
  }
  const pdfs = todos.slice(0, MAX_PDF_POR_CORREO);
  if (todos.length > pdfs.length)
    out.notas.push(
      `Trae ${todos.length} PDF; solo se leen los ${MAX_PDF_POR_CORREO} primeros. Sube el resto a Drive.`,
    );
  for (const a of pdfs) {
    const b64 =
      a.data ??
      (
        await g.users.messages.attachments.get({
          userId: "me",
          messageId: id,
          id: a.attachmentId!,
        })
      ).data.data!;
    const pdf = Buffer.from(b64, "base64url");
    const sha = shaDe(pdf);
    // Mismo PDF ya registrado (p. ej. subido antes a Drive): no se vuelve a leer.
    const previa = await facturaConMismoPdf(db, sha);
    if (previa) {
      out.duplicadas++;
      out.ids.push(previa);
      if (out.estado !== "procesado") out.estado = "duplicado";
      // Si la vez anterior falló la subida a Drive, se completa ahora.
      const [f] = await db
        .select()
        .from(facturas)
        .where(eq(facturas.id, previa));
      if (f && !f.driveFileId && f.direccion === "recibida")
        await subirPdf(db, d, f, pdf, a.nombre);
      continue;
    }
    const x = await extraerFactura(pdf, a.nombre);
    if (!x.es_factura) {
      out.notas.push(`${a.nombre}: no es una factura.`);
      continue;
    }
    let f: ReturnType<typeof aFactura>;
    try {
      f = aFactura(x, { origen: "buzon", pdfSha256: sha });
    } catch (e) {
      // Dato ilegible en este PDF (p. ej. la fecha): se anota y se sigue con los demás adjuntos.
      out.notas.push(`${a.nombre}: ${(e as Error).message}`);
      out.estado = out.estado === "procesado" ? "procesado" : "error";
      continue;
    }
    if ("ajena" in f) {
      out.notas.push(`${a.nombre}: ${f.ajena}`);
      out.estado = "error";
      continue;
    }
    const r = await registrarExtraida(db, x, {
      origen: "buzon",
      pdfSha256: sha,
    });
    if (r.estado === "duplicada") {
      out.duplicadas++;
      out.ids.push(r.id);
      if (out.estado !== "procesado") out.estado = "duplicado";
      continue;
    }
    if (r.estado !== "creada") continue;
    out.creadas++;
    out.ids.push(r.id);
    out.estado = "procesado";
    if (r.revisar) out.revisar = true;
    if (f.direccion !== "recibida") continue;
    const subido = await subirPdf(
      db,
      d,
      {
        id: r.id,
        sociedadId: f.sociedadId,
        fecha: f.fecha as string,
        terceroNombre: f.terceroNombre,
        numero: f.numero,
      },
      pdf,
      a.nombre,
    );
    if (!subido)
      out.notas.push(
        `${a.nombre}: la sociedad no tiene carpeta de recibidas en Drive; el PDF sigue en el correo.`,
      );
  }
  return out;
}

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
    // Si otro proceso (el cron, otra pestaña) ya lo está leyendo, se salta.
    const clave = `correo:${ref.id}`;
    const intento = await reservar(db, clave);
    if (intento === null) continue;
    resumen.correos++;
    let base = {
      gmailMessageId: ref.id,
      buzon: "facturas" as const,
      remitente: null as string | null,
      asunto: null as string | null,
      recibidoEn: null as Date | null,
    };
    try {
      const { data: m } = await g.users.messages.get({
        userId: "me",
        id: ref.id,
        format: "full",
      });
      base = {
        ...base,
        remitente: cabecera(m, "From"),
        asunto: cabecera(m, "Subject"),
        recibidoEn: m.internalDate ? new Date(Number(m.internalDate)) : null,
      };
      const r = await procesarCorreo(db, g, d, ref.id, m);
      resumen.creadas += r.creadas;
      resumen.duplicadas += r.duplicadas;
      if (r.estado === "no_factura") resumen.noFactura++;
      resumen.items.push({
        origen: "correo",
        nombre: base.asunto ?? "(sin asunto)",
        resultado:
          r.estado === "procesado"
            ? r.revisar
              ? "a revisar"
              : "nueva"
            : r.estado === "duplicado"
              ? "repetida"
              : r.estado === "no_factura"
                ? "no es factura"
                : "error",
        detalle: r.notas.join(" ") || undefined,
      });
      await db
        .insert(buzon)
        .values({
          ...base,
          estado: r.estado,
          facturaIds: r.ids,
          detalle: r.notas.join(" ") || null,
        })
        .onConflictDoNothing();
      await g.users.messages.modify({
        userId: "me",
        id: ref.id,
        requestBody: { addLabelIds: [procesado] },
      });
      await liberar(db, clave);
    } catch (e) {
      const msg = (e as Error).message.slice(0, 300);
      const agotado = intento >= MAX_INTENTOS;
      if (agotado) {
        // Tras varios fallos se deja de reintentar (y de pagar la lectura): queda visible en el Buzón.
        await db
          .insert(buzon)
          .values({ ...base, estado: "error", detalle: msg })
          .onConflictDoNothing();
        await g.users.messages
          .modify({
            userId: "me",
            id: ref.id,
            requestBody: { addLabelIds: [procesado] },
          })
          .catch(() => undefined);
        await liberar(db, clave);
      } else await anotarFallo(db, clave, msg);
      resumen.errores.push(`${base.asunto ?? ref.id}: ${msg}`);
      resumen.items.push({
        id: ref.id,
        origen: "correo",
        nombre: base.asunto ?? ref.id,
        resultado: "error",
        detalle: agotado
          ? `${msg} Tras ${MAX_INTENTOS} intentos no se reintenta solo.`
          : msg,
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
    maxResults: 500,
  });
  // resultSizeEstimate es solo una estimación de Gmail: se cuentan los mensajes reales.
  return data.messages?.length ?? 0;
}

/** Quita la etiqueta de procesado para que el correo vuelva a la cola. */
export async function quitarProcesado(messageId: string) {
  const g = gmail();
  const procesado = await idEtiqueta(g, ETIQUETA_PROCESADO, true);
  await g.users.messages.modify({ userId: "me", id: messageId, requestBody: { removeLabelIds: [procesado] } });
}
