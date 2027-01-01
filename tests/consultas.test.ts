import { describe, it, expect } from "vitest";
import { trimestreADeclarar } from "@/lib/consultas";

describe("trimestre a declarar", () => {
  it("en el primer mes de un trimestre propone el anterior", () => {
    expect(trimestreADeclarar(new Date(2027, 0, 1))).toEqual({ anio: 2026, t: 4 });
    expect(trimestreADeclarar(new Date(2027, 3, 15))).toEqual({ anio: 2027, t: 1 });
  });
  it("el resto del tiempo propone el actual", () => {
    expect(trimestreADeclarar(new Date(2027, 1, 10))).toEqual({ anio: 2027, t: 1 });
    expect(trimestreADeclarar(new Date(2027, 11, 31))).toEqual({ anio: 2027, t: 4 });
  });
});
