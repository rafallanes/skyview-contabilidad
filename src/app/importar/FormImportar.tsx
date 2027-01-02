"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { conRed } from "@/lib/red";
import { Check, FileText, Upload } from "lucide-react";
import { importar, type ResultadoImportacion } from "./actions";

type Soc = { id: string; nombre: string };

export function FormImportar({ sociedades }: { sociedades: Soc[] }) {
  const [estado, accion, enCurso] = useActionState<
    ResultadoImportacion,
    FormData
  >(
    conRed(importar, (error) => ({ ok: false, error })),
    null,
  );
  const [archivo, setArchivo] = useState<File | null>(null);
  const [encima, setEncima] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function elegir(f: File | undefined) {
    if (!f || !input.current) return;
    const dt = new DataTransfer();
    dt.items.add(f);
    input.current.files = dt.files;
    setArchivo(f);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        startTransition(() => accion(datos));
      }}
      className="sv-card grid max-w-2xl gap-5"
    >
      <label className="grid gap-1">
        <span className="sv-eyebrow">Sociedad emisora</span>
        <select name="soc" defaultValue="iberia" className="sv-input">
          {sociedades.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nombre}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-1">
        <span className="sv-eyebrow">Archivo</span>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setEncima(true);
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => {
            e.preventDefault();
            setEncima(false);
            elegir(e.dataTransfer.files[0]);
          }}
          className={`flex cursor-pointer items-center gap-3 rounded-md border border-dashed p-6 transition-colors ${
            encima
              ? "border-cobalt bg-cobalt-08"
              : archivo
                ? "border-onyx"
                : "border-graphite hover:border-onyx"
          }`}
        >
          <input
            ref={input}
            type="file"
            name="csv"
            accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
          />
          {archivo ? (
            <>
              <Check
                size={20}
                strokeWidth={1.5}
                className="text-cobalt"
                aria-hidden
              />
              <span>
                <span className="font-medium">{archivo.name}</span>
                <span className="sv-num ml-2 text-fg-secondary">
                  {(archivo.size / 1024).toFixed(1)} KB
                </span>
                <span className="block text-[13px] text-fg-secondary">
                  Listo para importar. Haz clic para cambiarlo.
                </span>
              </span>
            </>
          ) : (
            <>
              <Upload
                size={20}
                strokeWidth={1.5}
                className="text-graphite"
                aria-hidden
              />
              <span>
                Arrastra aquí el archivo o{" "}
                <span className="sv-link">elígelo</span>
                <span className="block text-[13px] text-fg-secondary">
                  CSV de Facturel separado por punto y coma, o el Excel de
                  ingresos de Holded (va siempre al autónomo).
                </span>
              </span>
            </>
          )}
        </label>
      </div>

      <div className="flex items-center gap-4">
        <button
          className="sv-btn sv-btn-primary disabled:opacity-50"
          disabled={!archivo || enCurso}
        >
          {enCurso ? "Importando…" : "Importar facturas →"}
        </button>
        {!archivo && !enCurso && (
          <span className="text-[13px] text-fg-secondary">
            Primero elige el archivo.
          </span>
        )}
      </div>

      {estado && (
        <div
          role="status"
          className="rounded-md border border-graphite-40 bg-graphite-10 p-4"
        >
          {estado.ok ? (
            <>
              <p className="flex items-center gap-2 font-medium">
                <FileText size={16} strokeWidth={1.5} aria-hidden />{" "}
                {estado.archivo} importado
                {estado.holded ? " en Rafael Llanes Ontiveros (autónomo)" : ""}.
              </p>
              <p className="mt-1 text-fg-secondary">
                <span className="sv-num text-onyx">{estado.creadas}</span>{" "}
                facturas nuevas ·{" "}
                <span className="sv-num text-onyx">{estado.duplicadas}</span> ya
                estaban ·{" "}
                <span className="sv-num text-onyx">{estado.actualizadas}</span>{" "}
                actualizadas ·{" "}
                <span className="sv-num text-onyx">
                  {estado.errores.length}
                </span>{" "}
                con error.{" "}
                {estado.anteriores > 0 && (
                  <>
                    <span className="sv-num text-onyx">
                      {estado.anteriores}
                    </span>{" "}
                    anteriores a 2026 no se importan.{" "}
                  </>
                )}
                <a href="/revisar" className="sv-link">
                  Ver las que hay que revisar
                </a>
              </p>
              {estado.errores.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-[13px]">
                  {estado.errores.slice(0, 10).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="font-medium">{estado.error}</p>
          )}
        </div>
      )}
    </form>
  );
}
