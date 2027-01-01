import { NextResponse } from "next/server";
import { db } from "@/db";
import type { Db } from "@/lib/repositorio";
import { ingestarBuzonFacturas } from "@/lib/ingest/buzon";
import { ingestarDrive } from "@/lib/ingest/drive";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}` || !process.env.CRON_SECRET) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const d = db() as unknown as Db;
  const buzon = await ingestarBuzonFacturas(d, 25, Date.now() + 90_000).catch((e: Error) => ({ error: e.message }));
  const drive = await ingestarDrive(d).catch((e: Error) => ({ error: e.message }));
  return NextResponse.json({ buzon, drive });
}
