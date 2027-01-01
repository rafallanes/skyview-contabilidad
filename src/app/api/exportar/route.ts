import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { exigirSesion } from "@/auth";
import type { Db } from "@/lib/repositorio";
import { excelTrimestre, listaPdfs } from "@/lib/exportar";
import { SOCIEDAD_IDS } from "@/lib/sociedades";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const Params = z.object({
  soc: z.enum(SOCIEDAD_IDS as [string, ...string[]]),
  anio: z.coerce.number().int().min(2020).max(2100),
  t: z.coerce.number().int().min(1).max(4),
  // "lista": los PDF del trimestre, para que el navegador monte el ZIP.
  formato: z.enum(["xlsx", "lista"]).default("xlsx"),
});

export async function GET(req: Request) {
  try {
    await exigirSesion();
  } catch {
    return NextResponse.json(
      { error: "sesión caducada: vuelve a entrar" },
      { status: 401 },
    );
  }
  const p = Params.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!p.success)
    return NextResponse.json(
      { error: "revisa sociedad, año y trimestre" },
      { status: 400 },
    );
  const { soc, anio, t, formato } = p.data;
  const d = db() as unknown as Db;
  try {
    if (formato === "lista")
      return NextResponse.json(await listaPdfs(d, soc, anio, t));
    const { buffer } = await excelTrimestre(d, soc, anio, t);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "content-type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${soc}-${anio}-${t}T.xlsx"`,
      },
    });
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
