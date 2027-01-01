import { and, eq } from "drizzle-orm";
import { declaraciones, type Factura } from "@/db/schema";
import type { Db } from "./repositorio";
import { resumir } from "./resumen";
import { facturasDelTrimestre } from "./exportar";
import { CONCEPTOS, type Concepto } from "./conceptos-cuadre";

export { CONCEPTOS, type Concepto };

/** Diferencia que se da por buena (redondeos de la gestoría): 1 €. */
export const TOLERANCIA = 100;

/** Lo que calcula la app para cada concepto, con el mismo criterio que la gestoría. */
export function cifrasApp(fs: Factura[]): Record<Concepto, number> {
  const r = resumir(fs);
  return {
    cuotaDevengada: r.ivaRepercutido + r.ivaAutorepercutidoISP,
    cuotaDeducible: r.ivaSoportado,
    resultadoIva: r.ivaResultado,
    retenciones: r.retencionesPracticadas,
  };
}

export type FilaCuadre = {
  clave: Concepto;
  etiqueta: string;
  ayuda: string;
  app: number;
  gestoria: number | null;
  diferencia: number | null;
  coincide: boolean | null;
};

export async function cuadre(db: Db, soc: string, anio: number, t: number) {
  const fs = await facturasDelTrimestre(db, soc, anio, t);
  const app = cifrasApp(fs);
  const [dec] = await db
    .select()
    .from(declaraciones)
    .where(
      and(
        eq(declaraciones.sociedadId, soc),
        eq(declaraciones.anio, anio),
        eq(declaraciones.t, t),
      ),
    );
  const filas: FilaCuadre[] = CONCEPTOS.map((c) => {
    const g = dec?.[c.clave] ?? null;
    const diferencia = g === null ? null : app[c.clave] - g;
    return {
      ...c,
      app: app[c.clave],
      gestoria: g,
      diferencia,
      coincide: diferencia === null ? null : Math.abs(diferencia) <= TOLERANCIA,
    };
  });
  // Facturas que suelen explicar una diferencia: sin revisar, pendientes de la gestoría, en otra moneda o sin PDF.
  const sospechosas = fs
    .filter(
      (f) =>
        f.estadoPago !== "anulada" &&
        (f.revisar || f.gestoria || f.moneda !== "EUR" || !f.driveFileId),
    )
    .map((f) => ({
      f,
      motivo: [
        f.revisar && "sin revisar",
        f.gestoria && "pendiente de la gestoría",
        f.moneda !== "EUR" && `en ${f.moneda}, no sumada`,
        !f.driveFileId && "sin PDF",
      ]
        .filter(Boolean)
        .join(", "),
    }));
  return { filas, declaracion: dec ?? null, sospechosas, nFacturas: fs.length };
}
