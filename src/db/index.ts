import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;

let _db: DB | undefined;

/** Conexión perezosa: la build no necesita DATABASE_URL. */
export function db(): DB {
  if (!_db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("Falta DATABASE_URL");
    _db = drizzle(postgres(url, { prepare: false, max: 5 }), { schema });
  }
  return _db;
}

export { schema };
