import { describe, it, expect, beforeAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import type { drive_v3 } from "googleapis";
import * as schema from "@/db/schema";
import { archivosDrive, facturas } from "@/db/schema";
import { sembrarSociedades, type Db } from "@/lib/repositorio";
import { SOCIEDADES } from "@/lib/sociedades";
import { ordenarDrive, nombrePdf } from "@/lib/orden/sincronizar";
import { pdfsPendientes } from "@/lib/ingest/drive";
import { RAIZ, ENTRADA } from "@/lib/orden/carpetas";

type F = {
  id: string;
  name: string;
  parents: string[];
  mimeType: string;
  trashed?: boolean;
  appProperties?: Record<string, string>;
};

/** Drive en memoria con las consultas que usa la app. */
class FakeDrive {
  files = new Map<string, F>();
  llamadas = 0;
  private n = 0;
  add(f: Omit<F, "id"> & { id?: string }) {
    const id = f.id ?? `f${++this.n}`;
    this.files.set(id, { ...f, id });
    return id;
  }
  private match(f: F, q: string) {
    const par = q.match(/'([^']+)' in parents/);
    if (par && !f.parents.includes(par[1])) return false;
    const name = q.match(/name = '((?:[^'\\]|\\.)*)'/);
    if (name && f.name !== name[1].replace(/\\(.)/g, "$1")) return false;
    const app = q.match(/key='(\w+)' and value='(\w+)'/);
    if (app && f.appProperties?.[app[1]] !== app[2]) return false;
    const mimes = [...q.matchAll(/mimeType = '([^']+)'/g)].map((m) => m[1]);
    if (mimes.length && !mimes.includes(f.mimeType)) return false;
    if (/trashed = false/.test(q) && f.trashed) return false;
    return true;
  }
  api = {
    files: {
      list: async ({ q }: { q: string }) => {
        this.llamadas++;
        return {
          data: {
            files: [...this.files.values()].filter((f) => this.match(f, q)),
          },
        };
      },
      get: async ({ fileId }: { fileId: string }) => {
        this.llamadas++;
        const f = this.files.get(fileId);
        if (!f) throw Object.assign(new Error("not found"), { code: 404 });
        return { data: { ...f } };
      },
      create: async ({ requestBody }: { requestBody: Partial<F> }) => {
        this.llamadas++;
        const id = this.add({
          name: requestBody.name!,
          parents: requestBody.parents ?? [],
          mimeType: requestBody.mimeType ?? "application/pdf",
          appProperties: requestBody.appProperties,
        });
        return { data: { id } };
      },
      update: async ({
        fileId,
        addParents,
        removeParents,
        requestBody,
      }: {
        fileId: string;
        addParents?: string;
        removeParents?: string;
        requestBody?: Partial<F>;
      }) => {
        this.llamadas++;
        const f = this.files.get(fileId);
        if (!f) throw Object.assign(new Error("not found"), { code: 404 });
        const quitar = removeParents?.split(",") ?? [];
        f.parents = [
          ...f.parents.filter((p) => !quitar.includes(p)),
          ...(addParents ? [addParents] : []),
        ];
        if (requestBody?.name) f.name = requestBody.name;
        if (requestBody?.appProperties)
          f.appProperties = {
            ...f.appProperties,
            ...requestBody.appProperties,
          };
        return { data: {} };
      },
    },
  };
  get drive() {
    return this.api as unknown as drive_v3.Drive;
  }
  hijo(padre: string, nombre: string) {
    return [...this.files.values()].find(
      (f) => f.parents.includes(padre) && f.name === nombre && !f.trashed,
    );
  }
  ruta(id: string): string {
    const f = this.files.get(id)!;
    const p = f.parents[0];
    return p && this.files.has(p) ? `${this.ruta(p)}/${f.name}` : f.name;
  }
}

const CARPETA = "application/vnd.google-apps.folder";
const iberia = SOCIEDADES.find((s) => s.id === "iberia")!;
let db: Db;
const fd = new FakeDrive();
const ids: Record<string, number> = {};
const pdfs: Record<string, string> = {};

const factura = (x: Partial<schema.NuevaFactura>): schema.NuevaFactura => ({
  sociedadId: "iberia",
  direccion: "recibida",
  numero: "A-1",
  fecha: "2026-11-03",
  terceroNombre: "Proveedor SL",
  terceroNif: "B12345678",
  origen: "drive",
  base: 10000,
  cuotaIva: 2100,
  total: 12100,
  ...x,
});

