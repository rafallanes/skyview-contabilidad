import { describe, it, expect } from "vitest";
import { aCentimos, fechaISO, trimestre } from "@/lib/importes";
import {
  normalizarNif,
  sociedadDeRecibida,
  esIntragrupo,
  esInversionSujetoPasivo,
  cuadra,
  anomaliasNumeracion,
} from "@/lib/reglas";

describe("importes", () => {
  it("convierte formatos españoles a céntimos", () => {
    expect(aCentimos("1.234,56")).toBe(123456);
    expect(aCentimos("-537,74 €")).toBe(-53774);
    expect(aCentimos("1234.5")).toBe(123450);
    expect(aCentimos(13602.37)).toBe(1360237);
    expect(aCentimos("")).toBe(0);
  });
  it("normaliza fechas y trimestres", () => {
    expect(fechaISO("25/12/2026")).toBe("2026-12-25");
    expect(fechaISO("3/8/2026")).toBe("2026-08-03");
    expect(trimestre("2026-08-03")).toBe(3);
    expect(trimestre("2026-12-31")).toBe(4);
  });
});

describe("reglas", () => {
  it("asigna la sociedad por el NIF del destinatario", () => {
    expect(normalizarNif("ES-B87205951")).toBe("B87205951");
    expect(sociedadDeRecibida("b88253216")).toBe("ideas");
    expect(sociedadDeRecibida("A08092744")).toBeUndefined();
  });
  it("detecta operaciones entre sociedades del grupo", () => {
    expect(esIntragrupo("50855729S", "B87205951")).toEqual({ emisor: "rafa", receptor: "iberia" });
    expect(esIntragrupo("B87205951", "A08092744")).toBeNull();
    expect(esIntragrupo("B87205951", "B87205951")).toBeNull();
  });
  it("detecta inversión del sujeto pasivo", () => {
    expect(esInversionSujetoPasivo("US", 0)).toBe(true);
    expect(esInversionSujetoPasivo("ES", 0)).toBe(false);
  });
  it("comprueba el cuadre con retención", () => {
    // F260082: base 3.773,58 + IVA 792,46 − IRPF 566,04 = 4.000,00
    expect(cuadra({ base: 377358, cuotaIva: 79246, exenta: 0, retencion: 56604, total: 400000 })).toBe(true);
    expect(cuadra({ base: 100000, cuotaIva: 21000, exenta: 0, retencion: 0, total: 120000 })).toBe(false);
  });
  it("encuentra huecos, repetidos y desorden de fechas", () => {
    const a = anomaliasNumeracion([
      { id: 1, numero: "F2026-1262", fecha: "2026-08-03" },
      { id: 2, numero: "F2026-1263", fecha: "2026-08-04" },
      { id: 3, numero: "F2026-1264", fecha: "2026-08-03" },
      { id: 4, numero: "F2026-1267", fecha: "2026-10-01" },
    ]);
    expect(a.map((x) => x.clave)).toEqual(["orden:F2026-1264", "hueco:F2026-1265-1266"]);
  });
});
