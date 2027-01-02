/**
 * Parte 2 de la auditoría: los flujos principales en un navegador de verdad, intentando romperlos.
 * Doble clic, dos pestañas a la vez, sesión caducada a mitad, Google caído y vuelta atrás.
 *
 * Necesita la app arrancada en local contra una base de datos de pruebas (nunca la de producción):
 *   DATABASE_URL=postgres://… AUTH_SECRET=localtest … npm run build && npx next start -p 3100
 *   E2E_URL=http://127.0.0.1:3100 DATABASE_URL=postgres://… node e2e/flujos.mjs
 * Si Playwright no está en el proyecto, PLAYWRIGHT_DIR apunta a donde esté instalado.
 */
import { createRequire } from "node:module";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { encode } from "@auth/core/jwt";

const req = createRequire(
  process.env.PLAYWRIGHT_DIR
    ? `${process.env.PLAYWRIGHT_DIR}/`
    : import.meta.url,
);
const { chromium } = req("playwright");
const B = process.env.E2E_URL ?? "http://127.0.0.1:3100";
const url = process.env.DATABASE_URL ?? "";
if (/neon\.tech|vercel|amazonaws/.test(url))
  throw new Error(
    "Esto borra y crea datos: nunca contra la base de datos de producción.",
  );
const sql = postgres(url, { max: 2 });
const tmp = mkdtempSync(join(tmpdir(), "e2e-"));

let fallos = 0;
const ok = (cond, texto) => {
  console.log(`${cond ? "✓" : "✗"} ${texto}`);
  if (!cond) fallos++;
};

// --- Datos de prueba: se crean y se borran, siempre con prefijo E2E- ---
async function limpiar() {
  await sql`delete from comentarios where factura_id in (select id from facturas where numero like 'E2E-%')`;
  await sql`delete from facturas where numero like 'E2E-%'`;
}
async function factura(numero, extra = {}) {
  const [f] = await sql`insert into facturas ${sql({
    sociedad_id: "iberia",
    direccion: "recibida",
    numero,
    fecha: "2026-11-10",
    tercero_nombre: "Proveedor E2E",
    tercero_nif: "B00000000",
    base: 10000,
    cuota_iva: 2100,
    total: 12100,
    origen: "drive",
    revisar: true,
    drive_file_id: `e2e-${numero}`,
    ...extra,
  })} returning id`;
  return f.id;
}
const historial = async (id) =>
  (await sql`select accion from comentarios where factura_id = ${id}`).map(
    (r) => r.accion,
  );

const name = "authjs.session-token";
const token = await encode({
  token: { email: "prueba@skyview.es", sub: "1" },
  secret: process.env.AUTH_SECRET ?? "localtest",
  salt: name,
});
const browser = await chromium.launch();
async function pestana(ctx) {
  const c = ctx ?? (await browser.newContext({ acceptDownloads: true }));
  await c.addCookies([
    { name, value: token, domain: new URL(B).hostname, path: "/" },
  ]);
  const p = await c.newPage();
  p.on("pageerror", (e) =>
    ok(false, `error de JavaScript en ${p.url()}: ${e.message.slice(0, 120)}`),
  );
  return { c, p };
}
const tarjeta = (p, numero) =>
  p.locator("li.sv-card").filter({ hasText: numero });
const avisos = async (p) =>
  (await p.locator("[role=alert],[role=status]").allTextContents()).join(" | ");