beforeAll(async () => {
  db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: "./drizzle" });
  await sembrarSociedades(db);
  // Carpetas del cierre de 2026 de cada sociedad.
  fd.add({
    id: "cierre",
    name: "Cierre 2026 GESTORIA",
    parents: ["root"],
    mimeType: CARPETA,
  });
  for (const s of SOCIEDADES) {
    const co = fd.add({
      id: `co-${s.id}`,
      name: s.nombre,
      parents: ["cierre"],
      mimeType: CARPETA,
    });
    fd.add({
      id: s.driveEmitidas!,
      name: "02 Emitidas",
      parents: [co],
      mimeType: CARPETA,
    });
    fd.add({
      id: s.driveRecibidas!,
      name: "03 Recibidas",
      parents: [co],
      mimeType: CARPETA,
    });
  }
  pdfs.rec = fd.add({
    name: "factura TV carrefour.pdf",
    parents: [iberia.driveRecibidas!],
    mimeType: "application/pdf",
  });
  pdfs.emi = fd.add({
    name: "F2027-0001.pdf",
    parents: [iberia.driveEmitidas!],
    mimeType: "application/pdf",
  });
  pdfs.desc = fd.add({
    name: "duplicada.pdf",
    parents: [iberia.driveRecibidas!],
    mimeType: "application/pdf",
  });
  pdfs.nota = fd.add({
    name: "albaran.pdf",
    parents: [iberia.driveRecibidas!],
    mimeType: "application/pdf",
  });
  const ins = async (k: string, x: Partial<schema.NuevaFactura>) => {
    const [r] = await db
      .insert(facturas)
      .values(factura(x))
      .returning({ id: facturas.id });
    ids[k] = r.id;
  };
  await ins("rec", { driveFileId: pdfs.rec });
  await ins("emi", {
    direccion: "emitida",
    numero: "F2027-0001",
    fecha: "2027-01-15",
    terceroNombre: "Cliente SA",
    driveFileId: pdfs.emi,
    origen: "facturel",
  });
  await ins("desc", {
    numero: "A-2",
    driveFileId: pdfs.desc,
    estadoPago: "anulada",
  });
  await ins("borrado", { numero: "A-3", driveFileId: "no-existe" });
  await ins("sinpdf", { numero: "A-4" });
  await db
    .insert(archivosDrive)
    .values({
      driveFileId: pdfs.nota,
      sociedadId: "iberia",
      nombre: "albaran.pdf",
      estado: "no_factura",
    });
});

