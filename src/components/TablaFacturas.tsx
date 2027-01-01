import type { Factura } from "@/db/schema";
import { Importe, nombreSociedad } from "./ui";
import { urlDrive } from "@/lib/google";

export function TablaFacturas({
  filas,
  conSociedad = true,
}: {
  filas: Factura[];
  conSociedad?: boolean;
}) {
  const tot = filas.reduce(
    (a, f) =>
      f.estadoPago === "anulada"
        ? a
        : {
            base: a.base + f.base + f.exenta,
            iva: a.iva + f.cuotaIva,
            total: a.total + f.total,
          },
    { base: 0, iva: 0, total: 0 },
  );
  return (
    <div className="overflow-x-auto">
      <table className="sv-table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Número</th>
            {conSociedad && <th>Sociedad</th>}
            <th>Tercero</th>
            <th className="text-right">Base</th>
            <th className="text-right">IVA</th>
            <th className="text-right">Total</th>
            <th>Cobro / pago</th>
            <th>PDF</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id}>
              <td className="sv-num whitespace-nowrap">{f.fecha}</td>
              <td className="sv-num whitespace-nowrap">
                {f.numero}
                {f.tipo !== "ordinaria" && (
                  <div className="sv-eyebrow">{f.tipo}</div>
                )}
              </td>
              {conSociedad && <td>{nombreSociedad(f.sociedadId)}</td>}
              <td>
                {f.terceroNombre}
                <div className="sv-num text-fg-secondary">
                  {f.terceroNif ?? "sin NIF"}
                  {f.inversionSujetoPasivo && " · ISP"}
                </div>
                {f.revisar && f.notas && (
                  <div className="mt-1 text-[12px] text-fg-secondary">
                    {f.notas}
                  </div>
                )}
              </td>
              <td className="text-right">
                <Importe c={f.base + f.exenta} />
              </td>
              <td className="text-right">
                <Importe c={f.cuotaIva} />
              </td>
              <td className="text-right font-medium">
                <Importe c={f.total} />
              </td>
              <td className="text-[12px]">
                {f.estadoPago}
                {f.revisar && <div className="font-medium">revisar</div>}
              </td>
              <td>
                {f.driveFileId ? (
                  <a
                    className="sv-link"
                    href={urlDrive(f.driveFileId)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir
                  </a>
                ) : (
                  <span className="text-fg-secondary">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        {filas.length > 0 && (
          <tfoot>
            <tr className="font-medium">
              <td className="px-3 py-3" colSpan={conSociedad ? 4 : 3}>
                {filas.length} facturas
              </td>
              <td className="px-3 py-3 text-right">
                <Importe c={tot.base} />
              </td>
              <td className="px-3 py-3 text-right">
                <Importe c={tot.iva} />
              </td>
              <td className="px-3 py-3 text-right">
                <Importe c={tot.total} />
              </td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
