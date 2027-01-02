import { SOCIEDADES } from "@/lib/sociedades";
import { Cabecera } from "@/components/ui";
import { FormImportar } from "./FormImportar";

export const maxDuration = 120;

export default function Importar() {
  return (
    <>
      <Cabecera eyebrow="Emitidas" titulo="Importar facturas emitidas." />
      <p className="mb-8 max-w-2xl text-fg-secondary">
        Sube el CSV de ventas de Facturel (columnas numero, fecha, cliente,
        nif_cliente, concepto, base, tipo_iva, cuota_iva, exenta, irpf, total,
        rectifica_a y file_id) o, para el autónomo, el Excel que exporta Holded
        en Ventas → Facturas → Exportar. Las facturas que ya existen no se
        duplican: si cambiaron en el facturador, se actualizan.
      </p>
      <FormImportar
        sociedades={SOCIEDADES.map(({ id, nombre }) => ({ id, nombre }))}
      />
    </>
  );
}
