/**
 * Parte 3 de la auditoría: la marca no se degrada con el tiempo.
 * Revisa el código fuente contra las reglas del SkyView Design System.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory()
      ? archivos(p)
      : /\.(tsx?|css)$/.test(n)
        ? [p]
        : [];
  });
const fuente = archivos("src").map((p) => ({ p, s: readFileSync(p, "utf8") }));
const buscar = (re: RegExp, filtro: (p: string) => boolean = () => true) =>
  fuente
    .filter(({ p }) => filtro(p))
    .flatMap(({ p, s }) => [...s.matchAll(re)].map((m) => `${p}: ${m[0]}`));

describe("marca", () => {
  it("ningún color de la paleta de Tailwind fuera de los tokens (ni el negro)", () => {
    expect(
      buscar(
        /\b(?:bg|text|border|ring|outline|fill|stroke|from|to|via|decoration|divide|placeholder)-(?:red|blue|green|yellow|amber|orange|slate|gray|zinc|neutral|stone|sky|indigo|emerald|rose|pink|purple|violet|teal|cyan|lime|fuchsia|black)(?:-\d+)?\b/g,
      ),
    ).toEqual([]);
  });
  it("colores escritos a mano solo en los tokens", () => {
    expect(
      buscar(/#[0-9a-fA-F]{3,8}\b/g, (p) => !p.endsWith("globals.css")),
    ).toEqual([]);
  });
  it("nada de #000 en pantalla", () => {
    expect(buscar(/#000(?:000)?\b/g)).toEqual([]);
  });
  it("sin sombras salvo la de superposición del manual", () => {
    const sombras = buscar(/\bshadow(?:-\[[^\]]*\]|-[a-z0-9]+)?(?=[\s"'`])/g);
    expect(
      sombras.filter(
        (s) => !s.includes("shadow-[0_8px_24px_rgba(17,17,17,.05)]"),
      ),
    ).toEqual([]);
  });
  it("sin escalados, titulares ligeros ni esquinas rectas en controles", () => {
    expect(
      buscar(/\b(?:hover:scale-\S+|font-light|font-thin|rounded-none)\b/g),
    ).toEqual([]);
  });
  it("mayúsculas solo en eyebrows y cabeceras de tabla", () => {
    expect(buscar(/\buppercase\b/g, (p) => !p.endsWith("globals.css"))).toEqual(
      [],
    );
  });
  it("el grafito no se usa en texto (no llega a 4,5:1), solo en iconos y bordes", () => {
    const usos = fuente.flatMap(({ p, s }) =>
      s
        .split("\n")
        .filter(
          (l) =>
            /\btext-graphite\b/.test(l) &&
            !/<[A-Z]\w*[^>]*\bclassName="[^"]*text-graphite/.test(l) &&
            !/className="text-graphite"/.test(l),
        )
        .map((l) => `${p}: ${l.trim()}`),
    );
    expect(usos).toEqual([]);
  });
});
