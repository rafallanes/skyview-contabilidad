import { Cabecera, SelectorSociedad } from "@/components/ui";
import { trimestreActual } from "@/lib/consultas";

export default function Exportar() {
  const { anio, t } = trimestreActual();
  return (
    <>
      <Cabecera eyebrow="Gestoría" titulo="Paquete trimestral." />
      <p className="mb-8 max-w-2xl text-fg-secondary">
        El Excel lleva un resumen con el IVA y las retenciones orientativas, y una hoja de emitidas y otra de recibidas con enlace a
        cada PDF. El ZIP añade los PDF de Drive y una lista de las facturas que no tienen PDF.
      </p>
      <form action="/api/exportar" className="sv-card flex max-w-2xl flex-wrap items-end gap-3">
        <label className="grid gap-1"><span className="sv-eyebrow">Sociedad</span><SelectorSociedad todas={false} /></label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Trimestre</span>
          <select name="t" defaultValue={t} className="sv-input">{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}T</option>)}</select>
        </label>
        <label className="grid gap-1"><span className="sv-eyebrow">Año</span><input name="anio" defaultValue={anio} className="sv-input w-24" /></label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Formato</span>
          <select name="formato" className="sv-input"><option value="xlsx">Excel</option><option value="zip">ZIP con PDF</option></select>
        </label>
        <button className="sv-btn sv-btn-primary">Descargar →</button>
      </form>
    </>
  );
}
