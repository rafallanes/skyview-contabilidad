import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { drive_v3 } from "googleapis";
import {
  archivosDrive,
  carpetasDrive,
  facturas,
  indicesDrive,
  sociedades,
  type Factura,
  type Incidencia,
  type Sociedad,
} from "@/db/schema";
import { excelTrimestre } from "../exportar";
import type { Db } from "../repositorio";
import { ANIO_ESTRUCTURA_NUEVA, Carpetas, depurarCarpetas } from "./carpetas";

const OPC = { supportsAllDrives: true } as const;
const HOJA = "application/vnd.google-apps.spreadsheet";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Nombre normalizado del PDF: «fecha tercero número.pdf». */
export const nombrePdf = (
  f: Pick<Factura, "fecha" | "terceroNombre" | "numero">,
) =>
  `${f.fecha} ${f.terceroNombre} ${f.numero}`
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 150) + ".pdf";

const tipoDestino = (f: Pick<Factura, "direccion" | "estadoPago">) =>
  f.estadoPago === "anulada"
    ? "descartada"
    : f.direccion === "emitida"
      ? "emitida"
      : "recibida";

/** Datos con los que la app marca cada PDF en Drive, para encontrarlo aunque lo muevan. */
const marca = (facturaId: number) => ({
  sv: "factura",
  svFactura: String(facturaId),
});

type Marcado = { name: string; parents: string[]; factura: string };

/**
 * Pone el PDF de una factura en su carpeta, con su nombre y su marca. Devuelve lo que ha
 * hecho o la incidencia si el PDF ya no está en Drive.
 */
export async function ordenarFactura(
  db: Db,
  d: drive_v3.Drive,
  c: Carpetas,
  s: Sociedad,
  f: Factura,
  marcado?: Marcado,
): Promise<"ok" | "movida" | Incidencia> {
  const carpeta = await c.destino(s, f.fecha, tipoDestino(f));
  const nombre = nombrePdf(f);
  const huella = `${carpeta}|${nombre}`;
  if (
    marcado &&
    marcado.name === nombre &&
    marcado.parents.includes(carpeta) &&
    marcado.factura === String(f.id)
  ) {
    if (f.driveOrden !== huella)
      await db
        .update(facturas)
        .set({ driveOrden: huella })
        .where(eq(facturas.id, f.id));
    return "ok";
  }
  const base = {
    sociedadId: s.id,
    facturaId: f.id,
    fileId: f.driveFileId!,
    detalle: "",
  };
  let actual: drive_v3.Schema$File;
  try {
    actual = (
      await d.files.get({
        fileId: f.driveFileId!,
        fields: "id, name, parents, trashed",
        ...OPC,
      })
    ).data;
  } catch (e) {
    if ((e as { code?: number }).code === 404)
      return {
        ...base,
        tipo: "pdf_borrado",
        detalle: `${f.numero} (${f.terceroNombre}): el PDF se ha borrado de Drive.`,
      };
    throw e;
  }
  if (actual.trashed)
    return {
      ...base,
      tipo: "pdf_papelera",
      detalle: `${f.numero} (${f.terceroNombre}): el PDF está en la papelera de Drive.`,
    };
  const quitar = (actual.parents ?? []).filter((p) => p !== carpeta);
  await d.files.update({
    fileId: f.driveFileId!,
    addParents: actual.parents?.includes(carpeta) ? undefined : carpeta,
    removeParents: quitar.length ? quitar.join(",") : undefined,
    requestBody: { name: nombre, appProperties: marca(f.id) },
    ...OPC,
  });
  await db
    .update(facturas)
    .set({ driveOrden: huella })
    .where(eq(facturas.id, f.id));
  return "movida";
}

/** Sube un PDF nuevo directamente a su carpeta, con su nombre y su marca. */
export async function subirOrdenado(
  db: Db,
  d: drive_v3.Drive,
  s: Sociedad,
  f: Factura,
  pdf: Buffer,
) {
  const c = new Carpetas(db, d);
  const carpeta = await c.destino(s, f.fecha, tipoDestino(f));
  const nombre = nombrePdf(f);
  const { data } = await d.files.create({
    requestBody: {
      name: nombre,
      parents: [carpeta],
      appProperties: marca(f.id),
    },
    media: { mimeType: "application/pdf", body: Readable.from(pdf) },
    fields: "id",
    ...OPC,
  });
  await db
    .update(facturas)
    .set({ driveFileId: data.id!, driveOrden: `${carpeta}|${nombre}` })
    .where(eq(facturas.id, f.id));
  return data.id!;
}

/** Ordena una sola factura al momento (tras leerla o descartarla). Si falla, lo hará la pasada diaria. */
export async function ordenarUna(db: Db, d: drive_v3.Drive, facturaId: number) {
  try {
    const [f] = await db
      .select()
      .from(facturas)
      .where(eq(facturas.id, facturaId));
    if (!f?.driveFileId) return;
    const [s] = await db
      .select()
      .from(sociedades)
      .where(eq(sociedades.id, f.sociedadId));
    if (s) await ordenarFactura(db, d, new Carpetas(db, d), s, f);
  } catch (e) {
    console.error("ordenarUna", facturaId, e);
  }
}

