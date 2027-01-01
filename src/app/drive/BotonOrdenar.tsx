"use client";

import { useActionState, useEffect } from "react";
import { avisar } from "@/components/Avisos";
import { ordenarAhora, type EstadoOrden } from "./acciones";
import { conRed } from "@/lib/red";

export function BotonOrdenar() {
  const [estado, accion, enCurso] = useActionState<EstadoOrden>(
    conRed(
      ordenarAhora,
      (texto) => ({ ok: false, texto }),
      "Se ha perdido la conexión con el servidor. Si la orden llegó a salir, sigue en marcha: recarga la página en unos minutos para ver el resultado.",
    ),
    null,
  );
  useEffect(() => {
    if (estado)
      avisar(
        estado.ok
          ? "Drive ordenado y verificado."
          : "No se ha podido ordenar Drive.",
        estado.ok ? "ok" : "error",
      );
  }, [estado]);
  return (
    <form action={accion} className="grid max-w-xl justify-items-start gap-3">
      <button
        className="sv-btn sv-btn-primary disabled:cursor-wait disabled:opacity-60"
        disabled={enCurso}
        aria-busy={enCurso}
      >
        {enCurso
          ? "Ordenando y verificando… puede tardar unos minutos"
          : "Ordenar y verificar ahora →"}
      </button>
      {estado && (
        <p
          role="status"
          className={estado.ok ? "m-0" : "m-0 border-l-2 border-onyx pl-3"}
        >
          {estado.texto}
        </p>
      )}
    </form>
  );
}
