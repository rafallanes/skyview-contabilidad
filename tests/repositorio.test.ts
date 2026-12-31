import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@/db/schema";
import { facturas, anomalias } from "@/db/schema";
import { registrarExtraida, sembrarSociedades, recalcularAnomalias, registrar, type Db } from "@/lib/repositorio";
import type { FacturaExtraida } from "@/lib/extraccion";

let db: Db;

const workana: FacturaExtraida = {
  es_factura: true,
  tipo: "ordinaria",
  numero: "4173764",
  fecha: "2026-03-14",
  emisor_nombre: "Workana LLC",
  emisor_nif: "",
  emisor_pais: "US",
  receptor_nombre: "SkyView Iberia SL",
  receptor_nif: "B87205951",
  concepto: "Servicio de freelance",
  moneda: "EUR",
  base_imponible: 246.12,
  tipo_iva: 0,
  cuota_iva: 0,
  importe_exento: 0,
  retencion_irpf: 0,
  total: 246.12,
  rectifica_a: "",
  confianza: 0.95,
  dudas: "",
};

beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await sembrarSociedades(db);
});

describe("registro de facturas", () => {
  it("asigna la recibida a la sociedad del receptor y marca la inversión del sujeto pasivo", async () => {
    const r = await registrarExtraida(db, workana, { origen: "buzon", pdfSha256: "a1" });
    expect(r.estado).toBe("creada");
    const [f] = await db.select().from(facturas);
    expect(f.sociedadId).toBe("iberia");
    expect(f.direccion).toBe("recibida");
    expect(f.inversionSujetoPasivo).toBe(true);
    expect(f.base).toBe(24612);
    expect(f.revisar).toBe(false);
  });

  it("no duplica el mismo PDF ni el mismo número de proveedor", async () => {
    expect((await registrarExtraida(db, workana, { origen: "buzon", pdfSha256: "a1" })).estado).toBe("duplicada");
    expect((await registrarExtraida(db, workana, { origen: "drive", pdfSha256: "otro" })).estado).toBe("duplicada");
  });

  it("una factura de Rafa a Iberia es recibida en Iberia", async () => {
    const r = await registrarExtraida(
      db,
      {
        ...workana,
        numero: "F260082",
        emisor_nombre: "Rafael Llanes Ontiveros",
        emisor_nif: "50855729S",
        emisor_pais: "ES",
        base_imponible: 3773.58,
        tipo_iva: 21,
        cuota_iva: 792.46,
        retencion_irpf: 566.04,
        total: 4000,
      },
      { origen: "buzon", pdfSha256: "b2" },
    );
    expect(r.estado).toBe("creada");
  });

  it("rechaza facturas ajenas al grupo y marca para revisar lo que no cuadra", async () => {
    const ajena = await registrarExtraida(db, { ...workana, receptor_nif: "A08092744" }, { origen: "buzon" });
    expect(ajena.estado).toBe("ajena");
    const r = await registrarExtraida(db, { ...workana, numero: "X1", total: 999 }, { origen: "buzon" });
    expect(r).toMatchObject({ estado: "creada", revisar: true });
  });

  it("detecta huecos en la numeración de emitidas", async () => {
    for (const [numero, fecha] of [["F2026-1262", "2026-08-03"], ["F2026-1263", "2026-08-04"], ["F2026-1264", "2026-08-03"]]) {
      await registrar(db, {
        sociedadId: "iberia", direccion: "emitida", numero, fecha, terceroNombre: "Cliente", terceroNif: "A1", origen: "facturel",
      });
    }
    expect(await recalcularAnomalias(db, "iberia")).toBe(1);
    expect(await recalcularAnomalias(db, "iberia")).toBe(1); // idempotente
    expect(await db.select().from(anomalias)).toHaveLength(1);
  });
});
