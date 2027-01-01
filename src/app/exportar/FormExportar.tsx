"use client";

import { useState } from "react";
import { avisar } from "@/components/Avisos";
import { descargar, guardar } from "@/components/descarga";

type Soc = { id: string; nombre: string };

export function FormExportar({
  sociedades,
  anio,
  t,
}: {
  sociedades: Soc[];
  anio: number;
  t: number;
}) {
  const [enCurso, setEnCurso] = useState<"xlsx" | "zip" | null>(null);
  const [progreso, setProgreso] = useState<{
    hechos: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [hecho, setHecho] = useState("");

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const formato = f.get("formato") === "zip" ? "zip" : "xlsx";
    const params = new URLSearchParams({
      soc: String(f.get("soc")),
      t: String(f.get("t")),
      anio: String(f.get("anio")),
    });
    setEnCurso(formato);
    setError("");
    setHecho("");
    setProgreso(null);
    try {
      const nombre =
        formato === "xlsx"
          ? await descargar(`/api/exportar?${params}`)
          : await zipEnNavegador(params, (hechos, total) =>
              setProgreso({ hechos, total }),
            );
      setHecho(`Descargado: ${nombre}. Lo tienes en tu carpeta de descargas.`);
      avisar(`Descargado ${nombre}.`);
    } catch (err) {
      // fetch solo lanza TypeError cuando no hay respuesta (red caída, servidor inalcanzable).
      setError(
        err instanceof TypeError
          ? "No hay conexión con el servidor. Comprueba la red y vuelve a intentarlo."
          : `No se ha podido generar: ${(err as Error).message}`,
      );
      avisar("No se ha podido generar la descarga.", "error");
    } finally {
      setEnCurso(null);
      setProgreso(null);
    }
  }

  return (
    <form
      onSubmit={enviar}
      className="sv-card grid max-w-2xl gap-4"
      aria-busy={enCurso !== null}
    >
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
          <select
            name="t"
            defaultValue={t}
            className="sv-input"
            disabled={!!enCurso}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}T
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Año</span>
          <input
            name="anio"
            defaultValue={anio}
            inputMode="numeric"
            className="sv-input w-24"
            disabled={!!enCurso}
          />
        </label>
        <label className="grid gap-1">
          <span className="sv-eyebrow">Formato</span>
          <select name="formato" className="sv-input" disabled={!!enCurso}>
            <option value="xlsx">Excel</option>
            <option value="zip">ZIP con PDF</option>
          </select>
        </label>
        <button
          className="sv-btn sv-btn-primary disabled:cursor-wait disabled:opacity-60"
          disabled={!!enCurso}
        >
          {enCurso ? "Preparando…" : "Descargar →"}
        </button>
      </div>
      {enCurso && (
        <p className="m-0 text-[14px] text-fg-secondary">
          {enCurso === "zip"
            ? progreso
              ? `Copiando PDF desde Drive: ${progreso.hechos} de ${progreso.total}. No cierres la pestaña.`
              : "Preparando el ZIP…"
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

/**
 * Monta el ZIP aquí, en el navegador: el servidor no puede devolver más de 4,5 MB de una vez.
 * Un PDF que falla no estropea el resto: se apunta en SIN_PDF.txt.
 */
async function zipEnNavegador(
  params: URLSearchParams,
  avance: (hechos: number, total: number) => void,
) {
  const base = `${params.get("soc")}-${params.get("anio")}-${params.get("t")}T`;
  const [{ default: JSZip }, excel, listaRes] = await Promise.all([
    import("jszip"),
    fetch(`/api/exportar?${params}`),
    fetch(`/api/exportar?${params}&formato=lista`),
  ]);
  if (!excel.ok || !listaRes.ok) {
    const j = await (excel.ok ? listaRes : excel).json().catch(() => null);
    throw new Error(j?.error ?? "el servidor no ha respondido");
  }
  const lista: { pdfs: { id: number; ruta: string }[]; sinPdf: string[] } =
    await listaRes.json();
  const zip = new JSZip();
  zip.file(`${base}.xlsx`, await excel.blob());
  const fallidos: string[] = [];
  const usadas = new Set<string>();
  let hechos = 0;
  avance(0, lista.pdfs.length);
  const cola = [...lista.pdfs];
  const trabajador = async () => {
    for (let p = cola.shift(); p; p = cola.shift()) {
      const r = await fetch(`/api/pdf/${p.id}`).catch(() => null);
      if (r?.ok) {
        // Dos facturas con el mismo nombre de archivo no deben pisarse.
        let ruta = p.ruta;
        for (let n = 2; usadas.has(ruta); n++)
          ruta = p.ruta.replace(/\.pdf$/, ` (${n}).pdf`);
        usadas.add(ruta);
        zip.file(ruta, await r.blob());
      } else
        fallidos.push(
          `${p.ruta}: ${(await r?.json().catch(() => null))?.error ?? "sin respuesta"}`,
        );
      avance(++hechos, lista.pdfs.length);
    }
  };
  await Promise.all(Array.from({ length: 4 }, trabajador));
  const notas = [
    ...(lista.sinPdf.length
      ? ["Facturas sin PDF en Drive:", ...lista.sinPdf, ""]
      : []),
    ...(fallidos.length
      ? ["PDF que no se han podido copiar:", ...fallidos]
      : []),
  ];
  if (notas.length) zip.file("SIN_PDF.txt", notas.join("\n") + "\n");
  const nombre = `${base}.zip`;
  guardar(await zip.generateAsync({ type: "blob" }), nombre);
  return nombre;
}
