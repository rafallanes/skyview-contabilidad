import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "../src/db/schema";
import { sembrarSociedades, type Db } from "../src/lib/repositorio";

if (!process.env.DATABASE_URL) {
  console.log("Sin DATABASE_URL: se omite la migración.");
  process.exit(0);
}
const sql = postgres(process.env.DATABASE_URL, { max: 1 });
const d = drizzle(sql, { schema });
await migrate(d, { migrationsFolder: "./drizzle" });
await sembrarSociedades(d as unknown as Db);
console.log("Base de datos migrada y sociedades cargadas.");
await sql.end();
