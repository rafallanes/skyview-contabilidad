import { db } from "@/db";
import {
  carpetasDrive,
  indicesDrive,
  type Ejecucion,
  type Incidencia,
} from "@/db/schema";
import type { Db } from "@/lib/repositorio";
import { urlDrive } from "@/lib/google";
import { fechaHora, hoyMadrid } from "@/lib/importes";
import {
  saludAutomatizaciones,
  ultimaEjecucion,
} from "@/lib/orden/ejecuciones";
import { SOCIEDADES } from "@/lib/sociedades";
import { Cabecera, nombreSociedad } from "@/components/ui";
import { BotonOrdenar } from "./BotonOrdenar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const carpeta = (id: string) => `https://drive.google.com/drive/folders/${id}`;

const TIPOS: Record<Incidencia["tipo"], string> = {
  pdf_borrado: "PDF borrado de Drive",
  pdf_papelera: "PDF en la papelera",
  huerfano: "En Drive sin factura en la app",
  sin_pdf: "Facturas sin PDF",
  error: "Errores",
};

export default async function PaginaDrive() {
  const d = db() as unknown as Db;
  const [ingesta, orden, avisos, carpetas, indices] = await Promise.all([
    ultimaEjecucion(d, "ingesta"),
    ultimaEjecucion(d, "orden"),
    saludAutomatizaciones(d),
    d.select().from(carpetasDrive),
    d.select().from(indicesDrive),
  ]);
  const anioActual = hoyMadrid().anio;
  const id = (clave: string) =>
    carpetas.find((c) => c.clave === clave)?.driveId;
  const incidencias = orden?.incidencias ?? [];
  const grupos = (Object.keys(TIPOS) as Incidencia["tipo"][])
    .map((t) => ({ t, items: incidencias.filter((i) => i.tipo === t) }))
    .filter((g) => g.items.length);

  return (
    <>
      <Cabecera eyebrow="Drive y automatizaciones" titulo="Todo en su sitio." />
      <p className="mb-8 max-w-3xl text-fg-secondary">
        Cada mañana, después de leer el buzón, se comprueba que cada factura de
        la app tiene su PDF en Drive, en la carpeta de su sociedad y trimestre y
        con el nombre «fecha proveedor número». Lo que no está en su sitio se
        corrige; lo que no se puede corregir solo aparece abajo. Después se
        rehace el índice de cada trimestre que haya cambiado.
      </p>

      {avisos.length > 0 && (
        <div role="alert" className="mb-8 rounded-md border border-onyx p-4">
          {avisos.map((a) => (
            <p key={a} className="m-0">
              {a}
            </p>
          ))}
        </div>
      )}

      <section className="mb-10 grid gap-4 md:grid-cols-2">
        <Pasada
          titulo="Lectura del buzón y de Drive"
          e={ingesta}
          detalle={(r) =>
            `${r.correos ?? 0} correos · ${r.pdfs ?? 0} PDF · ${r.nuevas ?? 0} facturas nuevas`
          }
        />
        <Pasada
          titulo="Orden y verificación de Drive"
          e={orden}
          detalle={(r) =>
            `${r.facturas ?? 0} facturas · ${r.enOrden ?? 0} en orden · ${r.movidas ?? 0} ordenadas · ${r.indices ?? 0} índices rehechos`
          }
        />
      </section>

      <section className="mb-10">
        <BotonOrdenar />
      </section>

      <section className="mb-10" aria-labelledby="incidencias">
        <h2 id="incidencias" className="sv-h3 mb-3">
          Incidencias de la última verificación
        </h2>
        {!orden ? (
          <p className="text-fg-secondary">
            Todavía no se ha hecho ninguna verificación.
          </p>
        ) : grupos.length === 0 ? (
          <p className="text-fg-secondary">
            Ninguna: la app y Drive coinciden.
          </p>
        ) : (
          grupos.map((g) => (
            <div key={g.t} className="mb-6">
              <p className="sv-eyebrow mb-2">
                {TIPOS[g.t]} · {g.items.length}
              </p>
              <ul className="m-0 list-none divide-y divide-graphite-40 border-y border-graphite-40 p-0 text-[14px]">
                {g.items.slice(0, 100).map((i, k) => (
                  <li key={k} className="flex flex-wrap gap-x-3 py-2">
                    {i.sociedadId && (
                      <span className="text-fg-secondary">
                        {nombreSociedad(i.sociedadId)}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">{i.detalle}</span>
                    {i.fileId && (
                      <a
                        className="sv-link"
                        href={urlDrive(i.fileId)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Abrir en Drive
                      </a>
                    )}
                  </li>
                ))}
              </ul>
              {g.items.length > 100 && (
                <p className="text-[13px] text-fg-secondary">
                  Y {g.items.length - 100} más.
                </p>
              )}
            </div>
          ))
        )}
      </section>

      <section aria-labelledby="carpetas">
        <h2 id="carpetas" className="sv-h3 mb-3">
          Carpetas
        </h2>
        <div className="overflow-x-auto">
          <table className="sv-table">
            <thead>
              <tr>
                <th>Sociedad</th>
                <th>{anioActual}</th>
                <th>Entrada</th>
                <th>Cierre 2026</th>
                <th>Índices</th>
              </tr>
            </thead>
            <tbody>
              {SOCIEDADES.map((s) => {
                const raiz = id(`${s.id}:${anioActual}`);
                const entrada = id(`${s.id}:entrada`);
                const ind = indices
                  .filter((i) => i.clave.startsWith(`${s.id}:`))
                  .sort((a, b) =>
                    b.clave.localeCompare(a.clave, "es", { numeric: true }),
                  );
                return (
                  <tr key={s.id}>
                    <td>{s.nombre}</td>
                    <td>
                      {raiz ? (
                        <a
                          className="sv-link"
                          href={carpeta(raiz)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Abrir
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {entrada ? (
                        <a
                          className="sv-link"
                          href={carpeta(entrada)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Abrir
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      {s.driveEmitidas && (
                        <a
                          className="sv-link"
                          href={carpeta(s.driveEmitidas)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Emitidas
                        </a>
                      )}
                      {" · "}
                      {s.driveRecibidas && (
                        <a
                          className="sv-link"
                          href={carpeta(s.driveRecibidas)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Recibidas
                        </a>
                      )}
                    </td>
                    <td className="text-[13px]">
                      {ind.length === 0
                        ? "—"
                        : ind.slice(0, 4).map((i, k) => {
                            const [, anio, t] = i.clave.split(":");
                            return (
                              <span key={i.clave}>
                                {k > 0 && " · "}
                                <a
                                  className="sv-link"
                                  href={`https://docs.google.com/spreadsheets/d/${i.driveId}/edit`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {t}T {anio}
                                </a>
                              </span>
                            );
                          })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] text-fg-secondary">
          Para meter una factura a mano, déjala en la carpeta «Entrada» de su
          sociedad (o en «03 Recibidas» del cierre de 2026): la app la lee, la
          renombra y la mueve a su trimestre.
        </p>
      </section>
    </>
  );
}

function Pasada({
  titulo,
  e,
  detalle,
}: {
  titulo: string;
  e: Ejecucion | null;
  detalle: (r: Record<string, number | string>) => string;
}) {
  return (
    <div className="sv-card">
      <p className="sv-eyebrow mb-2">{titulo}</p>
      {e ? (
        <>
          <p className="m-0 font-medium">
            {e.ok ? "Correcta" : "Falló"} · {fechaHora(e.fin)} ·{" "}
            {e.origen === "cron" ? "automática" : "manual"}
          </p>
          <p className="m-0 mt-1 text-[14px] text-fg-secondary">
            {e.ok
              ? detalle(e.resumen)
              : (e.incidencias[0]?.detalle ?? "Sin detalle.")}
          </p>
        </>
      ) : (
        <p className="m-0 text-fg-secondary">Aún no se ha ejecutado.</p>
      )}
    </div>
  );
}
