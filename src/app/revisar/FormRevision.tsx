"use client";

import { useState, useTransition } from "react";
import { avisar } from "@/components/Avisos";
import { decidir, type Decision } from "./acciones";
import { conRed } from "@/lib/red";

const decidirConRed = conRed(decidir, (error) => ({
  ok: false as const,
  error,
}));

const BOTONES: Record<
  "revisar" | "gestoria",
  { accion: Decision; texto: string; primario?: boolean }[]
> = {
  revisar: [
    { accion: "confirmada", texto: "Confirmar", primario: true },
    { accion: "gestoria", texto: "Para la gestoría" },
  ],
  gestoria: [
    { accion: "resuelta_gestoria", texto: "Resuelta", primario: true },
    { accion: "comentario", texto: "Añadir comentario" },
  ],
};

const HECHO: Record<Decision, string> = {
  confirmada: "confirmada",
  gestoria: "enviada a la gestoría",
  resuelta_gestoria: "marcada como resuelta",
  comentario: "comentada",
  descartada: "descartada",
};

export function FormRevision({
  id,
  numero,
  modo,
  urlPdf,
}: {
  id: number;
  numero: string;
  modo: "revisar" | "gestoria";
  urlPdf: string | null;
}) {
  const [texto, setTexto] = useState("");
  const [error, setError] = useState("");
  const [enCurso, setEnCurso] = useState<Decision | null>(null);
  const [confirmarDescarte, setConfirmarDescarte] = useState(false);
  const [, start] = useTransition();

  function lanzar(accion: Decision) {
    setError("");
    if ((accion === "comentario" || accion === "descartada") && !texto.trim()) {
      setError(
        accion === "descartada"
          ? "Para descartar, escribe antes el motivo."
          : "Escribe antes el comentario.",
      );
      return;
    }
    setEnCurso(accion);
    start(async () => {
      const r = await decidirConRed(id, accion, texto);
      if (r.ok) {
        avisar(`Factura ${numero} ${HECHO[accion]}.`);
        if (accion === "comentario") setTexto("");
      } else {
        setError(r.error);
        avisar(`No se ha guardado la factura ${numero}: ${r.error}`, "error");
      }
      setEnCurso(null);
      setConfirmarDescarte(false);
    });
  }

  const ocupado = enCurso !== null;
  const cls = (p?: boolean) =>
    `sv-btn ${p ? "sv-btn-primary" : "sv-btn-secondary"} disabled:cursor-wait disabled:opacity-60`;

  return (
    <div className="mt-4 grid gap-3">
      <textarea
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (error) setError("");
        }}
        rows={2}
        aria-label="Comentario"
        placeholder={
          modo === "revisar"
            ? "Comentario para la gestoría o motivo (opcional; obligatorio para descartar)"
            : "Respuesta o nota de la gestoría"
        }
        className="sv-input h-auto py-2"
        disabled={ocupado}
      />
      {error && (
        <p role="alert" className="m-0 border-l-2 border-onyx pl-3 text-[14px]">
          {error}
        </p>
      )}
      {confirmarDescarte ? (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-onyx p-3 text-[14px]">
          <span className="flex-1">
            ¿Descartar la factura {numero}? Dejará de contar en los totales y en
            el Excel de la gestoría. Si tienes dudas, mejor «Para la gestoría».
          </span>
          <button
            className={cls(true)}
            disabled={ocupado}
            onClick={() => lanzar("descartada")}
          >
            {enCurso === "descartada" ? "Descartando…" : "Sí, descartar"}
          </button>
          <button
            className={cls()}
            disabled={ocupado}
            onClick={() => setConfirmarDescarte(false)}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {urlPdf && (
            <a
              className="sv-btn sv-btn-secondary"
              href={urlPdf}
              target="_blank"
              rel="noreferrer"
            >
              Ver PDF
            </a>
          )}
          {BOTONES[modo].map((b) => (
            <button
              key={b.accion}
              className={cls(b.primario)}
              disabled={ocupado}
              aria-busy={enCurso === b.accion}
              onClick={() => lanzar(b.accion)}
            >
              {enCurso === b.accion ? "Guardando…" : b.texto}
            </button>
          ))}
          <button
            className="sv-btn ml-auto text-fg-secondary underline-offset-4 hover:text-onyx hover:underline disabled:opacity-60"
            disabled={ocupado}
            onClick={() => {
              if (!texto.trim()) {
                setError("Para descartar, escribe antes el motivo.");
                return;
              }
              setConfirmarDescarte(true);
            }}
          >
            Descartar…
          </button>
        </div>
      )}
    </div>
  );
}
