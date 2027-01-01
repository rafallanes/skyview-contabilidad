"use client";

import { useState } from "react";
import { avisar } from "@/components/Avisos";
import { descargar } from "@/components/descarga";

type Soc = { id: string; nombre: string };

export function FormExportar({ sociedades, anio, t }: { sociedades: Soc[]; anio: number; t: number }) {
  const [enCurso, setEnCurso] = useState<"xlsx" | "zip" | null>(null);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const formato = f.get("formato") === "zip" ? "zip" : "xlsx";
    setEnCurso(formato);
    setError("");
    setHecho("");
    try {
      const nombre = await descargar(`/api/exportar?${new URLSearchParams(f as unknown as Record<string, string>)}`);
      setHecho(`Descargado: ${nombre}. Lo tienes en tu carpeta de descargas.`);
      avisar(`Descargado ${nombre}.`);
    } catch (err) {
      setError(`No se ha podido generar: ${(err as Error).message}`);
      avisar("No se ha podido generar la descarga.", "error");
    } finally {
      setEnCurso(null);
    }
  }

  return (
    <form onSubmit={enviar} className="sv-card grid max-w-2xl gap-4" aria-busy={enCurso !== null}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">
          <span className="sv-eyebrow">Sociedad</span>
          <select name="soc" className="sv-input" disabled={!!enCurso}>
            {sociedades.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Trimestre</span>
          <select name="t" defaultValue={t} className="sv-input" disabled={!!enCurso}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}T
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Año</span>
          <input name="anio" defaultValue={anio} inputMode="numeric" className="sv-input w-24" disabled={!!enCurso} />
        </label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Formato</span>
          <select name="formato" className="sv-input" disabled={!!enCurso}>
            <option value="xlsx">Excel</option>
            <option value="zip">ZIP con PDF</option>
          </select>
        </label>
        <button className="sv-btn sv-btn-primary disabled:cursor-wait disabled:opacity-60" disabled={!!enCurso}>
          {enCurso ? "Preparando…" : "Descargar →"}
        </button>
      </div>
      {enCurso && (
        <p className="m-0 text-[14px] text-fg-secondary">
          {enCurso === "zip"
            ? "Preparando el ZIP: hay que copiar cada PDF desde Drive. Puede tardar uno o dos minutos; no cierres la pestaña."
            : "Preparando el Excel…"}
        </p>
      )}
      {hecho && <p className="m-0 text-[14px]">{hecho}</p>}
      {error && (
        <p role="alert" className="m-0 border-l-2 border-onyx pl-3 text-[14px]">
          {error}
        </p>
      )}
    </form>
  );
}
