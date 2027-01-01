import { eq, sql } from "drizzle-orm";
import type { drive_v3 } from "googleapis";
import { carpetasDrive, type Sociedad } from "@/db/schema";
import type { Db } from "../repositorio";

export const CARPETA = "application/vnd.google-apps.folder";
/** Carpeta raíz de la estructura nueva, en «Mi unidad». */
export const RAIZ = "Contabilidad SkyView";
/** Carpeta de entrada, fuera de los años: dentro, una por sociedad. */
export const ENTRADA = "Entrada (deja aquí las facturas)";
/**
 * Desde este año todo va a Contabilidad SkyView / Año / Sociedad / Trimestre. Lo anterior se
 * queda en las carpetas del cierre de 2026 (las de la sociedad), con subcarpetas por trimestre,
 * para no mover nada mientras la gestoría trabaja en ellas.
 */
export const ANIO_ESTRUCTURA_NUEVA = 2027;

export type Destino =
  | "emitida"
  | "recibida"
  | "descartada"
  | "no_contable"
  | "indice";

/** Escapa un texto para usarlo entre comillas simples en una consulta de Drive. */
export const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

const OPC = { supportsAllDrives: true } as const;

/**
 * Carpeta hija con ese nombre, creada si no existe. Se guarda en la base de datos para no
 * buscarla cada vez, y se bloquea por clave para que dos procesos no creen dos iguales.
 */
