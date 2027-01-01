import Form from "next/form";
import { listarFacturas, trimestreADeclarar } from "@/lib/consultas";
import { BotonEnvio } from "@/components/BotonEnvio";
import { Cabecera, SelectorSociedad, Vacio } from "@/components/ui";
import { TablaFacturas } from "@/components/TablaFacturas";

export const dynamic = "force-dynamic";

export default async function Facturas({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const dir = sp.dir === "recibida" ? "recibida" : "emitida";
  const anio = Number(sp.anio) || trimestreADeclarar().anio;
  const t = Number(sp.t) || undefined;
  const filas = await listarFacturas({ dir, soc: sp.soc, anio, t });
  return (
    <>
      <Cabecera eyebrow={t ? `${t}T ${anio}` : String(anio)} titulo={dir === "emitida" ? "Facturas emitidas." : "Facturas recibidas."}>
        <Form action="/facturas" className="flex gap-2">
          <input type="hidden" name="dir" value={dir} />
          <SelectorSociedad value={sp.soc} />
          <select name="t" defaultValue={t ?? ""} className="sv-input">
            <option value="">Año completo</option>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}T</option>)}
          </select>
          <input name="anio" defaultValue={anio} className="sv-input w-24" inputMode="numeric" />
          <BotonEnvio enCurso="Filtrando…" className="sv-btn sv-btn-secondary">Filtrar</BotonEnvio>
        </Form>
      </Cabecera>
      {filas.length ? <TablaFacturas filas={filas} conSociedad={!sp.soc} /> : <Vacio>No hay facturas con estos filtros.</Vacio>}
    </>
  );
}
