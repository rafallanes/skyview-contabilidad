import { describe, it, expect } from "vitest";
import { resumir, rangoTrimestre } from "@/lib/resumen";

const f = (o: Partial<Parameters<typeof resumir>[0][number]>) => ({
  direccion: "emitida" as const, base: 0, cuotaIva: 0, exenta: 0, retencion: 0,
  inversionSujetoPasivo: false, revisar: false, estadoPago: "pendiente" as const, ...o,
});

describe("resumen fiscal", () => {
  it("calcula el IVA a ingresar con inversión del sujeto pasivo neutra", () => {
    const r = resumir([
      f({ base: 100000, cuotaIva: 21000 }),
      f({ direccion: "recibida", base: 10000, cuotaIva: 2100 }),
      f({ direccion: "recibida", base: 24612, inversionSujetoPasivo: true }),
      f({ base: 50000, cuotaIva: 10500, estadoPago: "anulada" }),
      f({ direccion: "recibida", base: 30000, cuotaIva: 6300, tipo: "proforma" }),
    ]);
    expect(r.ivaRepercutido).toBe(21000);
    expect(r.ivaAutorepercutidoISP).toBe(5169);
    expect(r.ivaResultado).toBe(21000 - 2100);
    expect(r.emitidas).toBe(1);
  });
  it("calcula los rangos de trimestre", () => {
    expect(rangoTrimestre(2026, 1)).toEqual({ desde: "2026-01-01", hasta: "2026-03-31" });
    expect(rangoTrimestre(2026, 4)).toEqual({ desde: "2026-10-01", hasta: "2026-12-31" });
  });
});
