import { Cabecera } from "@/components/ui";
import { trimestreADeclarar } from "@/lib/consultas";
import { SOCIEDADES } from "@/lib/sociedades";
import { FormExportar } from "./FormExportar";

export default function Exportar() {
  const { anio, t } = trimestreADeclarar();
  return (
    <>
      <Cabecera eyebrow="Gestoría" titulo="Paquete trimestral." />
      <p className="mb-8 max-w-2xl text-fg-secondary">
        El Excel lleva un resumen con el IVA y las retenciones orientativas, y
        una hoja de emitidas y otra de recibidas con enlace a cada PDF. El ZIP
        añade los PDF de Drive y una lista de las facturas que no tienen PDF.
      </p>
      <FormExportar
        sociedades={SOCIEDADES.map(({ id, nombre }) => ({ id, nombre }))}
        anio={anio}
        t={t}
      />
    </>
  );
}
