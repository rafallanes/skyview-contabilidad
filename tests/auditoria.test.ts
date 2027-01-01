import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";
import { facturas } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  aFactura,
  registrarExtraida,
  sembrarSociedades,
  type Db,
} from "@/lib/repositorio";
import { importarEmitidasCsv } from "@/lib/importers/emitidas";
import {
  reservar,
  anotarFallo,
  liberar,
  MAX_INTENTOS,
} from "@/lib/ingest/intentos";
import { aCentimos } from "@/lib/importes";
import { esFechaISO } from "@/lib/reglas";
import { resumir } from "@/lib/resumen";
import type { FacturaExtraida } from "@/lib/extraccion";

let db: Db;
beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await sembrarSociedades(db);
});

const base: FacturaExtraida = {
  es_factura: true,
  tipo: "ordinaria",
  numero: "A-1",
  fecha: "2026-11-03",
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

describe("auditoría", () => {
  it("importes con punto de miles sin decimales", () => {
    expect(aCentimos("1.500")).toBe(150000);
    expect(aCentimos("12.345.678")).toBe(1234567800);
    expect(aCentimos("1.5")).toBe(150);
  });
  it("fechas imposibles", () => {
    expect(esFechaISO("2026-02-30")).toBe(false);
    expect(esFechaISO("")).toBe(false);
    expect(esFechaISO("2026-02-28")).toBe(true);
  });
  it("rechaza una fecha ilegible en vez de inventarla", () => {
    expect(() => aFactura({ ...base, fecha: "" }, { origen: "drive" })).toThrow(
      /fecha/,
    );
  });
  it("dos facturas sin número del mismo proveedor no se toman por duplicadas", async () => {
    const a = await registrarExtraida(
      db,
      { ...base, numero: "" },
      { origen: "drive", pdfSha256: "aaaaaaaa1" },
    );
    const b = await registrarExtraida(
      db,
      { ...base, numero: " ", total: 242, base_imponible: 200, cuota_iva: 42 },
      { origen: "drive", pdfSha256: "bbbbbbbb2" },
    );
    expect(a.estado).toBe("creada");
    expect(b.estado).toBe("creada");
  });
  it("el mismo PDF dos veces es duplicado aunque lleguen a la vez", async () => {
    const [x, y] = await Promise.all([
      registrarExtraida(
        db,
        { ...base, numero: "C-9" },
        { origen: "drive", pdfSha256: "mismo" },
      ),
      registrarExtraida(
        db,
        { ...base, numero: "C-9" },
        { origen: "drive", pdfSha256: "mismo" },
      ),
    ]);
    expect([x.estado, y.estado].sort()).toEqual(["creada", "duplicada"]);
  });
  it("la primera factura de un proveedor que llega por correo se revisa", async () => {
    const r = await registrarExtraida(
      db,
      { ...base, numero: "N-1", emisor_nif: "B99999999" },
      { origen: "buzon", pdfSha256: "n1" },
    );
    expect(r).toMatchObject({ estado: "creada", revisar: true });
    const r2 = await registrarExtraida(
      db,
      { ...base, numero: "N-2", emisor_nif: "B99999999" },
      { origen: "buzon", pdfSha256: "n2" },
    );
    expect(r2).toMatchObject({ estado: "creada", revisar: false });
  });
  it("reservas: nadie lee lo que otro está leyendo y se para tras varios fallos", async () => {
    expect(await reservar(db, "drive:x")).toBe(1);
    expect(await reservar(db, "drive:x")).toBeNull();
    for (let i = 1; i < MAX_INTENTOS; i++) {
      await anotarFallo(db, "drive:x", "falla");
      expect(await reservar(db, "drive:x")).toBe(i + 1);
    }
    await anotarFallo(db, "drive:x", "falla");
    expect(await reservar(db, "drive:x")).toBeNull();
    await liberar(db, "drive:x");
    expect(await reservar(db, "drive:x")).toBe(1);
  });
  it("reimportar el CSV actualiza las facturas que cambiaron en Facturel", async () => {
    const cab =
      "numero;fecha;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;file_id\n";
    await importarEmitidasCsv(
      db,
      cab +
        "F2026-0001;01/10/2026;Cliente;B11111111;x;100,00;21%;21,00;;;121,00;;\n",
      "iberia",
    );
    const r = await importarEmitidasCsv(
      db,
      cab +
        "F2026-0001;01/10/2026;Cliente;B11111111;x;200,00;21%;42,00;;;242,00;;\n",
      "iberia",
    );
    expect(r).toMatchObject({ creadas: 0, actualizadas: 1, duplicadas: 0 });
    const [f] = await db
      .select()
      .from(facturas)
      .where(eq(facturas.numero, "F2026-0001"));
    expect(f.total).toBe(24200);
    const r2 = await importarEmitidasCsv(
      db,
      cab +
        "F2026-0001;01/10/2026;Cliente;B11111111;x;200,00;21%;42,00;;;242,00;;\n",
      "iberia",
    );
    expect(r2).toMatchObject({ actualizadas: 0, duplicadas: 1 });
  });
  it("las facturas en otra moneda no se suman como euros", () => {
    const f = {
      direccion: "recibida" as const,
      base: 10000,
      cuotaIva: 0,
      exenta: 0,
      retencion: 0,
      inversionSujetoPasivo: true,
      revisar: true,
      estadoPago: "pendiente" as const,
    };
    const r = resumir([f, { ...f, moneda: "USD" }]);
    expect(r.recibidas).toBe(1);
    expect(r.otraMoneda).toBe(1);
  });
});

describe("entradas raras", () => {
  it("aCentimos rechaza lo que no es un importe", async () => {
    const { aCentimos } = await import("@/lib/importes");
    for (const v of [
      "Infinity",
      "1e30",
      "0x10",
      "€",
      "1,2,3",
      "abc",
      "１２３",
      "99999999999999999",
    ])
      expect(() => aCentimos(v), v).toThrow();
    expect(aCentimos("  -1.234,56 € ")).toBe(-123456);
    expect(aCentimos("1.500")).toBe(150000);
    expect(aCentimos("12.5")).toBe(1250);
    expect(aCentimos("")).toBe(0);
  });
  it("fechaISO rechaza fechas que no existen", async () => {
    const { fechaISO } = await import("@/lib/importes");
    for (const v of [
      "32/13/2026",
      "2026-02-30",
      "31/04/2026",
      "2026-13-01",
      "ayer",
    ])
      expect(() => fechaISO(v), v).toThrow();
    expect(fechaISO("29/2/2028")).toBe("2028-02-29");
    expect(fechaISO("2026-12-31")).toBe("2026-12-31");
  });
});
