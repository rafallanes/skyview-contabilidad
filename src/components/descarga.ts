"use client";

/** Descarga un archivo de la API mostrando errores legibles en vez de una página en blanco. */
export async function descargar(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.error ?? `El servidor respondió ${res.status}.`);
  }
  const nombre =
    /filename="([^"]+)"/.exec(
      res.headers.get("content-disposition") ?? "",
    )?.[1] ?? "descarga";
  guardar(await res.blob(), nombre);
  return nombre;
}

/** Ofrece un archivo generado en el navegador como descarga. */
export function guardar(blob: Blob, nombre: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
