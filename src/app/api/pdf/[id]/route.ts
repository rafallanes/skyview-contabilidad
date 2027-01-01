import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { facturas } from "@/db/schema";
import { exigirSesion } from "@/auth";
import { drive } from "@/lib/google";

export const dynamic = "force-dynamic";

/** Límite de respuesta de una función de Vercel (con margen). */
const MAX_BYTES = 4_400_000;

/**
 * PDF de una factura, por su id en la base de datos. Nunca acepta un id de Drive:
 * solo sirve archivos que ya están enlazados a una factura, no cualquiera de la cuenta.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await exigirSesion();
  } catch {
    return NextResponse.json({ error: "sesión caducada" }, { status: 401 });
  }
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0)
    return NextResponse.json({ error: "id no válido" }, { status: 400 });
  const [f] = await db()
    .select({ driveFileId: facturas.driveFileId })
    .from(facturas)
    .where(eq(facturas.id, id));
  if (!f?.driveFileId)
    return NextResponse.json(
      { error: "la factura no tiene PDF" },
      { status: 404 },
    );
  try {
    const d = drive();
    const { data: meta } = await d.files.get({
      fileId: f.driveFileId,
      fields: "size",
      supportsAllDrives: true,
    });
    if (Number(meta.size ?? 0) > MAX_BYTES)
      return NextResponse.json(
        { error: "PDF demasiado grande para el ZIP" },
        { status: 413 },
      );
    const res = await d.files.get(
      { fileId: f.driveFileId, alt: "media", supportsAllDrives: true },
      { responseType: "arraybuffer" },
    );
    return new NextResponse(new Uint8Array(res.data as ArrayBuffer), {
      headers: {
        "content-type": "application/pdf",
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: "no se ha podido leer el PDF en Drive" },
      { status: 502 },
    );
  }
}
