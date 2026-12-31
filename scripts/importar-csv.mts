// Uso: DATABASE_URL=... npx tsx scripts/importar-csv.mts <sociedad> <archivo.csv>
import { readFileSync } from "node:fs";
import { db } from "../src/db";
import type { Db } from "../src/lib/repositorio";
import { importarEmitidasCsv } from "../src/lib/importers/emitidas";

const [soc, archivo] = process.argv.slice(2);
const r = await importarEmitidasCsv(db() as unknown as Db, readFileSync(archivo, "utf8"), soc);
console.log(r);
process.exit(0);
