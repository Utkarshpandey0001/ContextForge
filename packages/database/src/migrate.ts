import { closeDatabase, getDatabase } from "./index";
import { getConfig } from "@rag/config";
import { fileURLToPath } from "node:url";

const migrationsDirectory = new URL("../../../migrations/", import.meta.url);
const sql = getDatabase();

await sql`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`;

const glob = new Bun.Glob("*.sql");
const migrationNames = [...glob.scanSync({ cwd: fileURLToPath(migrationsDirectory) })].sort();

for (const name of migrationNames) {
  const existing = await sql<{ name: string }[]>`
    SELECT name FROM schema_migrations WHERE name = ${name}
  `;

  if (existing.length > 0) continue;

  const migration = (await Bun.file(new URL(name, migrationsDirectory)).text())
    .replaceAll("__EMBEDDING_DIMENSIONS__", String(getConfig().EMBEDDING_DIMENSIONS));
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration).simple();
    await transaction`INSERT INTO schema_migrations (name) VALUES (${name})`;
  });
  console.info(`Applied migration ${name}`);
}

await closeDatabase();
