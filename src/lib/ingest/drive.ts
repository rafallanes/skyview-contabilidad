import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { archivosDrive, facturas, sociedades } from "@/db/schema";
import type { drive_v3 } from "googleapis";
import { drive } from "../google";
import { extraerFactura } from "../extraccion";
import { registrarExtraida, type Db } from "../repositorio";
import { MAX_INTENTOS, anotarFallo, liberar, reservar } from "./intentos";
import { carpetasGestionadas } from "../orden/carpetas";
import { ordenarUna } from "../orden/sincronizar";

/** Una línea del registro que ve el usuario mientras se procesa. */
export type ItemIngesta = {
  /** Id del archivo de Drive o del correo, para poder saltarlo en la siguiente tanda. */
  id?: string;
  origen: "correo" | "drive";
  nombre: string;
  resultado: "nueva" | "a revisar" | "repetida" | "no es factura" | "error";
  detalle?: string;
};

export type ResumenIngesta = {
  items: ItemIngesta[];
  revisados: number;
  creadas: number;
  duplicadas: number;
  noFactura: number;
  pendientes: number;
  errores: string[];
};

type Pdf = { id: string; nombre: string; sociedadId: string };

/** Tiempo máximo de trabajo por pasada: deja margen sobre los 300 s de la función. */
export const PRESUPUESTO_MS = 240_000;
const EN_PARALELO = 4;

export const shaDe = (pdf: Buffer) =>
  createHash("sha256").update(pdf).digest("hex");

/** Id de la factura que ya tiene ese mismo PDF, si existe: evita pagar otra lectura. */
export async function facturaConMismoPdf(db: Db, sha: string) {
  const [f] = await db
    .select({ id: facturas.id })
    .from(facturas)
    .where(eq(facturas.pdfSha256, sha));
  return f?.id ?? null;
}

/** PDF de las carpetas de recibidas (y sus subcarpetas) que aún no se han leído. */
export async function pdfsPendientes(db: Db, d: drive_v3.Drive = drive()): Promise<Pdf[]> {
  const vistos = new Set(
    (
      await db.select({ id: archivosDrive.driveFileId }).from(archivosDrive)
    ).map((x) => x.id),
  );
  const socs = (await db.select().from(sociedades)).filter(
    (s) => s.activa && s.driveRecibidas,
  );
  const out: Pdf[] = [];
  // Las carpetas que ordena la app no se recorren: lo que hay en ellas ya está registrado.
  const { gestionadas, entradas } = await carpetasGestionadas(db);
  for (const s of socs) {
    const carpetas = [
      s.driveRecibidas!,
      ...(entradas.has(s.id) ? [entradas.get(s.id)!] : []),
    ];
    const recorridas = new Set<string>();
    for (let c = carpetas.shift(); c; c = carpetas.shift()) {
      if (recorridas.has(c) || gestionadas.has(c)) continue;
      recorridas.add(c);
      let pageToken: string | undefined;
      do {
        const { data } = await d.files.list({
          q: `'${c}' in parents and (mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.folder') and trashed = false`,
          fields: "nextPageToken, files(id, name, mimeType)",
          pageSize: 200,
          pageToken,
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        });
        for (const f of data.files ?? []) {
          if (!f.id) continue;
          if (f.mimeType === "application/vnd.google-apps.folder")
            carpetas.push(f.id);
          else if (!vistos.has(f.id))
            out.push({ id: f.id, nombre: f.name ?? f.id, sociedadId: s.id });
        }
        pageToken = data.nextPageToken ?? undefined;
      } while (pageToken);
    }
  }
  return out;
}

