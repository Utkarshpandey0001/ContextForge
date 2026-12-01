import { SQL } from "bun";
import { getConfig } from "@rag/config";

let database: SQL | undefined;

export function getDatabase(): SQL {
  database ??= new SQL(getConfig().DATABASE_URL, {
    max: 10,
    idleTimeout: 30,
    connectionTimeout: 10,
  });
  return database;
}

export async function closeDatabase(): Promise<void> {
  if (database) {
    await database.close();
    database = undefined;
  }
}

export type Database = ReturnType<typeof getDatabase>;
