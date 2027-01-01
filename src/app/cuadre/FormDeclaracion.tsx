"use client";

import { startTransition, useActionState } from "react";
import { conRed } from "@/lib/red";
import { CONCEPTOS } from "@/lib/conceptos-cuadre";
import { guardarDeclaracion, type EstadoCuadre } from "./acciones";

const aTexto = (c: number | null) =>
  c === null
    ? ""
    : (c / 100).toLocaleString("es-ES", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: true,
      });

export function FormDeclaracion({
  soc,
  anio,
  t,
  valores,
}: {
  soc: string;
  anio: number;
  t: number;
  valores: Record<string, number | null>;
}) {
  const [estado, accion, enCurso] = useActionState<EstadoCuadre, FormData>(
    conRed(guardarDeclaracion, (texto) => ({ ok: false, texto })),
    null,
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        startTransition(() => accion(datos));
      }}
      className="sv-card grid gap-4"
    >
      <input type="hidden" name="soc" value={soc} />
      <input type="hidden" name="anio" value={anio} />
      <input type="hidden" name="t" value={t} />
      <p className="sv-eyebrow m-0">Cifras de la gestoría</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {CONCEPTOS.map((c) => (
          <label key={c.clave} className="grid gap-1">
            <span className="text-[14px] font-medium">{c.etiqueta}</span>
            <input
              name={c.clave}
              defaultValue={aTexto(valores[c.clave] ?? null)}
              inputMode="decimal"
              placeholder="0,00"
              className="sv-input sv-num"
            />
            <span className="text-[12px] text-fg-secondary">{c.ayuda}</span>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="sv-btn sv-btn-primary disabled:cursor-wait disabled:opacity-60"
          disabled={enCurso}
        >
          {enCurso ? "Guardando…" : "Guardar y comparar →"}
        </button>
        {estado && (
          <span
            role="status"
            className={
              estado.ok
                ? "text-[14px]"
                : "border-l-2 border-onyx pl-3 text-[14px]"
            }
          >
            {estado.texto}
          </span>
        )}
      </div>
    </form>
  );
}
