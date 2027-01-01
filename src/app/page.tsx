import Link from "next/link";
import Form from "next/form";
import { BotonEnvio } from "@/components/BotonEnvio";
import { EnlaceDescarga } from "@/components/EnlaceDescarga";
import {
  LIMITE_LISTA,
  listarFacturas,
  periodoDeUrl,
  trimestreADeclarar,
  anomaliasPendientes,
} from "@/lib/consultas";
import { resumir } from "@/lib/resumen";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { saludAutomatizaciones } from "@/lib/orden/ejecuciones";
import { SOCIEDADES } from "@/lib/sociedades";
import { AvisoTope, Cabecera, Importe } from "@/components/ui";

export const dynamic = "force-dynamic";

const TIPOS_ANOMALIA = {
  duplicado: "Duplicado",
  numeracion: "Numeración",
  nif: "NIF",
  sin_pdf: "Sin PDF",
  cuadre: "Cuadre",
} as const;

export default async function Inicio({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const sp = await searchParams;
  const actual = trimestreADeclarar();
  const periodo = periodoDeUrl(sp, actual);
  const anio = periodo.anio;
  const t = periodo.t ?? actual.t;
  const [fs, anom, avisos] = await Promise.all([
    listarFacturas({ anio, t }),
    anomaliasPendientes(),
    saludAutomatizaciones(db() as unknown as Db),
  ]);
  const porSoc = SOCIEDADES.map((s) => ({
    s,
    r: resumir(fs.filter((f) => f.sociedadId === s.id)),
  }));
  const revisar = fs.filter((f) => f.revisar).length;

  return (
    <>
      <Cabecera eyebrow={`${t}T ${anio}`} titulo="Situación del trimestre.">
        <Form action="/" className="flex flex-wrap gap-2">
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

      <AvisoTope n={fs.length} tope={LIMITE_LISTA} />
      {avisos.length > 0 && (
        <div role="alert" className="mb-6 rounded-md border border-onyx p-4">
          {avisos.map((a) => (
            <p key={a} className="m-0">
              {a}
            </p>
          ))}
          <Link className="sv-link mt-2 inline-block" href="/drive">
            Ver el estado de las automatizaciones
          </Link>
        </div>
      )}
      {revisar > 0 && (
        <p className="mb-6 rounded-md border border-onyx p-4">
          <span className="font-medium">
            {revisar === 1
              ? "1 factura pendiente"
              : `${revisar} facturas pendientes`}{" "}
            de revisar
          </span>{" "}
          en este trimestre.{" "}
          <Link className="sv-link" href="/revisar">
            Revisarlas
          </Link>
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {porSoc.map(({ s, r }) => (
          <section key={s.id} className="sv-card">
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="sv-h3">{s.nombre}</h2>
              <span className="sv-num text-fg-secondary">{s.nif}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
              <Dato
                label={`Emitido · ${r.emitidas}`}
                c={r.baseEmitida + r.exentoEmitido}
              />
              <Dato label={`Recibido · ${r.recibidas}`} c={r.baseRecibida} />
              <Dato label="IVA repercutido" c={r.ivaRepercutido} />
              <Dato label="IVA soportado" c={r.ivaSoportado} />
              <Dato
                label="Resultado IVA (orientativo)"
                c={r.ivaResultado}
                destacado
              />
              <Dato
                label="Retenciones practicadas"
                c={r.retencionesPracticadas}
              />
            </dl>
            {r.otraMoneda > 0 && (
              <p className="mt-4 mb-0 text-[13px] text-fg-secondary">
                {r.otraMoneda === 1 ? "1 factura" : `${r.otraMoneda} facturas`}{" "}
                en otra moneda sin sumar: pasa el importe a euros en la
                revisión.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-4 text-[13px]">
              <Link
                className="sv-link"
                href={`/facturas?dir=emitida&soc=${s.id}&anio=${anio}&t=${t}`}
              >
                Emitidas
              </Link>
              <Link
                className="sv-link"
                href={`/facturas?dir=recibida&soc=${s.id}&anio=${anio}&t=${t}`}
              >
                Recibidas
              </Link>
              <EnlaceDescarga
                url={`/api/exportar?soc=${s.id}&anio=${anio}&t=${t}`}
              >
                Excel del trimestre
              </EnlaceDescarga>
            </div>
          </section>
        ))}
      </div>

      <section className="mt-10">
        <h2 className="sv-h3 mb-3">Anomalías pendientes</h2>
        {anom.length === 0 ? (
          <p className="text-fg-secondary">Sin anomalías.</p>
        ) : (
          <ul className="divide-y divide-graphite-40 border-y border-graphite-40">
            {anom.map((a) => (
              <li key={a.id} className="flex gap-4 py-2">
                <span className="sv-eyebrow w-28 shrink-0 pt-0.5">
                  {TIPOS_ANOMALIA[a.tipo]}
                </span>
                <span>{a.detalle}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-10 text-[12px] text-fg-secondary">
        Cifras orientativas a partir de las facturas registradas. Los modelos
        definitivos los valida la gestoría.
      </p>
    </>
  );
}

function Dato({
  label,
  c,
  destacado,
}: {
  label: string;
  c: number;
  destacado?: boolean;
}) {
  return (
    <div>
      <dt className="sv-eyebrow">{label}</dt>
      <dd className={destacado ? "text-[16px] font-semibold" : ""}>
        <Importe c={c} />
      </dd>
    </div>
  );
}