describe("orden de Drive", () => {
  it("pone cada PDF en su sociedad, año y trimestre, con su nombre", async () => {
    const r = await ordenarDrive(db, fd.drive);
    expect(r.movidas).toBe(3);
    const rec = fd.files.get(pdfs.rec)!;
    expect(rec.name).toBe("2026-11-03 Proveedor SL A-1.pdf");
    expect(fd.ruta(pdfs.rec)).toBe(
      "Cierre 2026 GESTORIA/SkyView Iberia SL/03 Recibidas/4T/2026-11-03 Proveedor SL A-1.pdf",
    );
    expect(fd.ruta(pdfs.emi)).toBe(
      `${RAIZ}/2027/SkyView Iberia SL/1T/Emitidas/2027-01-15 Cliente SA F2027-0001.pdf`,
    );
    expect(fd.ruta(pdfs.desc)).toBe(
      "Cierre 2026 GESTORIA/SkyView Iberia SL/03 Recibidas/Descartadas/2026-11-03 Proveedor SL A-2.pdf",
    );
    expect(fd.ruta(pdfs.nota)).toContain(
      "03 Recibidas/No contables/albaran.pdf",
    );
    expect(r.apartados).toBe(1);
  });
  it("avisa de lo que no puede arreglar solo", async () => {
    const r = await ordenarDrive(db, fd.drive);
    const tipos = r.incidencias.map((i) => i.tipo).sort();
    expect(tipos).toEqual(["pdf_borrado", "sin_pdf"]);
    expect(r.incidencias.find((i) => i.tipo === "sin_pdf")?.detalle).toContain(
      "1 recibida sin PDF",
    );
  });
  it("una segunda pasada sin cambios no mueve nada ni rehace índices", async () => {
    const antes = fd.llamadas;
    const r = await ordenarDrive(db, fd.drive);
    expect(r).toMatchObject({ movidas: 0, indices: 0, enOrden: 3 });
    // Sin cambios solo lista (carpetas, marcados, huérfanos): no toca archivo a archivo.
    expect(fd.llamadas - antes).toBeLessThan(15);
  });
  it("si alguien mueve o renombra un PDF en Drive, lo devuelve a su sitio", async () => {
    const f = fd.files.get(pdfs.rec)!;
    f.parents = [iberia.driveRecibidas!];
    f.name = "renombrado a mano.pdf";
    const r = await ordenarDrive(db, fd.drive);
    expect(r.movidas).toBe(1);
    expect(fd.ruta(pdfs.rec)).toContain(
      "03 Recibidas/4T/2026-11-03 Proveedor SL A-1.pdf",
    );
  });
  it("detecta un PDF suelto en una carpeta ordenada", async () => {
    const t4 = fd.hijo(iberia.driveRecibidas!, "4T")!.id;
    fd.add({
      name: "metido a mano.pdf",
      parents: [t4],
      mimeType: "application/pdf",
    });
    const r = await ordenarDrive(db, fd.drive);
    expect(
      r.incidencias
        .filter((i) => i.tipo === "huerfano")
        .map((i) => i.detalle)[0],
    ).toContain("metido a mano.pdf");
  });
  it("si cambia una factura, reordena su PDF y rehace su índice", async () => {
    await db
      .update(facturas)
      .set({ fecha: "2026-09-30" })
      .where(eq(facturas.id, ids.rec));
    const r = await ordenarDrive(db, fd.drive);
    expect(r.movidas).toBe(1);
    expect(fd.ruta(pdfs.rec)).toContain(
      "03 Recibidas/3T/2026-09-30 Proveedor SL A-1.pdf",
    );
    expect(r.indices).toBeGreaterThanOrEqual(1);
  });
  it("en 2027, descartadas y no contables van dentro de la sociedad del año", async () => {
    const pdf = fd.add({ name: "x.pdf", parents: [iberia.driveRecibidas!], mimeType: "application/pdf" });
    await db.insert(facturas).values(factura({ numero: "B-1", fecha: "2027-02-01", driveFileId: pdf, estadoPago: "anulada" }));
    await ordenarDrive(db, fd.drive);
    expect(fd.ruta(pdf)).toBe(`${RAIZ}/2027/SkyView Iberia SL/Descartadas/2027-02-01 Proveedor SL B-1.pdf`);
  });
  it("crea índices: 2026 en la carpeta de la sociedad, 2027 dentro del trimestre", () => {
    const indices = [...fd.files.values()]
      .filter((f) => f.appProperties?.sv === "indice")
      .map((f) => fd.ruta(f.id));
    expect(indices).toContain(
      "Cierre 2026 GESTORIA/SkyView Iberia SL/Índice SkyView Iberia SL 2026 4T",
    );
    expect(indices).toContain(
      `${RAIZ}/2027/SkyView Iberia SL/1T/Índice SkyView Iberia SL 2027 1T`,
    );
  });
  it("crea la carpeta de entrada de cada sociedad y la lectura de Drive la usa", async () => {
    const raizEntrada = fd.hijo(fd.hijo("root", RAIZ)!.id, ENTRADA)!.id;
    for (const s of SOCIEDADES)
      expect(fd.hijo(raizEntrada, s.nombre)).toBeTruthy();
    const entrada = fd.hijo(raizEntrada, "SkyView Iberia SL")!.id;
    const nuevo = fd.add({
      name: "nueva.pdf",
      parents: [entrada],
      mimeType: "application/pdf",
    });
    const pend = (await pdfsPendientes(db, fd.drive)).map((p) => p.id);
    expect(pend).toContain(nuevo);
    // Los PDF ya ordenados (en 4T, Descartadas…) no se vuelven a leer.
    expect(pend).not.toContain(pdfs.rec);
    expect(
      nombrePdf({
        fecha: "2027-01-02",
        terceroNombre: 'A/B: "C"',
        numero: "1",
      }),
    ).toBe("2027-01-02 A-B- -C- 1.pdf");
  });
});
