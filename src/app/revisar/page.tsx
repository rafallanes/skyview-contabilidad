import { asc, inArray } from "drizzle-orm";
import { db } from "@/db";
import { comentarios, type Comentario, type Factura } from "@/db/schema";
import { listarFacturas } from "@/lib/consultas";
import { Cabecera, Importe, Vacio, nombreSociedad } from "@/components/ui";
import { FormRevision } from "./FormRevision";
import { urlDrive } from "@/lib/google";
import { fechaHora } from "@/lib/importes";

export const dynamic = "force-dynamic";

type Accion = Comentario["accion"];

const ETIQUETA: Record<Accion, string> = {
  comentario: "Comentario",
  confirmada: "Confirmada",
  gestoria: "Enviada a la gestoría",
  resuelta_gestoria: "Resuelta por la gestoría",
  descartada: "Descartada",
};

function Historial({ cs }: { cs: Comentario[] }) {
  if (!cs.length) return null;
  return (
    <ol className="mt-3 grid gap-1 border-l border-graphite-40 pl-3 text-[12px]">
      {cs.map((c) => (
        <li key={c.id}>
          <span className="sv-num text-fg-secondary">
            {fechaHora(c.creadoEn)} · {c.autor}
          </span>
          {" · "}
          <span className="font-medium">{ETIQUETA[c.accion]}</span>
          {c.texto && <>: {c.texto}</>}
        </li>
      ))}
    </ol>
  );
}

function Tarjeta({
  f,
  cs,
  modo,
}: {
  f: Factura;
  cs: Comentario[];
  modo: "revisar" | "gestoria";
}) {
  return (
    <li className="sv-card">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <p className="sv-eyebrow mb-1">
            {nombreSociedad(f.sociedadId)} · {f.direccion}
            {f.confianza != null &&
              ` · confianza ${Math.round(f.confianza * 100)} %`}
          </p>
          <p className="sv-h3">
            {f.terceroNombre} · <span className="sv-num">{f.numero}</span>
          </p>
          <p className="sv-num text-fg-secondary">
            {f.fecha} · {f.terceroNif ?? "sin NIF"}
            {f.inversionSujetoPasivo && " · inversión del sujeto pasivo"}
          </p>
          {f.notas && (
            <p className="mt-2">
              <span className="font-medium">Por qué está aquí: </span>
              {f.notas}
            </p>
          )}
          <Historial cs={cs} />
        </div>
        <div className="text-right">
          <p className="text-[16px] font-semibold">
            <Importe c={f.total} />
          </p>
          <p className="text-fg-secondary">
            base <Importe c={f.base + f.exenta} /> · IVA{" "}
            <Importe c={f.cuotaIva} />
            {f.retencion > 0 && (
              <>
                {" "}
                · IRPF <Importe c={f.retencion} />
              </>
            )}
          </p>
        </div>
      </div>
      <FormRevision
        id={f.id}
        numero={f.numero}
        modo={modo}
        urlPdf={f.driveFileId ? urlDrive(f.driveFileId) : null}
      />
    </li>
  );
}

export default async function Revisar() {
  const [pendientes, gestoria] = await Promise.all([
    listarFacturas({ revisar: true }),
    listarFacturas({ gestoria: true }),
  ]);
  const ids = [...pendientes, ...gestoria].map((f) => f.id);
  const cs = ids.length
    ? await db()
        .select()
        .from(comentarios)
        .where(inArray(comentarios.facturaId, ids))
        .orderBy(asc(comentarios.creadoEn))
    : [];
  const de = (id: number) => cs.filter((c) => c.facturaId === id);
  return (
    <>
      <Cabecera eyebrow="Cola de revisión" titulo="Facturas a revisar." />
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Entran aquí las facturas leídas con poca seguridad, las que no cuadran y
        las que están en otra moneda. Comprueba el PDF: confírmala si está bien
        o mándala a la gestoría si tienes dudas. Las que van a la gestoría
        siguen contando en los totales y salen con tus comentarios en la hoja
        «Consultas gestoría» del Excel trimestral. Todo queda registrado con
        autor y fecha.
      </p>
      {pendientes.length === 0 ? (
        <Vacio>No hay nada pendiente de revisar.</Vacio>
      ) : (
        <ul className="grid gap-4">
          {pendientes.map((f) => (
            <Tarjeta key={f.id} f={f} cs={de(f.id)} modo="revisar" />
          ))}
        </ul>
      )}
      <h2 className="sv-h2 mb-4 mt-12">Pendientes de la gestoría.</h2>
      {gestoria.length === 0 ? (
        <Vacio>Ninguna factura espera a la gestoría.</Vacio>
      ) : (
        <ul className="grid gap-4">
          {gestoria.map((f) => (
            <Tarjeta key={f.id} f={f} cs={de(f.id)} modo="gestoria" />
          ))}
        </ul>
      )}
    </>
  );
}
