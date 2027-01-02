/**
 * Parte 1 de la auditoría: pruebas pensadas para romper la lógica de datos.
 * Cada bloque ataca un flujo crítico con la entrada que un usuario, Facturel o Claude
 * podrían mandar de verdad, no con el caso bonito.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, and } from "drizzle-orm";
import ExcelJS from "exceljs";
import * as schema from "@/db/schema";
import { facturas, declaraciones } from "@/db/schema";
import {
  aFactura,
  registrar,
  sembrarSociedades,
  type Db,
} from "@/lib/repositorio";
import { importarEmitidasCsv, filaAFactura } from "@/lib/importers/emitidas";
import { parseCsv } from "@/lib/importers/csv";
import { aCentimos } from "@/lib/importes";
import { resumir, rangoTrimestre } from "@/lib/resumen";
import { periodoDeUrl, trimestreADeclarar } from "@/lib/consultas";
import { esCronValido } from "@/lib/cron";
import { cuadre, TOLERANCIA } from "@/lib/cuadre";
import { excelTrimestre, listaPdfs } from "@/lib/exportar";
import type { FacturaExtraida } from "@/lib/extraccion";

let db: Db;
beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await sembrarSociedades(db);
});

const CAB =
  "numero;fecha;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;file_id";

describe("CSV: lo que llega de Excel o Facturel", () => {
  it("una comilla sin cerrar no se traga las filas siguientes en silencio", () => {
    expect(() =>
      parseCsv(`numero;fecha\n"A-1;2026-01-01\nA-2;2026-01-02\n`),
    ).toThrow(/comilla/i);
  });
  it("un CSV separado por comas se rechaza con un motivo claro", async () => {
    const csv =
      "numero,fecha,cliente,nif_cliente,base,tipo_iva,cuota_iva,total\nC-1,01/01/2026,Cliente,B1,100,21,21,121\n";
    await expect(importarEmitidasCsv(db, csv, "iberia")).rejects.toThrow(
      /separad|columna/i,
    );
  });
  it("saltos de línea y punto y coma dentro de un campo entrecomillado", () => {
    const [f] = parseCsv(
      `numero;concepto\nQ-1;"Línea 1\nLínea 2; con ; y ""comillas"""\n`,
    );
    expect(f.concepto).toBe('Línea 1\nLínea 2; con ; y "comillas"');
  });
  it("CRLF, BOM y una fila vacía al final", () => {
    expect(parseCsv("\uFEFFnumero;fecha\r\nB-1;x\r\n;\r\n")).toEqual([
      { numero: "B-1", fecha: "x" },
    ]);
  });
  it("un archivo vacío no revienta", () => {
    expect(parseCsv("")).toEqual([]);
  });
  it("una fila sin número se rechaza, no se guarda una factura sin número", () => {
    const [r] = parseCsv(
      `${CAB}\n;05/01/2026;Cliente;B12345678;x;100;21;21;;;121;;\n`,
    );
    expect(() => filaAFactura(r, "iberia")).toThrow(/número/i);
  });
  it("fórmulas de Excel en el nombre del cliente se guardan como texto y así salen en el Excel", async () => {
    const csv = `${CAB}\nF-XL1;10/02/2026;=HYPERLINK("http://x","y");B12345678;x;100;21;21;;;121;;\n`;
    const r = await importarEmitidasCsv(db, csv, "iberia");
    expect(r.errores).toEqual([]);
    const { buffer } = await excelTrimestre(db, "iberia", 2026, 1);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as never);
    const celdas: ExcelJS.Cell[] = [];
    wb.getWorksheet("Emitidas")!.eachRow((row) =>
      row.eachCell((c) => celdas.push(c)),
    );
    const c = celdas.find((c) => String(c.value).includes("HYPERLINK"));
    expect(c?.type).toBe(ExcelJS.ValueType.String);
  });
});

describe("importes: formatos que confunden", () => {
  it("formato inglés 1,234.56 no se convierte en 1,23 €", () => {
    expect(aCentimos("1,234.56")).toBe(123456);
    expect(aCentimos("12,345,678.90")).toBe(1234567890);
  });
  it("formato español sigue igual", () => {
    expect(aCentimos("1.234,56")).toBe(123456);
    expect(aCentimos("-537,74 €")).toBe(-53774);
    expect(aCentimos("1.500")).toBe(150000);
  });
  it("redondeo de medio céntimo en flotante", () => {
    expect(aCentimos(1.005)).toBe(101);
    expect(aCentimos("0,015")).toBe(2);
  });
});

describe("registro: carreras y duplicados", () => {
  it("cinco procesos guardando la misma factura a la vez dejan una sola", async () => {
    const f = filaAFactura(
      parseCsv(
        `${CAB}\nRACE-1;03/03/2026;Cliente;B12345678;x;100;21;21;;;121;;\n`,
      )[0],
      "iberia",
    );
    const rs = await Promise.all(
      Array.from({ length: 5 }, () => registrar(db, { ...f })),
    );
    expect(rs.filter((r) => r.estado === "creada")).toHaveLength(1);
    const filas = await db
      .select()
      .from(facturas)
      .where(eq(facturas.numero, "RACE-1"));
    expect(filas).toHaveLength(1);
  });
  it("importar el mismo CSV dos veces a la vez no duplica", async () => {
    const csv = `${CAB}\nDOBLE-1;04/03/2026;Cliente;B12345678;x;100;21;21;;;121;;\nDOBLE-2;04/03/2026;Cliente;B12345678;x;200;21;42;;;242;;\n`;
    await Promise.all([
      importarEmitidasCsv(db, csv, "iberia"),
      importarEmitidasCsv(db, csv, "iberia"),
    ]);
    const filas = await db
      .select()
      .from(facturas)
      .where(and(eq(facturas.sociedadId, "iberia")));
    expect(filas.filter((f) => f.numero.startsWith("DOBLE-"))).toHaveLength(2);
  });
});

const x: FacturaExtraida = {
  es_factura: true,
  tipo: "ordinaria",
  numero: "P-1",
  fecha: "2026-05-05",
  emisor_nombre: "Proveedor SL",
  emisor_nif: "B12345678",
  emisor_pais: "ES",
  receptor_nombre: "SkyView Iberia SL",
  receptor_nif: "B87205951",
  concepto: "x",
  moneda: "EUR",
  base_imponible: 100,
  tipo_iva: 21,
  cuota_iva: 21,
  importe_exento: 0,
  retencion_irpf: 0,
  total: 121,
  rectifica_a: "",
  confianza: 0.95,
  dudas: "",
};

describe("lectura de Claude: datos que llegan torcidos", () => {
  it("NIF del grupo escrito con prefijo, guiones o minúsculas sigue siendo del grupo", () => {
    for (const nif of ["ES-B87205951", "es b87205951", "B-87.205.951"]) {
      const f = aFactura({ ...x, receptor_nif: nif }, { origen: "drive" });
      expect("ajena" in f, nif).toBe(false);
    }
  });
  it("una fecha inventada (30 de febrero) no entra", () => {
    expect(() =>
      aFactura({ ...x, fecha: "2026-02-30" }, { origen: "drive" }),
    ).toThrow(/fecha/);
  });
  it("un importe desorbitado se rechaza en vez de romper la base de datos", () => {
    expect(() =>
      aFactura({ ...x, total: 1e12 }, { origen: "drive" }),
    ).toThrow();
  });
  it("confianza fuera de rango manda a revisar", () => {
    const f = aFactura({ ...x, confianza: 7 }, { origen: "drive" });
    expect("ajena" in f ? null : f.revisar).toBe(true);
  });
  it("una factura del grupo a sí mismo no se cuela como recibida normal", () => {
    const f = aFactura({ ...x, emisor_nif: "B87205951" }, { origen: "drive" });
    expect("ajena" in f ? true : f.revisar).toBe(true);
  });
});

describe("cálculos fiscales en los bordes", () => {
  it("una rectificativa negativa resta, y una anulada no cuenta", () => {
    const b = {
      direccion: "emitida" as const,
      exenta: 0,
      retencion: 0,
      inversionSujetoPasivo: false,
      revisar: false,
      estadoPago: "pendiente" as const,
    };
    const r = resumir([
      { ...b, base: 10000, cuotaIva: 2100 },
      { ...b, base: -10000, cuotaIva: -2100 },
      { ...b, base: 99999, cuotaIva: 99999, estadoPago: "anulada" as const },
    ]);
    expect([r.baseEmitida, r.ivaRepercutido, r.emitidas]).toEqual([0, 0, 2]);
  });
  it("trimestres: bisiesto y último día", () => {
    expect(rangoTrimestre(2028, 1).hasta).toBe("2028-03-31");
    expect(rangoTrimestre(2026, 4)).toEqual({
      desde: "2026-10-01",
      hasta: "2026-12-31",
    });
  });
  it("Nochevieja a las 23:30 UTC ya es enero en Madrid: toca declarar el 4T", () => {
    expect(trimestreADeclarar(new Date("2026-12-31T23:30:00Z"))).toEqual({
      anio: 2026,
      t: 4,
    });
  });
  it("parámetros de URL absurdos vuelven al periodo por defecto", () => {
    const d = { anio: 2026, t: 2 };
    for (const sp of [
      { anio: "-1", t: "99" },
      { anio: "1e3", t: "2.5" },
      { anio: "NaN", t: "" },
      { anio: "99999", t: "0" },
    ])
      expect(periodoDeUrl(sp, d)).toEqual(d);
  });
  it("el cuadre acepta 1 € de diferencia y ni un céntimo más", async () => {
    await db.delete(facturas).where(eq(facturas.sociedadId, "ideas"));
    await importarEmitidasCsv(
      db,
      `${CAB}\nI-1;10/04/2026;Cliente;B12345678;x;1000;21;210;;;1210;;\n`,
      "ideas",
    );
    const poner = (v: number) =>
      db
        .insert(declaraciones)
        .values({
          sociedadId: "ideas",
          anio: 2026,
          t: 2,
          cuotaDevengada: v,
          autor: "test",
        })
        .onConflictDoUpdate({
          target: [
            declaraciones.sociedadId,
            declaraciones.anio,
            declaraciones.t,
          ],
          set: { cuotaDevengada: v },
        });
    await poner(21000 + TOLERANCIA);
    expect(
      (await cuadre(db, "ideas", 2026, 2)).filas.find(
        (f) => f.clave === "cuotaDevengada",
      )?.coincide,
    ).toBe(true);
    await poner(21000 + TOLERANCIA + 1);
    expect(
      (await cuadre(db, "ideas", 2026, 2)).filas.find(
        (f) => f.clave === "cuotaDevengada",
      )?.coincide,
    ).toBe(false);
  });
});

describe("cron y exportación", () => {
  const antes = process.env.CRON_SECRET;
  beforeEach(() => {
    delete process.env.CRON_SECRET;
  });
  afterEach(() => {
    process.env.CRON_SECRET = antes;
  });
  const req = (h?: string) =>
    new Request("http://x/api/cron/orden", {
      headers: h ? { authorization: h } : {},
    });
  it("sin CRON_SECRET configurado nadie entra, ni con «Bearer undefined»", () => {
    expect(esCronValido(req("Bearer undefined"))).toBe(false);
    expect(esCronValido(req("Bearer "))).toBe(false);
    expect(esCronValido(req())).toBe(false);
  });
  it("con secreto: el bueno entra, uno casi igual no", () => {
    process.env.CRON_SECRET = "s3cr3t";
    expect(esCronValido(req("Bearer s3cr3t"))).toBe(true);
    expect(esCronValido(req("Bearer s3cr3u"))).toBe(false);
    expect(esCronValido(req("bearer s3cr3t"))).toBe(false);
  });
  it("nombres de proveedor maliciosos no escapan de la carpeta del ZIP", async () => {
    await registrar(db, {
      ...(aFactura(
        {
          ...x,
          numero: "ZIP-1",
          emisor_nombre: "../../etc/passwd\u0000\nmal",
          fecha: "2026-06-01",
        },
        { origen: "drive", driveFileId: "f-zip" },
      ) as schema.NuevaFactura),
    });
    const { pdfs } = await listaPdfs(db, "iberia", 2026, 2);
    const p = pdfs.find((p) => p.ruta.includes("ZIP-1"))!;
    expect(p.ruta.split("/")).toHaveLength(2);
    expect(p.ruta).not.toMatch(/[\u0000-\u001f]/);
  });
});
