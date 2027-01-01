import { revalidatePath } from "next/cache";
import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { comentarios, facturas, type Comentario, type Factura } from "@/db/schema";
import { auth } from "@/auth";
import { listarFacturas } from "@/lib/consultas";
import { Cabecera, Importe, Vacio, nombreSociedad } from "@/components/ui";
import { BotonDescartar } from "@/components/BotonDescartar";
import { urlDrive } from "@/lib/google";

export const dynamic = "force-dynamic";

type Accion = Comentario["accion"];

/** Registra la decisión (y el comentario, si lo hay) con autor y fecha. */
async function registrar(form: FormData, accion: Accion, cambios: Partial<Factura>, exigirTexto = false) {
  const id = Number(form.get("id"));
  if (!Number.isInteger(id)) return;
  const texto = String(form.get("comentario") ?? "").trim() || null;
  if (exigirTexto && !texto) return;
  if (accion === "comentario" && !texto) return;
  const autor = (await auth())?.user?.email ?? "desconocido";
  await db().transaction(async (tx) => {
    if (Object.keys(cambios).length) await tx.update(facturas).set(cambios).where(eq(facturas.id, id));
    await tx.insert(comentarios).values({ facturaId: id, autor, accion, texto });
  });
  revalidatePath("/revisar");
  revalidatePath("/");
}

async function confirmar(form: FormData) {
  "use server";
  await registrar(form, "confirmada", { revisar: false });
}
async function paraGestoria(form: FormData) {
  "use server";
  await registrar(form, "gestoria", { revisar: false, gestoria: true });
}
async function resueltaGestoria(form: FormData) {
  "use server";
  await registrar(form, "resuelta_gestoria", { gestoria: false });
}
async function comentar(form: FormData) {
  "use server";
  await registrar(form, "comentario", {});
}
async function descartar(form: FormData) {
  "use server";
  await registrar(form, "descartada", { revisar: false, gestoria: false, estadoPago: "anulada" }, true);
}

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
          <span className="sv-num text-fg-secondary">{c.creadoEn.toISOString().slice(0, 16).replace("T", " ")} · {c.autor}</span>
          {" · "}
          <span className="font-medium">{ETIQUETA[c.accion]}</span>
          {c.texto && <>: {c.texto}</>}
        </li>
      ))}
    </ol>
  );
}

function Tarjeta({ f, cs, modo }: { f: Factura; cs: Comentario[]; modo: "revisar" | "gestoria" }) {
  return (
    <li className="sv-card">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <p className="sv-eyebrow mb-1">
            {nombreSociedad(f.sociedadId)} · {f.direccion}
            {f.confianza != null && ` · confianza ${Math.round(f.confianza * 100)} %`}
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
          <p className="text-[16px] font-semibold"><Importe c={f.total} /></p>
          <p className="text-fg-secondary">
            base <Importe c={f.base + f.exenta} /> · IVA <Importe c={f.cuotaIva} />
            {f.retencion > 0 && <> · IRPF <Importe c={f.retencion} /></>}
          </p>
        </div>
      </div>
      <form className="mt-4 grid gap-3">
        <input type="hidden" name="id" value={f.id} />
        <textarea
          name="comentario"
          rows={2}
          placeholder={modo === "revisar" ? "Comentario para la gestoría o motivo (opcional; obligatorio para descartar)" : "Respuesta o nota de la gestoría"}
          className="sv-input h-auto py-2"
        />
        <div className="flex flex-wrap items-center gap-2">
          {f.driveFileId && (
            <a className="sv-btn sv-btn-secondary" href={urlDrive(f.driveFileId)} target="_blank" rel="noreferrer">Ver PDF</a>
          )}
          {modo === "revisar" ? (
            <>
              <button formAction={confirmar} className="sv-btn sv-btn-primary">Confirmar</button>
              <button formAction={paraGestoria} className="sv-btn sv-btn-secondary">Para la gestoría</button>
            </>
          ) : (
            <>
              <button formAction={resueltaGestoria} className="sv-btn sv-btn-primary">Resuelta</button>
              <button formAction={comentar} className="sv-btn sv-btn-secondary">Añadir comentario</button>
            </>
          )}
          <BotonDescartar action={descartar} />
        </div>
      </form>
    </li>
  );
}

export default async function Revisar() {
  const [pendientes, gestoria] = await Promise.all([listarFacturas({ revisar: true }), listarFacturas({ gestoria: true })]);
  const ids = [...pendientes, ...gestoria].map((f) => f.id);
  const cs = ids.length
    ? await db().select().from(comentarios).where(inArray(comentarios.facturaId, ids)).orderBy(asc(comentarios.creadoEn))
    : [];
  const de = (id: number) => cs.filter((c) => c.facturaId === id);
  return (
    <>
      <Cabecera eyebrow="Cola de revisión" titulo="Facturas a revisar." />
      <p className="mb-6 max-w-2xl text-fg-secondary">
        Entran aquí las facturas leídas con poca seguridad, las que no cuadran y las que están en otra moneda. Comprueba el PDF:
        confírmala si está bien o mándala a la gestoría si tienes dudas. Las que van a la gestoría siguen contando en los totales y salen
        con tus comentarios en la hoja «Consultas gestoría» del Excel trimestral. Todo queda registrado con autor y fecha.
      </p>
      {pendientes.length === 0 ? (
        <Vacio>No hay nada pendiente de revisar.</Vacio>
      ) : (
        <ul className="grid gap-4">
          {pendientes.map((f) => <Tarjeta key={f.id} f={f} cs={de(f.id)} modo="revisar" />)}
        </ul>
      )}
      <h2 className="sv-h2 mb-4 mt-12">Pendientes de la gestoría.</h2>
      {gestoria.length === 0 ? (
        <Vacio>Ninguna factura espera a la gestoría.</Vacio>
      ) : (
        <ul className="grid gap-4">
          {gestoria.map((f) => <Tarjeta key={f.id} f={f} cs={de(f.id)} modo="gestoria" />)}
        </ul>
      )}
    </>
  );
}