async function listar(d: drive_v3.Drive, q: string, fields: string) {
  const out: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined;
  do {
    const { data } = await d.files.list({
      q,
      fields: `nextPageToken, files(${fields})`,
      pageSize: 1000,
      pageToken,
      ...OPC,
      includeItemsFromAllDrives: true,
    });
    out.push(...(data.files ?? []));
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  return out;
}

export type ResultadoOrden = {
  facturas: number;
  enOrden: number;
  movidas: number;
  apartados: number;
  indices: number;
  pendientes: number;
  incidencias: Incidencia[];
};

/**
 * Pasada completa: comprueba que cada factura tiene su PDF en Drive, en su carpeta y con su
 * nombre (y lo corrige si no), aparta lo que no es contable de las carpetas de entrada, avisa de
 * los PDF que están en las carpetas ordenadas sin factura en la app y regenera los índices.
 * Si se acaba el tiempo, lo que falte se hace en la siguiente pasada.
 */
export async function ordenarDrive(
  db: Db,
  d: drive_v3.Drive,
  hasta = Date.now() + 240_000,
): Promise<ResultadoOrden> {
  const r: ResultadoOrden = {
    facturas: 0,
    enOrden: 0,
    movidas: 0,
    apartados: 0,
    indices: 0,
    pendientes: 0,
    incidencias: [],
  };
  await depurarCarpetas(db, d);
  const c = new Carpetas(db, d);
  const socs = (await db.select().from(sociedades)).filter((s) => s.activa);
  const porId = new Map(socs.map((s) => [s.id, s]));
  // Las carpetas de entrada existen desde el primer día, para que se vean en Drive.
  for (const s of socs) await c.entrada(s);

  // 1. Facturas y sus PDF.
  const marcados = new Map<string, Marcado>(
    (
      await listar(
        d,
        "appProperties has { key='sv' and value='factura' } and trashed = false",
        "id, name, parents, appProperties",
      )
    ).map((f) => [
      f.id!,
      {
        name: f.name ?? "",
        parents: f.parents ?? [],
        factura: f.appProperties?.svFactura ?? "",
      },
    ]),
  );
  const todas = (await db.select().from(facturas)).filter((f) =>
    porId.has(f.sociedadId),
  );
  r.facturas = todas.length;
  const sinPdf = new Map<string, number>();
  for (const f of todas) {
    if (f.driveFileId) continue;
    if (f.estadoPago === "anulada") continue;
    const k = `${f.sociedadId}|${f.direccion}`;
    sinPdf.set(k, (sinPdf.get(k) ?? 0) + 1);
  }
  for (const [k, n] of sinPdf) {
    const [soc, dir] = k.split("|");
    r.incidencias.push({
      tipo: "sin_pdf",
      sociedadId: soc,
      detalle: `${porId.get(soc)?.nombre}: ${n} ${dir === "emitida" ? (n === 1 ? "emitida" : "emitidas") : n === 1 ? "recibida" : "recibidas"} sin PDF en Drive.`,
    });
  }
  // Dos facturas no pueden compartir PDF: la segunda se queda sin ordenar y se avisa.
  const usados = new Set<string>();
  const cola = todas.filter((f) => {
    if (!f.driveFileId) return false;
    if (usados.has(f.driveFileId)) {
      r.incidencias.push({
        tipo: "error",
        sociedadId: f.sociedadId,
        facturaId: f.id,
        fileId: f.driveFileId,
        detalle: `${f.numero} (${f.terceroNombre}) usa el mismo PDF que otra factura.`,
      });
      return false;
    }
    usados.add(f.driveFileId);
    return true;
  });
  const trabajador = async () => {
    for (let f = cola.shift(); f; f = cola.shift()) {
      const m = marcados.get(f.driveFileId!);
      if (Date.now() > hasta) {
        // Sin tiempo: lo que ya estaba en orden se cuenta sin llamar a Drive; el resto, a la siguiente pasada.
        const igual =
          m &&
          m.factura === String(f.id) &&
          m.parents.some((p) => f!.driveOrden === `${p}|${m.name}`);
        if (igual) r.enOrden++;
        else r.pendientes++;
        continue;
      }
      try {
        const res = await ordenarFactura(
          db,
          d,
          c,
          porId.get(f.sociedadId)!,
          f,
          m,
        );
        if (res === "ok") r.enOrden++;
        else if (res === "movida") r.movidas++;
        else r.incidencias.push(res);
      } catch (e) {
        r.incidencias.push({
          tipo: "error",
          sociedadId: f.sociedadId,
          facturaId: f.id,
          fileId: f.driveFileId!,
          detalle: `${f.numero}: ${(e as Error).message.slice(0, 200)}`,
        });
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, trabajador));

  // 2. Lo que no es contable (duplicados, PDF que no son facturas) sale de las carpetas de entrada.
  const apartar = await db
    .select()
    .from(archivosDrive)
    .where(
      and(
        eq(archivosDrive.apartado, false),
        inArray(archivosDrive.estado, ["duplicado", "no_factura"]),
      ),
    );
  const hoy = new Date().toISOString().slice(0, 10);
  for (const a of apartar) {
    if (Date.now() > hasta) {
      r.pendientes++;
      continue;
    }
    const s = porId.get(a.sociedadId);
    if (!s) continue;
    try {
      const { data } = await d.files.get({
        fileId: a.driveFileId,
        fields: "parents, trashed",
        ...OPC,
      });
      if (!data.trashed) {
        // Lo que estaba en las carpetas del cierre de 2026 se queda en 2026; lo de «Entrada», en el año en curso.
        const enCierre = s.driveRecibidas && data.parents?.includes(s.driveRecibidas);
        const destino = await c.destino(s, enCierre ? `${ANIO_ESTRUCTURA_NUEVA - 1}-12-31` : hoy, "no_contable");
        const quitar = (data.parents ?? []).filter((p) => p !== destino);
        if (quitar.length)
          await d.files.update({
            fileId: a.driveFileId,
            addParents: destino,
            removeParents: quitar.join(","),
            ...OPC,
          });
        r.apartados++;
      }
    } catch (e) {
      if ((e as { code?: number }).code !== 404) {
        r.incidencias.push({
          tipo: "error",
          sociedadId: s.id,
          fileId: a.driveFileId,
          detalle: `${a.nombre}: ${(e as Error).message.slice(0, 200)}`,
        });
        continue;
      }
    }
    await db
      .update(archivosDrive)
      .set({ apartado: true })
      .where(eq(archivosDrive.driveFileId, a.driveFileId));
  }

  // 3. PDF en las carpetas ordenadas que no son de ninguna factura de la app.
  const idsFactura = new Set(
    todas.filter((f) => f.driveFileId).map((f) => f.driveFileId!),
  );
  const filasCarpetas = (await db.select().from(carpetasDrive)).filter((x) =>
    /:[er]$/.test(x.clave),
  );
  for (const cf of filasCarpetas) {
    if (Date.now() > hasta + 30_000) break;
    const pdfs = await listar(
      d,
      `'${cf.driveId}' in parents and mimeType = 'application/pdf' and trashed = false`,
      "id, name",
    );
    for (const p of pdfs)
      if (!idsFactura.has(p.id!))
        r.incidencias.push({
          tipo: "huerfano",
          sociedadId: cf.clave.split(":")[0],
          fileId: p.id!,
          detalle: `«${p.name}» está en una carpeta ordenada pero no es de ninguna factura de la app.`,
        });
  }

  // 4. Índices de cada trimestre con facturas.
  r.indices = await actualizarIndices(db, d, c, socs, hasta + 30_000);
  return r;
}

/** Hoja índice de cada trimestre en Drive. Solo se regenera si han cambiado sus facturas. */
export async function actualizarIndices(
  db: Db,
  d: drive_v3.Drive,
  c: Carpetas,
  socs: Sociedad[],
  hasta: number,
) {
  const trimestres = await db
    .selectDistinct({
      soc: facturas.sociedadId,
      anio: sql<number>`extract(year from ${facturas.fecha})::int`,
      t: sql<number>`extract(quarter from ${facturas.fecha})::int`,
    })
    .from(facturas)
    .where(isNotNull(facturas.fecha));
  let n = 0;
  for (const q of trimestres) {
    if (Date.now() > hasta) break;
    const s = socs.find((x) => x.id === q.soc);
    if (!s) continue;
    const { buffer, facturas: fs } = await excelTrimestre(
      db,
      s.id,
      q.anio,
      q.t,
    );
    const huella = createHash("sha256")
      .update(
        JSON.stringify(fs.map((f) => ({ ...f, creadaEn: null, driveOrden: null }))),
      )
      .digest("hex");
    const clave = `${s.id}:${q.anio}:${q.t}`;
    const [prev] = await db
      .select()
      .from(indicesDrive)
      .where(eq(indicesDrive.clave, clave));
    if (prev?.huella === huella) continue;
    const nombre = `Índice ${s.nombre} ${q.anio} ${q.t}T`;
    const media = () => ({ mimeType: XLSX, body: Readable.from(buffer) });
    let id: string | undefined = prev?.driveId;
    if (id) {
      try {
        await d.files.update({
          fileId: id,
          requestBody: { name: nombre },
          media: media(),
          ...OPC,
        });
      } catch {
        id = undefined; // borrado a mano o no convertible: se crea de nuevo
      }
    }
    if (!id) {
      const padre = await c.destino(
        s,
        `${q.anio}-${String(q.t * 3).padStart(2, "0")}-01`,
        "indice",
      );
      id = (
        await d.files.create({
          requestBody: {
            name: nombre,
            mimeType: HOJA,
            parents: [padre],
            appProperties: { sv: "indice" },
          },
          media: media(),
          fields: "id",
          ...OPC,
        })
      ).data.id!;
    }
    await db
      .insert(indicesDrive)
      .values({ clave, driveId: id, huella })
      .onConflictDoUpdate({
        target: indicesDrive.clave,
        set: { driveId: id, huella, actualizadoEn: new Date() },
      });
    n++;
  }
  return n;
}
