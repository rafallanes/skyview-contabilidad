import Form from "next/form";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { cuadre } from "@/lib/cuadre";
import { periodoDeUrl, trimestreADeclarar } from "@/lib/consultas";
import { SOCIEDAD_IDS } from "@/lib/sociedades";
import { urlDrive } from "@/lib/google";
import { fechaHora } from "@/lib/importes";
import { BotonEnvio } from "@/components/BotonEnvio";
import {
  Cabecera,
  Importe,
  SelectorSociedad,
  nombreSociedad,
} from "@/components/ui";
import { FormDeclaracion } from "./FormDeclaracion";

export const dynamic = "force-dynamic";

export default async function PaginaCuadre({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const sp = await searchParams;
  const actual = trimestreADeclarar();
  const p = periodoDeUrl(sp, actual);
  const anio = p.anio;
  const t = p.t ?? actual.t;
  const soc = sp.soc && SOCIEDAD_IDS.includes(sp.soc) ? sp.soc : "iberia";
  const c = await cuadre(db() as unknown as Db, soc, anio, t);
  const pendientes = c.filas.filter(
    (f) => f.gestoria !== null && !f.coincide,
  ).length;
  const sinDatos = c.filas.every((f) => f.gestoria === null);

  return (
    <>
      <Cabecera
        eyebrow={`Cuadre con la gestoría · ${t}T ${anio}`}
        titulo={nombreSociedad(soc) + "."}
      >
        <Form action="/cuadre" className="flex flex-wrap gap-2">
          <SelectorSociedad value={soc} todas={false} />
          <select
            name="t"
            defaultValue={t}
            className="sv-input"
            aria-label="Trimestre"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}T
              </option>
            ))}
          </select>
          <input
            name="anio"
            defaultValue={anio}
            className="sv-input w-24"
            inputMode="numeric"
            aria-label="Año"
          />
          <BotonEnvio enCurso="Cargando…" className="sv-btn sv-btn-secondary">
            Ver
          </BotonEnvio>
        </Form>
      </Cabecera>

      <p className="mb-8 max-w-3xl text-fg-secondary">
        Cuando la gestoría presente los modelos del trimestre, copia aquí sus
        cifras. Si coinciden con las de la app (con un margen de 1 € por
        redondeos), las dos contabilidades cuadran. Si no, abajo tienes las
        facturas que suelen explicar la diferencia.
      </p>

      <section className="mb-8" aria-labelledby="comparacion">
        <h2 id="comparacion" className="sv-h3 mb-3">
          {sinDatos
            ? "Cifras de la app"
            : pendientes
              ? `${pendientes === 1 ? "1 diferencia" : `${pendientes} diferencias`}.`
              : "Cuadra."}
        </h2>
        <div className="overflow-x-auto">
          <table className="sv-table">
            <thead>
              <tr>
                <th>Concepto</th>
                <th className="text-right">App</th>
                <th className="text-right">Gestoría</th>
                <th className="text-right">Diferencia</th>
                <th>Estado</th>
              </tr>
            </thead>
            <tbody>
              {c.filas.map((f) => (
                <tr key={f.clave}>
                  <td>{f.etiqueta}</td>
                  <td className="text-right">
                    <Importe c={f.app} />
                  </td>
                  <td className="text-right">
                    {f.gestoria === null ? "—" : <Importe c={f.gestoria} />}
                  </td>
                  <td className="text-right">
                    {f.diferencia === null ? "—" : <Importe c={f.diferencia} />}
                  </td>
                  <td
                    className={
                      f.coincide === false
                        ? "font-semibold"
                        : "text-fg-secondary"
                    }
                  >
                    {f.coincide === null
                      ? "Sin dato"
                      : f.coincide
                        ? "Coincide"
                        : "No coincide"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[13px] text-fg-secondary">
          {c.nFacturas} facturas en el trimestre.{" "}
          {c.declaracion &&
            `Cifras de la gestoría guardadas por ${c.declaracion.autor} el ${fechaHora(c.declaracion.actualizadoEn)}.`}
        </p>
      </section>

      <section className="mb-10 max-w-3xl">
        <FormDeclaracion
          key={`${soc}-${anio}-${t}`}
          soc={soc}
          anio={anio}
          t={t}
          valores={Object.fromEntries(
            c.filas.map((f) => [f.clave, f.gestoria]),
          )}
        />
      </section>

      <section aria-labelledby="sospechosas">
        <h2 id="sospechosas" className="sv-h3 mb-3">
          Facturas a mirar si no cuadra
        </h2>
        {c.sospechosas.length === 0 ? (
          <p className="text-fg-secondary">
            Ninguna: todas están revisadas, en euros y con su PDF.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="sv-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Número</th>
                  <th>Tercero</th>
                  <th className="text-right">Total</th>
                  <th>Motivo</th>
                  <th>PDF</th>
                </tr>
              </thead>
              <tbody>
                {c.sospechosas.map(({ f, motivo }) => (
                  <tr key={f.id}>
                    <td className="sv-num whitespace-nowrap">{f.fecha}</td>
                    <td className="sv-num">{f.numero}</td>
                    <td>{f.terceroNombre}</td>
                    <td className="text-right">
                      <Importe c={f.total} />
                    </td>
                    <td>{motivo}</td>
                    <td>
                      {f.driveFileId ? (
                        <a
                          className="sv-link"
                          href={urlDrive(f.driveFileId)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Ver
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-[13px] text-fg-secondary">
          La gestoría puede tratar de otra forma gastos no deducibles, prorratas
          o compensaciones de trimestres anteriores: una diferencia no siempre
          es un error, pero siempre tiene una explicación.
        </p>
      </section>
    </>
  );
}
