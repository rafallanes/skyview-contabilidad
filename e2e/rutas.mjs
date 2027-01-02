/**
 * Parte 3 de la auditoría: todas las rutas, con y sin sesión, en escritorio y en móvil.
 * Mismo arranque que e2e/flujos.mjs (app en local, base de datos de pruebas).
 */
import { createRequire } from "node:module";
import { encode } from "@auth/core/jwt";

const req = createRequire(
  process.env.PLAYWRIGHT_DIR
    ? `${process.env.PLAYWRIGHT_DIR}/`
    : import.meta.url,
);
const { chromium } = req("playwright");
const B = process.env.E2E_URL ?? "http://127.0.0.1:3100";
let fallos = 0;
const ok = (cond, texto) => {
  console.log(`${cond ? "✓" : "✗"} ${texto}`);
  if (!cond) fallos++;
};

const RUTAS = [
  "/",
  "/facturas",
  "/facturas?dir=recibida",
  "/revisar",
  "/buzon",
  "/importar",
  "/exportar",
  "/cuadre",
  "/drive",
];
const name = "authjs.session-token";
const token = await encode({
  token: { email: "prueba@skyview.es", sub: "1" },
  secret: process.env.AUTH_SECRET ?? "localtest",
  salt: name,
});
const browser = await chromium.launch();

async function contexto(opts, conSesion = true) {
  const c = await browser.newContext(opts);
  if (conSesion)
    await c.addCookies([
      { name, value: token, domain: new URL(B).hostname, path: "/" },
    ]);
  return c;
}

try {
  // 1. Cada página con sesión: responde, tiene título, sin errores de JavaScript ni de consola
  {
    const c = await contexto({ viewport: { width: 1280, height: 900 } });
    const p = await c.newPage();
    const errores = [];
    p.on("pageerror", (e) => errores.push(e.message));
    p.on("console", (m) => m.type() === "error" && errores.push(m.text()));
    for (const r of RUTAS) {
      errores.length = 0;
      const res = await p.goto(B + r);
      const h1 = await p.locator("h1").count();
      const titulo = await p.title();
      ok(
        res.status() === 200 && h1 === 1 && titulo && errores.length === 0,
        `${r}: ${res.status()}, ${h1} h1, título «${titulo}»${errores.length ? `, errores: ${errores.join(" / ").slice(0, 160)}` : ""}`,
      );
    }
    await c.close();
  }
  // 2. Sin sesión: todo lleva al login y vuelve a la página pedida
  {
    const c = await contexto({}, false);
    const p = await c.newPage();
    for (const r of RUTAS) {
      await p.goto(B + r);
      const u = new URL(p.url());
      ok(
        u.pathname === "/login" &&
          (u.searchParams.get("callbackUrl") ?? "").includes(r.split("?")[0]),
        `${r} sin sesión → login y vuelta`,
      );
    }
    await p.goto(`${B}/login?callbackUrl=https%3A%2F%2Fevil.example%2F`);
    ok(
      !(await p.content()).includes('evil.example"'),
      "el login no pinta un enlace a otro dominio que venga en la URL",
    );
    await c.close();
  }
  // 3. Rutas que no existen y parámetros hostiles
  {
    const c = await contexto({});
    const p = await c.newPage();
    let dialogo = false;
    p.on("dialog", async (d) => {
      dialogo = true;
      await d.dismiss();
    });
    const r404 = await p.goto(`${B}/no-existe`);
    const texto = await p.locator("body").innerText();
    ok(
      r404.status() === 404 &&
        /no existe|no encontrad/i.test(texto) &&
        (await p.locator("nav").count()) > 0,
      `página inexistente: 404 en español y con la navegación de la app («${texto.replace(/\s+/g, " ").slice(0, 60)}»)`,
    );
    for (const u of [
      "/facturas?q=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E",
      "/cuadre?soc=%3Cscript%3Ealert(1)%3C%2Fscript%3E",
      "/facturas?soc=__proto__&dir=constructor",
    ]) {
      const res = await p.goto(B + u);
      ok(
        res.status() < 500 && !dialogo,
        `${decodeURIComponent(u)} → ${res.status()}, sin ejecutar nada`,
      );
    }
    await c.close();
  }
  // 4. Móvil: nada se sale de la pantalla y los botones se pueden pulsar
  {
    const c = await contexto({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const p = await c.newPage();
    for (const r of RUTAS) {
      await p.goto(B + r);
      const { ancho, pequenos } = await p.evaluate(() => ({
        ancho: document.documentElement.scrollWidth,
        pequenos: [
          ...document.querySelectorAll(
            "button, a.sv-btn, input:not([type=hidden]), select",
          ),
        ]
          .filter(
            (e) => e.offsetParent !== null && !e.classList.contains("sr-only"),
          )
          .map((e) => ({ e, r: e.getBoundingClientRect() }))
          .filter(({ r }) => r.height < 24 || r.width < 24)
          .map(({ e }) =>
            (e.textContent || e.getAttribute("name") || e.tagName)
              .trim()
              .slice(0, 30),
          ),
      }));
      ok(
        ancho <= 390 && pequenos.length === 0,
        `${r} en móvil: ancho ${ancho}${pequenos.length ? `, controles diminutos: ${pequenos.join(", ")}` : ""}`,
      );
    }
    await c.close();
  }
  // 5. Teclado: todo lo que recibe el foco lo enseña, y cada control tiene nombre
  {
    const c = await contexto({ viewport: { width: 1280, height: 900 } });
    const p = await c.newPage();
    for (const r of RUTAS) {
      await p.goto(B + r);
      const sinFoco = [];
      for (let i = 0; i < 25; i++) {
        await p.keyboard.press("Tab");
        const f = await p.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body) return null;
          const s = getComputedStyle(e);
          const visible =
            (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) ||
            s.boxShadow !== "none";
          return {
            visible,
            nombre: (
              e.getAttribute("aria-label") ||
              e.textContent ||
              e.getAttribute("name") ||
              e.tagName
            )
              .trim()
              .slice(0, 30),
          };
        });
        if (f && !f.visible) sinFoco.push(f.nombre);
      }
      const sinNombre = await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            "button, a[href], input:not([type=hidden]), select, textarea",
          ),
        ]
          .filter((e) => {
            const n =
              e.getAttribute("aria-label") ||
              e.textContent?.trim() ||
              e.getAttribute("title") ||
              (e.id && document.querySelector(`label[for="${e.id}"]`)) ||
              e.closest("label");
            return !n;
          })
          .map((e) => e.outerHTML.slice(0, 60)),
      );
      ok(
        sinFoco.length === 0 && sinNombre.length === 0,
        `${r} con teclado${sinFoco.length ? `; foco invisible en: ${[...new Set(sinFoco)].join(", ")}` : ""}${sinNombre.length ? `; sin nombre: ${sinNombre.join(" ")}` : ""}`,
      );
    }
    await c.close();
  }
} finally {
  await browser.close();
}
console.log(fallos ? `\n${fallos} fallos` : "\nTodo en orden");
process.exit(fallos ? 1 : 0);
