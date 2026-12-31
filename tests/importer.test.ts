import { describe, it, expect } from "vitest";
import { parseCsv } from "@/lib/importers/csv";
import { filaAFactura } from "@/lib/importers/emitidas";

const CSV = `numero;fecha;trimestre;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;tipo_rectificativa;archivo;file_id
F2026-1202;01/01/2026;1T;UNION PROFESIONAL;G80190796;Contenidos formativos;30.000,00;0%;0,00;exenta art. 20.Uno.26ª LIVA;;30.000,00;;;F2026-1202.pdf;abc
R2026-002;25/12/2026;4T;B. BRAUN SURGICAL, SA;A61123782;"Regularización; julio";-218,39;21%;-45,86;;;-264,25;F2026-1259 (03/07/2026);;R2026-002.pdf;def
`;

describe("importador de emitidas", () => {
  it("lee el CSV con comillas y separador dentro de campos", () => {
    const filas = parseCsv(CSV);
    expect(filas).toHaveLength(2);
    expect(filas[1].concepto).toBe("Regularización; julio");
  });
  it("trata la exención textual y las rectificativas", () => {
    const [a, b] = parseCsv(CSV).map((r) => filaAFactura(r, "iberia"));
    expect(a).toMatchObject({ base: 0, exenta: 3000000, total: 3000000, fecha: "2026-01-01", tipo: "ordinaria" });
    expect(b).toMatchObject({ tipo: "rectificativa", rectificaA: "F2026-1259", total: -26425, cuotaIva: -4586, revisar: false });
  });
  it("manda a revisión los tipos de IVA mixtos", () => {
    const [r] = parseCsv(CSV.replace("0%;0,00;exenta art. 20.Uno.26ª LIVA", "21% -> exenta;0,00;art. 20")).map((x) => filaAFactura(x, "iberia"));
    expect(r).toMatchObject({ tipoIva: null, revisar: true });
  });
});
