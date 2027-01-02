/** CSV con separador configurable y comillas dobles (RFC 4180). */
export function parseCsv(texto: string, sep = ";"): Record<string, string>[] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = "";
  let comillas = false;
  const t = texto.replace(/^\uFEFF/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(campo);
      campo = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(campo);
      campo = "";
      if (fila.some((x) => x !== "")) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  // Una comilla sin cerrar se traga en un solo campo todo lo que sigue: mejor parar.
  if (comillas)
    throw new Error(
      `Hay una comilla sin cerrar en la fila ${filas.length + 1} del CSV: revisa el archivo.`,
    );
  fila.push(campo);
  if (fila.some((x) => x !== "")) filas.push(fila);
  const [cab, ...resto] = filas;
  return resto.map((f) =>
    Object.fromEntries(cab.map((h, i) => [h.trim(), (f[i] ?? "").trim()])),
  );
}
