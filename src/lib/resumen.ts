import type { Factura } from "@/db/schema";

export type Resumen = {
  emitidas: number;
  recibidas: number;
  baseEmitida: number;
  ivaRepercutido: number;
  exentoEmitido: number;
  baseRecibida: number;
  ivaSoportado: number;
  ivaAutorepercutidoISP: number;
  retencionesSoportadas: number; // nos retienen los clientes (pago a cuenta)
  retencionesPracticadas: number; // retenemos a proveedores (modelo 111/115)
  ivaResultado: number; // positivo: a ingresar
  revisar: number;
  /** Facturas en otra moneda: no se suman hasta tener el cambio a euros. */
  otraMoneda: number;
};

/**
 * Resumen fiscal orientativo. En inversión del sujeto pasivo el IVA se autorrepercute
 * y se soporta a la vez (efecto neutro), al tipo general del 21 %.
 */
export function resumir(
  fs: (Pick<
    Factura,
    | "direccion"
    | "base"
    | "cuotaIva"
    | "exenta"
    | "retencion"
    | "inversionSujetoPasivo"
    | "revisar"
    | "estadoPago"
  > &
    Partial<Pick<Factura, "tipo" | "moneda">>)[],
): Resumen {
  const r: Resumen = {
    emitidas: 0,
    recibidas: 0,
    baseEmitida: 0,
    ivaRepercutido: 0,
    exentoEmitido: 0,
    baseRecibida: 0,
    ivaSoportado: 0,
    ivaAutorepercutidoISP: 0,
    retencionesSoportadas: 0,
    retencionesPracticadas: 0,
    ivaResultado: 0,
    revisar: 0,
    otraMoneda: 0,
  };
  for (const f of fs) {
    // Las anuladas y las proformas no tienen efecto fiscal.
    if (f.estadoPago === "anulada" || f.tipo === "proforma") continue;
    // Sumar dólares como si fueran euros falsearía el IVA: se cuentan aparte.
    if (f.moneda && f.moneda !== "EUR") {
      r.otraMoneda++;
      continue;
    }
    if (f.revisar) r.revisar++;
    if (f.direccion === "emitida") {
      r.emitidas++;
      r.baseEmitida += f.base;
      r.ivaRepercutido += f.cuotaIva;
      r.exentoEmitido += f.exenta;
      r.retencionesSoportadas += f.retencion;
    } else {
      r.recibidas++;
      r.baseRecibida += f.base + f.exenta;
      r.ivaSoportado += f.cuotaIva;
      r.retencionesPracticadas += f.retencion;
      if (f.inversionSujetoPasivo) {
        const isp = Math.round(f.base * 0.21);
        r.ivaAutorepercutidoISP += isp;
        r.ivaSoportado += isp;
      }
    }
  }
  r.ivaResultado = r.ivaRepercutido + r.ivaAutorepercutidoISP - r.ivaSoportado;
  return r;
}

export function rangoTrimestre(anio: number, t: number) {
  const desde = `${anio}-${String((t - 1) * 3 + 1).padStart(2, "0")}-01`;
  const finMes = t * 3;
  const ultimo = new Date(Date.UTC(anio, finMes, 0)).getUTCDate();
  return {
    desde,
    hasta: `${anio}-${String(finMes).padStart(2, "0")}-${ultimo}`,
  };
}
