/** Conceptos que se comparan con la gestoría (sin dependencias de servidor: los usa también el formulario). */
export const CONCEPTOS = [
  {
    clave: "cuotaDevengada",
    etiqueta: "IVA devengado",
    ayuda: "Modelo 303, casilla 27 (total cuota devengada)",
  },
  {
    clave: "cuotaDeducible",
    etiqueta: "IVA deducible",
    ayuda: "Modelo 303, casilla 45 (total a deducir)",
  },
  {
    clave: "resultadoIva",
    etiqueta: "Resultado del IVA",
    ayuda: "Modelo 303, casilla 46 (resultado del régimen general)",
  },
  {
    clave: "retenciones",
    etiqueta: "Retenciones practicadas",
    ayuda: "Total de los modelos 111 y 115",
  },
] as const;
export type Concepto = (typeof CONCEPTOS)[number]["clave"];
