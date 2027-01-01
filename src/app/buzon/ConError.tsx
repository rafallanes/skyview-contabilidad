"use client";

import { useState, useTransition } from "react";
import { avisar } from "@/components/Avisos";
import { reintentar } from "./acciones";
import { conRed } from "@/lib/red";

const reintentarConRed = conRed(reintentar, (error) => ({ ok: false, error }));

type Doc = {
  origen: "drive" | "correo";
  id: string;
  nombre: string;
  detalle: string | null;
  fecha: string;
};

/** PDF y correos que se dejaron de reintentar tras varios fallos, con opción de volver a ponerlos en cola. */
export function ConError({ docs }: { docs: Doc[] }) {
  const [enCurso, setEnCurso] = useState<string | null>(null);
  const [hechos, setHechos] = useState<string[]>([]);
  const [, start] = useTransition();
  const visibles = docs.filter((d) => !hechos.includes(d.id));
  if (!visibles.length) return null;
  return (
    <section className="sv-card mb-8" aria-labelledby="con-error">
      <h2 id="con-error" className="sv-h3 mb-1">
        No se han podido leer
      </h2>
      <p className="mb-4 text-[14px] text-fg-secondary">
        Han fallado tres veces y ya no se reintentan solos, para no pagar
        lecturas inútiles. Revisa el PDF (que se abra, que no tenga contraseña)
        y pulsa «Reintentar».
      </p>
      <ul className="m-0 list-none divide-y divide-graphite-40 p-0 text-[14px]">
        {visibles.map((d) => (
          <li key={d.id} className="flex flex-wrap items-start gap-3 py-3">
            <span className="min-w-0 flex-1">
              {d.nombre}
              <span className="text-fg-secondary">
                {" "}
                · {d.origen === "correo" ? "correo" : "Drive"} · {d.fecha}
              </span>
              {d.detalle && (
                <span className="block text-[13px] text-fg-secondary">
                  {d.detalle}
                </span>
              )}
            </span>
            <button
              className="sv-btn sv-btn-secondary disabled:cursor-wait disabled:opacity-60"
              disabled={enCurso !== null}
              onClick={() => {
                setEnCurso(d.id);
                start(async () => {
                  const r = await reintentarConRed(d.origen, d.id);
                  if (r.ok) {
                    setHechos((h) => [...h, d.id]);
                    avisar(
                      `«${d.nombre}» vuelve a la cola: se leerá en la próxima pasada.`,
                    );
                  } else avisar(`No se ha podido: ${r.error}`, "error");
                  setEnCurso(null);
                });
              }}
            >
              {enCurso === d.id ? "Poniendo en cola…" : "Reintentar"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
