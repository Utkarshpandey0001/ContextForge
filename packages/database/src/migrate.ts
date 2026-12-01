import { closeDatabase, getDatabase } from "./index";

const migrationsDirectory = new URL("../../../migrations/", import.meta.url);
const sql = getDatabase();

await sql`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )
`;

const glob = new Bun.Glob("*.sql");
const migrationNames = [...glob.scanSync({ cwd: migrationsDirectory.pathname })].sort();

for (const name of migrationNames) {
  const existing = await sql<{ name: string }[]>`
    SELECT name FROM schema_migrations WHERE name = ${name}
  `;

  if (existing.length > 0) continue;

  const migration = await Bun.file(new URL(name, migrationsDirectory)).text();
  await sql.begin(async (transaction) => {
    await transaction.unsafe(migration);
    await transaction`INSERT INTO schema_migrations (name) VALUES (${name})`;
  });
  console.info(`Applied migration ${name}`);
}

await closeDatabase();
