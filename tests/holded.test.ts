import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import * as schema from "@/db/schema";
import { facturas } from "@/db/schema";
import { sembrarSociedades, type Db } from "@/lib/repositorio";
import { importarHolded, leerHolded } from "@/lib/importers/holded";

let db: Db;
beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await sembrarSociedades(db);
});

const CAB = [
  "Fecha",
  "Num",
  "Fecha operación",
  "Vencimiento",
  "Cliente",
  "Descripción",
  "Tags",
  "Cuenta",
  "F.Pago",
  "Proyecto",
  "Subtotal",
  "IVA",
  "Retención",
  "Empleados",
  "Rec. de eq.",
  "Total",
  "Cobrado",
  "Pendiente",
  "Estado",
  "Fecha de cobro",
  "FACe",
];
const d = (s: string) => new Date(`${s}T08:28:32Z`);
type Fila = [
  string,
  string,
  string,
  string,
  number,
  number,
  number,
  number,
  string,
];

/** Excel con la misma forma que el de Holded: título, rango de fechas, hueco y cabecera. */
async function excel(filas: Fila[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Holded");
  ws.addRow(["Autónomo"]);
  ws.addRow(["Autónomo - Ingresos 01/01/1970-01/01/2100"]);
  ws.addRow(["01/01/1970  -  01/01/2100"]);
  ws.addRow([]);
  ws.addRow(CAB);
  for (const [fecha, num, cliente, desc, sub, iva, ret, total, estado] of filas)
    ws.addRow([
      d(fecha),
      num,
      d(fecha),
      d(fecha),
      cliente,
      desc,
      null,
      " Ventas",
      "N26",
      null,
      sub,
      iva,
      ret,
      0,
      0,
      total,
      0,
      total,
      estado,
      null,
      "No enviado",
    ]);
  ws.addRow([]);
  ws.addRow(["Informe creado automáticamente con Holded - 02/01/2027 09:28"]);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

const BASE: Fila[] = [
  [
    "2026-11-25",
    "H-1",
    "CLIENTE EJEMPLO SL (EJEMPLO)",
    "Formación",
    1500,
    315,
    -225,
    1590,
    "Pagado",
  ],
  [
    "2026-11-06",
    "H-2",
    "SKYVIEW IBERIA SL. (SkyView Iberia SL)",
    "Consultoría",
    1750,
    367.5,
    -262.5,
    1855,
    "Vencido",
  ],
  [
    "2026-09-14",
    "H-3",
    "SKYVIEW IBERIA SL. (SkyView Iberia SL)",
    "Consultoría",
    3584.9,
    752.83,
    -537.74,
    3799.99,
    "Anulado",
  ],
  [
    "2026-03-12",
    "H-4",
    "CLIENTE EXTRANJERO SA",
    "Formación",
    300,
    0,
    0,
    300,
    "Pendiente",
  ],
  ["2025-12-10", "H-OLD", "Cliente viejo", "x", 100, 21, -15, 106, "Vencido"],
];

describe("importación del Excel de Holded", () => {
  it("encuentra la cabecera bajo el título y lee todas las filas", async () => {
    expect(await leerHolded(await excel(BASE))).toHaveLength(5);
  });
  it("importa 2026, salta lo anterior y traduce cada campo", async () => {
    const r = await importarHolded(db, await excel(BASE));
    expect(r).toMatchObject({ creadas: 4, anteriores: 1, errores: [] });
    const fs = await db
      .select()
      .from(facturas)
      .where(eq(facturas.sociedadId, "rafa"));
    const por = Object.fromEntries(fs.map((f) => [f.numero, f]));
    expect(por["H-1"]).toMatchObject({
      direccion: "emitida",
      fecha: "2026-11-25",
      base: 150000,
      cuotaIva: 31500,
      retencion: 22500,
      total: 159000,
      estadoPago: "pagada",
      origen: "holded",
      terceroNombre: "CLIENTE EJEMPLO SL",
      revisar: false,
    });
    expect(Number(por["H-1"].tipoIva)).toBe(21);
    // Las del grupo se reconocen por el nombre: sin NIF en Holded, pero sí en la app.
    expect(por["H-2"]).toMatchObject({
      terceroNif: "B87205951",
      terceroNombre: "SKYVIEW IBERIA SL.",
      estadoPago: "pendiente",
    });
    expect(por["H-3"]).toMatchObject({ estadoPago: "anulada", revisar: true });
    expect(por["H-3"].notas).toMatch(/rectificativa/);
    expect(por["H-4"]).toMatchObject({ base: 0, exenta: 30000, revisar: true });
    expect(por["H-OLD"]).toBeUndefined();
  });
  it("reimportar no duplica y recoge el cobro marcado después en Holded", async () => {
    const despues = BASE.map((f) =>
      f[1] === "H-2" ? ([...f.slice(0, 8), "Pagado"] as Fila) : f,
    );
    const r = await importarHolded(db, await excel(despues));
    expect(r).toMatchObject({ creadas: 0, actualizadas: 1, duplicadas: 3 });
    const [f] = await db
      .select()
      .from(facturas)
      .where(eq(facturas.numero, "H-2"));
    expect(f.estadoPago).toBe("pagada");
  });
  it("un Excel que no es de Holded se rechaza con su motivo", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("x").addRow(["Fecha", "Num", "Otra"]);
    await expect(
      leerHolded((await wb.xlsx.writeBuffer()) as ArrayBuffer),
    ).rejects.toThrow(/faltan las columnas/);
    await expect(
      leerHolded(new TextEncoder().encode("no es excel").buffer as ArrayBuffer),
    ).rejects.toThrow(/Excel válido/);
  });
});