async function hija(
  db: Db,
  d: drive_v3.Drive,
  clave: string,
  nombre: string,
  padre: string,
): Promise<string> {
  const [c] = await db
    .select()
    .from(carpetasDrive)
    .where(eq(carpetasDrive.clave, clave));
  if (c) return c.driveId;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${clave}))`);
    const [c2] = await tx
      .select()
      .from(carpetasDrive)
      .where(eq(carpetasDrive.clave, clave));
    if (c2) return c2.driveId;
    const { data } = await d.files.list({
      q: `'${esc(padre)}' in parents and name = '${esc(nombre)}' and mimeType = '${CARPETA}' and trashed = false`,
      fields: "files(id)",
      pageSize: 1,
      ...OPC,
      includeItemsFromAllDrives: true,
    });
    let id = data.files?.[0]?.id;
    if (id) {
      // Carpeta que ya existía: se marca como gestionada por la app.
      await d.files.update({
        fileId: id,
        requestBody: { appProperties: { sv: "carpeta" } },
        ...OPC,
      });
    } else {
      const creada = await d.files.create({
        requestBody: {
          name: nombre,
          mimeType: CARPETA,
          parents: [padre],
          appProperties: { sv: "carpeta" },
        },
        fields: "id",
        ...OPC,
      });
      id = creada.data.id!;
    }
    await tx
      .insert(carpetasDrive)
      .values({ clave, driveId: id })
      .onConflictDoNothing();
    return id;
  });
}

const nombreTrimestre = (anio: number, t: number) =>
  anio === ANIO_ESTRUCTURA_NUEVA - 1 ? `${t}T` : `${anio} ${t}T`;

/** Resuelve carpetas de Drive dentro de una misma pasada, sin repetir llamadas. */
export class Carpetas {
  private memo = new Map<string, Promise<string>>();
  constructor(
    private db: Db,
    private d: drive_v3.Drive,
  ) {}

  private una(clave: string, nombre: string, padre: () => Promise<string>) {
    let p = this.memo.get(clave);
    if (!p) {
      p = padre().then((id) => hija(this.db, this.d, clave, nombre, id));
      p.catch(() => this.memo.delete(clave));
      this.memo.set(clave, p);
    }
    return p;
  }

  raiz() {
    return this.una("raiz", RAIZ, async () => "root");
  }
  /** Año dentro de la raíz, y la sociedad dentro del año: dentro de un ejercicio se pasa de una a otra sin subir niveles. */
  private anio(anio: number) {
    return this.una(`anio:${anio}`, String(anio), () => this.raiz());
  }
  sociedadEnAnio(s: Sociedad, anio: number) {
    return this.una(`${s.id}:${anio}`, s.nombre, () => this.anio(anio));
  }
  entrada(s: Sociedad) {
    return this.una(`${s.id}:entrada`, s.nombre, () =>
      this.una("entrada", ENTRADA, () => this.raiz()),
    );
  }
  private trimestre(s: Sociedad, anio: number, t: number) {
    return this.una(`${s.id}:${anio}:${t}`, `${t}T`, () =>
      this.sociedadEnAnio(s, anio),
    );
  }

  /** Carpeta de la sociedad en el cierre de 2026: la que contiene «02 Emitidas». */
  private antigua(s: Sociedad) {
    let p = this.memo.get(`${s.id}:antigua`);
    if (!p) {
      p = this.d.files
        .get({ fileId: s.driveEmitidas!, fields: "parents", ...OPC })
        .then(({ data }) => data.parents?.[0] ?? s.driveEmitidas!);
      this.memo.set(`${s.id}:antigua`, p);
    }
    return p;
  }

  /** Carpeta donde debe estar un documento de esa sociedad, fecha y tipo. */
  async destino(s: Sociedad, fecha: string, tipo: Destino): Promise<string> {
    const anio = Number(fecha.slice(0, 4));
    const t = Math.ceil(Number(fecha.slice(5, 7)) / 3);
    if (anio < ANIO_ESTRUCTURA_NUEVA && s.driveEmitidas && s.driveRecibidas) {
      const e = async () => s.driveEmitidas!;
      const r = async () => s.driveRecibidas!;
      if (tipo === "emitida")
        return this.una(`${s.id}:${anio}:${t}:e`, nombreTrimestre(anio, t), e);
      if (tipo === "recibida")
        return this.una(`${s.id}:${anio}:${t}:r`, nombreTrimestre(anio, t), r);
      if (tipo === "descartada")
        return this.una(
          `${s.id}:${anio}:desc`,
          anio === ANIO_ESTRUCTURA_NUEVA - 1
            ? "Descartadas"
            : `${anio} Descartadas`,
          r,
        );
      if (tipo === "no_contable")
        return this.una(`${s.id}:${anio}:nc`, "No contables", r);
      return this.antigua(s);
    }
    if (tipo === "emitida")
      return this.una(`${s.id}:${anio}:${t}:e`, "Emitidas", () =>
        this.trimestre(s, anio, t),
      );
    if (tipo === "recibida")
      return this.una(`${s.id}:${anio}:${t}:r`, "Recibidas", () =>
        this.trimestre(s, anio, t),
      );
    if (tipo === "descartada")
      return this.una(`${s.id}:${anio}:desc`, "Descartadas", () =>
        this.sociedadEnAnio(s, anio),
      );
    if (tipo === "no_contable")
      return this.una(`${s.id}:${anio}:nc`, "No contables", () =>
        this.sociedadEnAnio(s, anio),
      );
    return this.trimestre(s, anio, t);
  }
}

/** Ids de las carpetas que gestiona la app: la lectura de Drive no entra en ellas (salvo en Entrada). */
export async function carpetasGestionadas(db: Db) {
  const filas = await db.select().from(carpetasDrive);
  return {
    gestionadas: new Set(
      filas.filter((c) => !c.clave.endsWith(":entrada")).map((c) => c.driveId),
    ),
    entradas: new Map(
      filas
        .filter((c) => c.clave.endsWith(":entrada"))
        .map((c) => [c.clave.split(":")[0], c.driveId]),
    ),
  };
}

/** Olvida las carpetas que alguien ha borrado en Drive: se volverán a crear al usarlas. */
export async function depurarCarpetas(db: Db, d: drive_v3.Drive) {
  const vivas = new Set<string>();
  let pageToken: string | undefined;
  do {
    const { data } = await d.files.list({
      q: "appProperties has { key='sv' and value='carpeta' } and trashed = false",
      fields: "nextPageToken, files(id)",
      pageSize: 1000,
      pageToken,
      ...OPC,
      includeItemsFromAllDrives: true,
    });
    for (const f of data.files ?? []) if (f.id) vivas.add(f.id);
    pageToken = data.nextPageToken ?? undefined;
  } while (pageToken);
  const filas = await db.select().from(carpetasDrive);
  const muertas = filas.filter((c) => !vivas.has(c.driveId));
  for (const c of muertas)
    await db.delete(carpetasDrive).where(eq(carpetasDrive.clave, c.clave));
  return muertas.length;
}
