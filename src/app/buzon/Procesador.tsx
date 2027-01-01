"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { procesarLote } from "./acciones";
import { avisar } from "@/components/Avisos";
import type { ItemIngesta } from "@/lib/ingest/drive";

type Pend = { correos: number; pdfs: number };
type Fase = "parado" | "procesando" | "parando" | "hecho" | "error";

const ETIQUETA: Record<ItemIngesta["resultado"], string> = {
  nueva: "Nueva",
  "a revisar": "Nueva · a revisar",
  repetida: "Ya estaba",
  "no es factura": "No es factura",
  error: "Error",
};

export function Procesador({ inicial }: { inicial: Pend | null }) {
  const router = useRouter();
  const [pend, setPend] = useState<Pend | null>(inicial);
  const [fase, setFase] = useState<Fase>("parado");
  const [log, setLog] = useState<ItemIngesta[]>([]);
  const [hechos, setHechos] = useState(0);
  const [inicio, setInicio] = useState({ total: 0, t: 0 });
  const [error, setError] = useState("");
  const parar = useRef(false);

  // Si se sale de la página a mitad, el bucle se detiene tras la tanda en curso: así no queda
  // un proceso invisible que choque con otro al volver a pulsar.
  useEffect(
    () => () => {
      parar.current = true;
    },
    [],
  );

  // Aviso si se cierra la pestaña a mitad.
  useEffect(() => {
    if (fase !== "procesando") return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", h);
    return () => removeEventListener("beforeunload", h);
  }, [fase]);

  async function empezar() {
    parar.current = false;
    setFase("procesando");
    setError("");
    setLog([]);
    setHechos(0);
    const total = pend ? pend.correos + pend.pdfs : 0;
    setInicio({ total, t: Date.now() });
    let n = 0;
    let vacios = 0;
    const fallidos: string[] = [];
    while (!parar.current) {
      let r: Awaited<ReturnType<typeof procesarLote>>;
      try {
        r = await procesarLote(fallidos);
      } catch {
        // La llamada no ha llegado a responder (red, tiempo agotado, nueva versión desplegada).
        r = {
          items: [],
          pendientes: pend ?? { correos: 0, pdfs: 0 },
          error:
            "Se ha perdido la conexión con el servidor. Lo ya leído está guardado: recarga la página y vuelve a pulsar «Procesar ahora».",
        };
      }
      if (r.error) {
        setError(r.error);
        setFase("error");
        avisar(
          "La lectura se ha detenido por un error. Mira el detalle en el Buzón.",
          "error",
        );
        return;
      }
      n += r.items.length;
      for (const i of r.items)
        if (i.resultado === "error" && i.id)
          fallidos.push(`${i.origen}:${i.id}`);
      setHechos(n);
      setLog((l) => [...r.items, ...l]);
      setPend(r.pendientes);
      const quedan = r.pendientes.correos + r.pendientes.pdfs;
      // Si varias tandas seguidas no avanzan, lo que queda falla siempre: se para.
      const avanza = r.items.some((i) => i.resultado !== "error");
      vacios = avanza ? 0 : vacios + 1;
      if (quedan === 0 || vacios >= 2) break;
    }
    setFase(parar.current ? "parado" : "hecho");
    avisar(
      parar.current
        ? `Lectura parada: ${n} procesados.`
        : `Lectura terminada: ${n} procesados.`,
    );
    router.refresh();
  }

  const quedan = pend ? pend.correos + pend.pdfs : null;
  const total = Math.max(inicio.total, hechos + (quedan ?? 0));
  const pct = total ? Math.round((100 * hechos) / total) : 0;
  const seg = hechos
    ? ((Date.now() - inicio.t) / 1000 / hechos) * (quedan ?? 0)
    : 0;
  const cuenta = (r: ItemIngesta["resultado"]) =>
    log.filter((i) => i.resultado === r).length;
  const enMarcha = fase === "procesando" || fase === "parando";

  return (
    <section className="sv-card mb-8" aria-live="polite">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1">
          {quedan === null ? (
            <p className="m-0 text-fg-secondary">
              No se ha podido contar lo pendiente.
            </p>
          ) : enMarcha ? (
            <p className="m-0">
              <strong className="font-medium">
                {fase === "parando"
                  ? "Terminando la tanda en curso…"
                  : "Leyendo facturas…"}
              </strong>{" "}
              <span className="sv-num">{hechos}</span> de{" "}
              <span className="sv-num">{total}</span>
              {hechos > 0 && quedan > 0 && (
                <span className="text-fg-secondary">
                  {" "}
                  · quedan unos {Math.max(1, Math.round(seg / 60))} min
                </span>
              )}
            </p>
          ) : fase === "hecho" ? (
            <p className="m-0">
              <strong className="font-medium">
                {quedan === 0
                  ? "Todo al día."
                  : "Se ha parado: lo que queda da error."}
              </strong>{" "}
              <span className="text-fg-secondary">
                {cuenta("nueva") + cuenta("a revisar")} nuevas,{" "}
                {cuenta("repetida")} ya estaban, {cuenta("no es factura")} no
                eran factura
                {cuenta("error") > 0 && `, ${cuenta("error")} con error`}.
              </span>
            </p>
          ) : (
            <p className="m-0">
              <span className="sv-num">{quedan}</span> por leer:{" "}
              <span className="sv-num">{pend!.correos}</span> correos y{" "}
              <span className="sv-num">{pend!.pdfs}</span> PDF en Drive.
              {quedan === 0 && (
                <span className="text-fg-secondary"> Todo al día.</span>
              )}
            </p>
          )}
        </div>
        {enMarcha ? (
          <button
            className="sv-btn sv-btn-secondary"
            disabled={fase === "parando"}
            onClick={() => {
              parar.current = true;
              setFase("parando");
            }}
          >
            {fase === "parando" ? "Parando…" : "Parar"}
          </button>
        ) : (
          <button
            className="sv-btn sv-btn-primary disabled:pointer-events-none disabled:opacity-40"
            onClick={empezar}
            disabled={quedan === 0}
          >
            Procesar ahora →
          </button>
        )}
      </div>

      {(enMarcha || fase === "hecho" || log.length > 0) && (
        <div
          className="mt-4 h-1 overflow-hidden rounded-sm bg-graphite-40"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full bg-onyx transition-[width] duration-300 ${enMarcha && hechos === 0 ? "w-1/12 animate-pulse" : ""}`}
            style={enMarcha && hechos === 0 ? undefined : { width: `${pct}%` }}
          />
        </div>
      )}
      {enMarcha && hechos === 0 && (
        <p className="mt-2 mb-0 text-[12px] text-fg-secondary">
          Cada tanda lee hasta cuatro PDF a la vez y tarda alrededor de un
          minuto. Puedes seguir usando la app en otra pestaña.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 mb-0 border-l-2 border-onyx pl-3">
          {error}
        </p>
      )}

      {log.length > 0 && (
        <ul className="mt-4 mb-0 max-h-72 list-none overflow-y-auto p-0 text-[13px]">
          {log.map((i, k) => (
            <li
              key={`${log.length - k}`}
              className="flex gap-3 border-b border-graphite-40 py-2"
            >
              <span
                className={`w-36 shrink-0 ${i.resultado === "error" || i.resultado === "a revisar" ? "font-medium text-onyx" : "text-fg-secondary"}`}
              >
                {ETIQUETA[i.resultado]}
              </span>
              <span className="min-w-0 flex-1">
                {i.nombre}
                <span className="text-fg-secondary">
                  {" "}
                  · {i.origen === "correo" ? "correo" : "Drive"}
                </span>
                {i.detalle && (
                  <span className="block text-fg-secondary">{i.detalle}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {fase === "hecho" && cuenta("a revisar") + cuenta("error") > 0 && (
        <p className="mt-4 mb-0">
          <Link href="/revisar" className="sv-link">
            Ver las {cuenta("a revisar")} facturas a revisar →
          </Link>
        </p>
      )}
    </section>
  );
}
