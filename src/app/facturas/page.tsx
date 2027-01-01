import Form from "next/form";
import {
  LIMITE_LISTA,
  listarFacturas,
  periodoDeUrl,
  trimestreADeclarar,
} from "@/lib/consultas";
import { SOCIEDAD_IDS } from "@/lib/sociedades";
import { BotonEnvio } from "@/components/BotonEnvio";
import { AvisoTope, Cabecera, SelectorSociedad, Vacio } from "@/components/ui";
import { TablaFacturas } from "@/components/TablaFacturas";

export const dynamic = "force-dynamic";

export default async function Facturas({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const sp = await searchParams;
  const dir = sp.dir === "recibida" ? "recibida" : "emitida";
  const { anio, t } = periodoDeUrl(sp, { anio: trimestreADeclarar().anio });
  const soc = sp.soc && SOCIEDAD_IDS.includes(sp.soc) ? sp.soc : undefined;
  const filas = await listarFacturas({ dir, soc, anio, t });
  return (
    <>
      <Cabecera
        eyebrow={t ? `${t}T ${anio}` : String(anio)}
        titulo={
          dir === "emitida" ? "Facturas emitidas." : "Facturas recibidas."
        }
      >
        <Form action="/facturas" className="flex flex-wrap gap-2">
          <input type="hidden" name="dir" value={dir} />
          <SelectorSociedad value={soc} />
          <select
            name="t"
            defaultValue={t ?? ""}
            className="sv-input"
            aria-label="Trimestre"
          >
            <option value="">Año completo</option>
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
          <BotonEnvio enCurso="Filtrando…" className="sv-btn sv-btn-secondary">
            Filtrar
          </BotonEnvio>
        </Form>
      </Cabecera>
      <AvisoTope n={filas.length} tope={LIMITE_LISTA} />
      {filas.length ? (
        <TablaFacturas filas={filas} conSociedad={!soc} />
      ) : (
        <Vacio>No hay facturas con estos filtros.</Vacio>
      )}
    </>
  );
}
