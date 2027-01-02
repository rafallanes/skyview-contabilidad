import ExcelJS from "exceljs";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { comentarios, facturas, sociedades, type Factura } from "@/db/schema";
import type { Db } from "./repositorio";
import { resumir, rangoTrimestre } from "./resumen";
import { urlDrive } from "./google";
import { fechaHora } from "./importes";

const EUR = '#,##0.00 "€";[Red]-#,##0.00 "€"';

export async function facturasDelTrimestre(
  db: Db,
  sociedadId: string,
  anio: number,
  t: number,
) {
  const { desde, hasta } = rangoTrimestre(anio, t);
  return db
    .select()
    .from(facturas)
    .where(
      and(
        eq(facturas.sociedadId, sociedadId),
        gte(facturas.fecha, desde),
        lte(facturas.fecha, hasta),
      ),
    )
    .orderBy(
      asc(facturas.direccion),
      asc(facturas.fecha),
      asc(facturas.numero),
    );
}

function hoja(wb: ExcelJS.Workbook, nombre: string, fs: Factura[]) {
  const ws = wb.addWorksheet(nombre, {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.columns = [
    { header: "Número", key: "numero", width: 16 },
    { header: "Fecha", key: "fecha", width: 12 },
    { header: "Tipo", key: "tipo", width: 13 },
    { header: "Tercero", key: "tercero", width: 36 },
    { header: "NIF", key: "nif", width: 14 },
    { header: "País", key: "pais", width: 6 },
    { header: "Concepto", key: "concepto", width: 40 },
    { header: "Base", key: "base", width: 13, style: { numFmt: EUR } },
    { header: "% IVA", key: "tipoIva", width: 7 },
    { header: "Cuota IVA", key: "cuota", width: 12, style: { numFmt: EUR } },
    { header: "Exento", key: "exenta", width: 12, style: { numFmt: EUR } },
    { header: "Retención", key: "ret", width: 12, style: { numFmt: EUR } },
    { header: "Total", key: "total", width: 13, style: { numFmt: EUR } },
    { header: "ISP", key: "isp", width: 5 },
    { header: "Rectifica a", key: "rect", width: 13 },
    { header: "Estado", key: "estado", width: 11 },
    { header: "Revisar", key: "revisar", width: 8 },
    { header: "PDF", key: "pdf", width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const f of fs) {
    const row = ws.addRow({
      numero: f.numero,
      fecha: f.fecha,
      tipo: f.tipo,
      tercero: f.terceroNombre,
      nif: f.terceroNif,
      pais: f.terceroPais,
      concepto: f.concepto,
      base: f.base / 100,
      tipoIva: Number(f.tipoIva ?? 0),
      cuota: f.cuotaIva / 100,
      exenta: f.exenta / 100,
      ret: f.retencion / 100,
      total: f.total / 100,
      isp: f.inversionSujetoPasivo ? "Sí" : "",
      rect: f.rectificaA,
      estado: f.estadoPago,
      revisar: f.revisar ? "Sí" : "",
    });
    if (f.driveFileId)
      row.getCell("pdf").value = {
        text: "Abrir",
        hyperlink: urlDrive(f.driveFileId),
      };
  }
  const n = fs.length + 1;
  const tot = ws.addRow({ numero: "TOTAL" });
  tot.font = { bold: true };
  for (const k of ["base", "cuota", "exenta", "ret", "total"]) {
    const col = ws.getColumn(k).letter;
    tot.getCell(k).value = { formula: `SUM(${col}2:${col}${n})` };
  }
}

const ACCIONES: Record<string, string> = {
  comentario: "Comentario",
  confirmada: "Confirmada",
  gestoria: "Enviada a la gestoría",
  resuelta_gestoria: "Resuelta",
  descartada: "Descartada",
};

/** Facturas pendientes de la gestoría o con comentarios, con su historial completo. */
async function hojaConsultas(db: Db, wb: ExcelJS.Workbook, fs: Factura[]) {
  const ids = fs.map((f) => f.id);
  const cs = ids.length
    ? await db
        .select()
        .from(comentarios)
        .where(inArray(comentarios.facturaId, ids))
        .orderBy(asc(comentarios.creadoEn))
    : [];
  const filas = fs.filter(
    (f) => f.gestoria || cs.some((c) => c.facturaId === f.id),
  );
  const ws = wb.addWorksheet("Consultas gestoría", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.columns = [
    { header: "Estado", key: "estado", width: 14 },
    { header: "Tipo", key: "dir", width: 10 },
    { header: "Número", key: "numero", width: 16 },
    { header: "Fecha", key: "fecha", width: 12 },
    { header: "Tercero", key: "tercero", width: 32 },
    { header: "Total", key: "total", width: 13, style: { numFmt: EUR } },
    {
      header: "Historial (fecha · autor · acción: comentario)",
      key: "hist",
      width: 90,
    },
    { header: "PDF", key: "pdf", width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const f of filas) {
    const hist = cs
      .filter((c) => c.facturaId === f.id)
      .map(
        (c) =>
          `${fechaHora(c.creadoEn)} · ${c.autor} · ${ACCIONES[c.accion] ?? c.accion}${c.texto ? `: ${c.texto}` : ""}`,
      )
      .join("\n");
    const row = ws.addRow({
      estado: f.gestoria
        ? "Pendiente"
        : f.estadoPago === "anulada"
          ? "Descartada"
          : "Revisada",
      dir: f.direccion,
      numero: f.numero,
      fecha: f.fecha,
      tercero: f.terceroNombre,
      total: f.total / 100,
      hist,
      pdf: f.driveFileId
        ? { text: "Ver", hyperlink: urlDrive(f.driveFileId) }
        : "",
    });
    row.getCell("hist").alignment = { wrapText: true, vertical: "top" };
  }
}

export async function excelTrimestre(
  db: Db,
  sociedadId: string,
  anio: number,
  t: number,
) {
  const [soc] = await db
    .select()
    .from(sociedades)
    .where(eq(sociedades.id, sociedadId));
  const fs = await facturasDelTrimestre(db, sociedadId, anio, t);
  const wb = new ExcelJS.Workbook();
  wb.creator = "SkyView Contabilidad";
  const r = resumir(fs);
  const res = wb.addWorksheet("Resumen");
  res.columns = [{ width: 44 }, { width: 18 }];
  res.addRow([`${soc?.nombre ?? sociedadId} · ${t}T ${anio}`]).font = {
    bold: true,
    size: 13,
  };
  res.addRow([]);
  const filas: [string, number][] = [
    ["Facturas emitidas", r.emitidas],
    ["Facturas recibidas", r.recibidas],
    ["Base imponible emitida", r.baseEmitida / 100],
    ["IVA repercutido", r.ivaRepercutido / 100],
    ["Ventas exentas", r.exentoEmitido / 100],
    ["Base recibida (incl. exenta)", r.baseRecibida / 100],
    ["IVA soportado (incl. ISP)", r.ivaSoportado / 100],
    ["IVA autorrepercutido por ISP", r.ivaAutorepercutidoISP / 100],
    ["Resultado IVA orientativo (+ a ingresar)", r.ivaResultado / 100],
    ["Retenciones que nos practican", r.retencionesSoportadas / 100],
    ["Retenciones practicadas a proveedores", r.retencionesPracticadas / 100],
    ["Facturas pendientes de revisar", r.revisar],
    ["Facturas en otra moneda (no sumadas)", r.otraMoneda],
  ];
  for (const [k, v] of filas) {
    const row = res.addRow([k, v]);
    if (!/^Facturas/.test(k)) row.getCell(2).numFmt = EUR;
  }
  res.addRow([]);
  res.addRow([
    "Cifras orientativas generadas automáticamente; la gestoría valida el modelo definitivo.",
  ]).font = { italic: true };
  hoja(
    wb,
    "Emitidas",
    fs.filter((f) => f.direccion === "emitida"),
  );
  hoja(
    wb,
    "Recibidas",
    fs.filter((f) => f.direccion === "recibida"),
  );
  await hojaConsultas(db, wb, fs);
  return {
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
    facturas: fs,
    sociedad: soc,
  };
}

/**
 * PDF del trimestre para montar el ZIP en el navegador. Las funciones de Vercel no pueden
 * devolver más de 4,5 MB ni durar más de 300 s, así que el ZIP no se genera en el servidor.
 */
export async function listaPdfs(
  db: Db,
  sociedadId: string,
  anio: number,
  t: number,
) {
  const fs = await facturasDelTrimestre(db, sociedadId, anio, t);
  const limpio = (s: string) =>
    s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").trim();
  return {
    pdfs: fs
      .filter((f) => f.driveFileId)
      .map((f) => ({
        id: f.id,
        ruta: `${f.direccion === "emitida" ? "Emitidas" : "Recibidas"}/${limpio(`${f.fecha} ${f.terceroNombre} ${f.numero}`)}.pdf`,
      })),
    sinPdf: fs
      .filter((f) => !f.driveFileId)
      .map((f) => `${f.direccion} ${f.numero} (${f.terceroNombre})`),
  };
}