async function leerUno(db: Db, f: Pdf, r: ResumenIngesta) {
  const d = drive();
  const res = await d.files.get(
    { fileId: f.id, alt: "media", supportsAllDrives: true },
    { responseType: "arraybuffer" },
  );
  const pdf = Buffer.from(res.data as ArrayBuffer);
  const sha = shaDe(pdf);
  const fila = {
    driveFileId: f.id,
    sociedadId: f.sociedadId,
    nombre: f.nombre,
  };

  const previa = await facturaConMismoPdf(db, sha);
  if (previa) {
    r.duplicadas++;
    r.items.push({ origen: "drive", nombre: f.nombre, resultado: "repetida" });
    await db
      .insert(archivosDrive)
      .values({ ...fila, estado: "duplicado", facturaId: previa })
      .onConflictDoNothing();
    return;
  }
  const x = await extraerFactura(pdf, f.nombre);
  if (!x.es_factura) {
    r.noFactura++;
    r.items.push({
      origen: "drive",
      nombre: f.nombre,
      resultado: "no es factura",
      detalle: x.dudas || undefined,
    });
    await db
      .insert(archivosDrive)
      .values({ ...fila, estado: "no_factura", detalle: x.dudas })
      .onConflictDoNothing();
    return;
  }
  const out = await registrarExtraida(db, x, {
    origen: "drive",
    driveFileId: f.id,
    pdfSha256: sha,
  });
  if (out.estado === "creada") {
    r.creadas++;
    // Se renombra y se mueve a su trimestre al momento.
    await ordenarUna(db, d, out.id);
  }
  if (out.estado === "duplicada") r.duplicadas++;
  if (out.estado === "ajena") r.errores.push(`${f.nombre}: ${out.motivo}`);
  r.items.push({
    origen: "drive",
    nombre: f.nombre,
    resultado:
      out.estado === "creada"
        ? out.revisar
          ? "a revisar"
          : "nueva"
        : out.estado === "duplicada"
          ? "repetida"
          : "error",
    detalle: out.estado === "ajena" ? out.motivo : undefined,
  });
  await db
    .insert(archivosDrive)
    .values({
      ...fila,
      estado:
        out.estado === "creada"
          ? "procesado"
          : out.estado === "duplicada"
            ? "duplicado"
            : "error",
      facturaId: "id" in out ? out.id : null,
      detalle: out.estado === "ajena" ? out.motivo : null,
    })
    .onConflictDoNothing();
}

/**
 * Lee los PDF nuevos de las carpetas de recibidas, varios a la vez, hasta agotar
 * el tiempo de la pasada. Lo que no da tiempo queda para la siguiente.
 */
export async function ingestarDrive(
  db: Db,
  hasta = Date.now() + PRESUPUESTO_MS,
  maxItems = Infinity,
  saltar: string[] = [],
): Promise<ResumenIngesta> {
  const cola = (await pdfsPendientes(db)).filter((f) => !saltar.includes(f.id));
  const r: ResumenIngesta = {
    items: [],
    revisados: 0,
    creadas: 0,
    duplicadas: 0,
    noFactura: 0,
    pendientes: 0,
    errores: [],
  };
  const trabajador = async () => {
    for (let f = cola.shift(); f; f = cola.shift()) {
      // Cada lectura tarda hasta ~60 s: no se empieza una que no vaya a terminar.
      if (r.revisados >= maxItems || Date.now() > hasta - 60_000) {
        cola.unshift(f);
        return;
      }
      // Si otro proceso (el cron, otra pestaña) ya lo está leyendo, se salta.
      const clave = `drive:${f.id}`;
      const intento = await reservar(db, clave);
      if (intento === null) continue;
      r.revisados++;
      try {
        await leerUno(db, f, r);
        await liberar(db, clave);
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        const agotado = intento >= MAX_INTENTOS;
        if (agotado) {
          // Tras varios fallos se deja de reintentar (y de pagar la lectura): queda visible en el Buzón.
          await db
            .insert(archivosDrive)
            .values({
              driveFileId: f.id,
              sociedadId: f.sociedadId,
              nombre: f.nombre,
              estado: "error",
              detalle: msg,
            })
            .onConflictDoNothing();
          await liberar(db, clave);
        } else await anotarFallo(db, clave, msg);
        r.errores.push(`${f.nombre}: ${msg}`);
        r.items.push({
          id: f.id,
          origen: "drive",
          nombre: f.nombre,
          resultado: "error",
          detalle: agotado
            ? `${msg} Tras ${MAX_INTENTOS} intentos no se reintenta solo.`
            : msg,
        });
      }
    }
  };
  await Promise.all(Array.from({ length: EN_PARALELO }, trabajador));
  r.pendientes = cola.length;
  return r;
}

export async function carpetaRecibidas(db: Db, sociedadId: string) {
  const [s] = await db
    .select()
    .from(sociedades)
    .where(eq(sociedades.id, sociedadId));
  return s?.driveRecibidas ?? null;
}
