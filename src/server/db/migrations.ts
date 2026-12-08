import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Database, SqlTransaction } from "./database";

const root = resolve(process.cwd(), "src/server/db/schema");
export const schemaSql = () =>
  readFile(resolve(root, "001_foundation.up.sql"), "utf8");
export const fixtureSql = () => readFile(resolve(root, "fixture.sql"), "utf8");

export async function migrate(db: Database) {
  const migrations = await Promise.all(
    [
      "001_foundation",
      "002_sessions",
      "003_channel_revision",
      "004_reel_reviews",
    ].map(async (name) => ({
      version: name.slice(0, 3),
      sql: await readFile(resolve(root, `${name}.up.sql`), "utf8"),
    })),
  );
  await db.transaction(async (tx) => {
    // Serialize migrations on PostgreSQL. PGlite already serializes its one connection.
    if (db.driver === "postgres")
      await tx.query("SELECT pg_advisory_xact_lock(70203001)");
    await tx.exec(`CREATE SCHEMA IF NOT EXISTS studio_migrations;
      REVOKE ALL ON SCHEMA studio_migrations FROM PUBLIC;
      CREATE TABLE IF NOT EXISTS studio_migrations.applied(version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const { version, sql } of migrations) {
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existing = await tx.query<{ checksum: string }>(
        "SELECT checksum FROM studio_migrations.applied WHERE version=$1",
        [version],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum)
          throw new Error("MIGRATION_CHECKSUM_MISMATCH");
        continue;
      }
      await tx.exec(sql);
      await tx.query(
        "INSERT INTO studio_migrations.applied(version,checksum) VALUES ($1,$2)",
        [version, checksum],
      );
    }
  });
}

async function hasRetainedData(tx: SqlTransaction) {
  const result = await tx.query<{ retained: boolean }>(`SELECT
    EXISTS(SELECT 1 FROM studio.publications) OR EXISTS(SELECT 1 FROM studio.audit_logs)
    OR EXISTS(SELECT 1 FROM studio.revenue_entries) OR EXISTS(SELECT 1 FROM studio.cost_entries)
    OR EXISTS(SELECT 1 FROM studio.media_assets)
    OR EXISTS(SELECT 1 FROM studio.auth_sessions) AS retained`);
  return result.rows[0]?.retained !== false;
}

export async function rollbackLocal(db: Database, disposable: boolean) {
  if (!disposable) throw new Error("ROLLBACK_REQUIRES_DISPOSABLE_DATABASE");
  const down = await readFile(resolve(root, "001_foundation.down.sql"), "utf8");
  await db.transaction(async (tx) => {
    if (await hasRetainedData(tx))
      throw new Error("ROLLBACK_REFUSED_RETAINED_DATA");
    await tx.exec(down);
    await tx.exec(
      "DELETE FROM studio_migrations.applied WHERE version IN ('001','002','003','004')",
    );
  });
}
