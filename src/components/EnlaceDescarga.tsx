"use client";

import { useState } from "react";
import { avisar } from "./Avisos";
import { descargar } from "./descarga";

/** Enlace que descarga un archivo de la API y avisa mientras se prepara y al terminar. */
export function EnlaceDescarga({
  url,
  children,
}: {
  url: string;
  children: React.ReactNode;
}) {
  const [enCurso, setEnCurso] = useState(false);
  return (
    <button
      className="sv-link inline-flex min-h-6 items-center disabled:cursor-wait disabled:no-underline disabled:opacity-60"
      disabled={enCurso}
      onClick={async () => {
        setEnCurso(true);
        try {
          avisar(`Descargado ${await descargar(url)}.`);
        } catch (e) {
          avisar(`No se ha podido descargar: ${(e as Error).message}`, "error");
        } finally {
          setEnCurso(false);
        }
      }}
    >
      {enCurso ? "Preparando…" : children}
    </button>
  );
}
