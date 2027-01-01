import { timingSafeEqual } from "node:crypto";

/** Solo Vercel Cron conoce CRON_SECRET: se compara en tiempo constante. */
export function esCronValido(req: Request) {
  const secreto = process.env.CRON_SECRET;
  const recibido = Buffer.from(req.headers.get("authorization") ?? "");
  const esperado = Buffer.from(`Bearer ${secreto}`);
  return (
    Boolean(secreto) &&
    recibido.length === esperado.length &&
    timingSafeEqual(recibido, esperado)
  );
}