await limpiar();
try {
  // 1. Revisar: doble clic en Confirmar
  {
    const id = await factura("E2E-DOBLE");
    const { p, c } = await pestana();
    await p.goto(`${B}/revisar`);
    await tarjeta(p, "E2E-DOBLE")
      .getByRole("button", { name: "Confirmar" })
      .dblclick();
    await p.waitForTimeout(2500);
    const h = await historial(id);
    ok(
      h.length === 1,
      `doble clic en Confirmar deja una sola entrada en el historial (hay ${h.length})`,
    );
    await c.close();
  }
  // 2. Dos pestañas: una descarta, la otra (sin recargar) confirma
  {
    const id = await factura("E2E-PESTANAS");
    const a = await pestana(),
      b = await pestana();
    await a.p.goto(`${B}/revisar`);
    await b.p.goto(`${B}/revisar`);
    const ta = tarjeta(a.p, "E2E-PESTANAS");
    await ta.locator("textarea").fill("Duplicada");
    await ta.getByRole("button", { name: /^Descartar/ }).click();
    await ta.getByRole("button", { name: "Sí, descartar" }).click();
    await a.p.waitForTimeout(2500);
    ok(
      /descartada/i.test(await avisos(a.p)),
      "descartar confirma que se ha guardado aunque Google no responda",
    );
    await tarjeta(b.p, "E2E-PESTANAS")
      .getByRole("button", { name: "Confirmar" })
      .click();
    await b.p.waitForTimeout(2500);
    const [f] = await sql`select estado_pago from facturas where id = ${id}`;
    ok(
      f.estado_pago === "anulada",
      `la pestaña antigua no revive una factura descartada (estado: ${f.estado_pago})`,
    );
    ok(
      /otra pestaña|recarga/i.test(await avisos(b.p)),
      "la pestaña antigua avisa de que la factura ya cambió",
    );
    await a.c.close();
    await b.c.close();
  }
  // 3. Sesión caducada a mitad de revisión
  {
    const id = await factura("E2E-SESION");
    const { p, c } = await pestana();
    await p.goto(`${B}/revisar`);
    await c.clearCookies();
    await tarjeta(p, "E2E-SESION")
      .getByRole("button", { name: "Confirmar" })
      .click();
    await p.waitForTimeout(2500);
    const texto =
      (await avisos(p)) + (await p.locator("body").innerText()).slice(0, 400);
    ok(
      /sesión|entrar|login/i.test(texto) && !/no hay conexión/i.test(texto),
      "con la sesión caducada dice que vuelvas a entrar, no que falla la red",
    );
    ok((await historial(id)).length === 0, "sin sesión no se guarda nada");
    await c.close();
  }
  // 4. Importar: doble clic en Importar y el mismo archivo otra vez
  {
    const csv = join(tmp, "e2e.csv");
    writeFileSync(
      csv,
      "numero;fecha;cliente;nif_cliente;concepto;base;tipo_iva;cuota_iva;exenta;irpf;total;rectifica_a;file_id\nE2E-IMP-1;05/11/2026;Cliente E2E;B11111111;x;100;21;21;;;121;;\n",
    );
    const { p, c } = await pestana();
    await p.goto(`${B}/importar`);
    await p.setInputFiles("input[type=file]", csv);
    await p.getByRole("button", { name: /Importar/ }).dblclick();
    await p.waitForTimeout(3000);
    const n = (
      await sql`select count(*)::int n from facturas where numero = 'E2E-IMP-1'`
    )[0].n;
    ok(
      n === 1,
      `doble clic en Importar crea la factura una sola vez (hay ${n})`,
    );
    ok(/importado/i.test(await avisos(p)), "tras importar se ve el resultado");
    await p.goBack();
    await p.goForward();
    ok(
      (
        await sql`select count(*)::int n from facturas where numero = 'E2E-IMP-1'`
      )[0].n === 1,
      "atrás y adelante no reimportan",
    );
    await c.close();
  }
  // 5. Cuadre: guardar, recargar y ver lo mismo; formato inglés
  {
    const { p, c } = await pestana();
    await p.goto(`${B}/cuadre?soc=iberia&anio=2026&t=4`);
    await p.fill("input[name=cuotaDevengada]", "1,234.56");
    await p.getByRole("button", { name: /Guardar/ }).click();
    await p.waitForTimeout(2000);
    await p.reload();
    const v = await p.inputValue("input[name=cuotaDevengada]");
    ok(
      /1\.?234,56/.test(v),
      `la cifra guardada se conserva al recargar y en formato español (${v})`,
    );
    await c.close();
  }
  // 6. Exportar: el Excel se descarga y es un xlsx
  {
    const { p, c } = await pestana();
    await p.goto(`${B}/exportar`);
    const bajada = p
      .waitForEvent("download", { timeout: 20000 })
      .catch(() => null);
    await p
      .getByRole("button", { name: /Descargar|Exportar|Generar/ })
      .first()
      .click();
    const d = await bajada;
    ok(
      Boolean(d) && /\.(xlsx|zip)$/.test(d?.suggestedFilename() ?? ""),
      `la exportación descarga un archivo (${d?.suggestedFilename() ?? "nada"})`,
    );
    await c.close();
  }
  // 7. Rutas de acción sin sesión: nunca devuelven datos
  {
    for (const ruta of [
      "/api/exportar?soc=iberia&t=4&anio=2026",
      "/api/pdf/1",
    ]) {
      const r = await fetch(B + ruta, { redirect: "manual" });
      ok(
        [302, 307, 401].includes(r.status),
        `${ruta} sin sesión → ${r.status}`,
      );
    }
  }
} finally {
  await limpiar();
  await browser.close();
  await sql.end();
}
console.log(fallos ? `\n${fallos} fallos` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
