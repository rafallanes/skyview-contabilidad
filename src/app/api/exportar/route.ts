import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { excelTrimestre, zipTrimestre } from "@/lib/exportar";
import { SOCIEDAD_IDS } from "@/lib/sociedades";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const Params = z.object({
  soc: z.enum(SOCIEDAD_IDS as [string, ...string[]]),
  anio: z.coerce.number().int().min(2020).max(2100),
  t: z.coerce.number().int().min(1).max(4),
  formato: z.enum(["xlsx", "zip"]).default("xlsx"),
});

export async function GET(req: Request) {
  const p = Params.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!p.success)
    return NextResponse.json(
      { error: "revisa sociedad, año y trimestre" },
      { status: 400 },
    );
  const { soc, anio, t, formato } = p.data;
  const d = db() as unknown as Db;
  try {
    return await generar(d, soc, anio, t, formato);
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      {
        error: `fallo al generar el archivo (${(e as Error).message.slice(0, 150)})`,
      },
      { status: 500 },
    );
  }
}

async function generar(
  d: Db,
  soc: string,
  anio: number,
  t: number,
  formato: "xlsx" | "zip",
) {
  if (formato === "zip") {
    const { nombre, buffer } = await zipTrimestre(d, soc, anio, t);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="${nombre}"`,
      },
    });
  }
  const { buffer } = await excelTrimestre(d, soc, anio, t);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${soc}-${anio}-${t}T.xlsx"`,
    },
  });
}
