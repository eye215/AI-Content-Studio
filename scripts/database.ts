import { escapeLiteral } from "pg";
import { readConfig } from "../src/server/config";
import { openEmbedded, openPostgres } from "../src/server/db/database";
import {
  fixtureSql,
  migrate,
  rollbackLocal,
} from "../src/server/db/migrations";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* CI may supply env directly. */
}
const command = process.argv[2];
const config = readConfig();
const db =
  config.database === "postgres"
    ? await openPostgres(process.env.DATABASE_ADMIN_URL ?? "", true)
    : await openEmbedded(process.env.STUDIO_DATA_DIR ?? ".local/database");
try {
  if (command === "migrate") await migrate(db);
  else if (command === "rollback")
    await rollbackLocal(
      db,
      config.deployment === "local" &&
        process.env.STUDIO_DISPOSABLE_DB === "true",
    );
  else if (command === "fixture") {
    if (
      config.deployment !== "local" ||
      process.env.STUDIO_DISPOSABLE_DB !== "true"
    )
      throw new Error("FIXTURE_REQUIRES_DISPOSABLE_LOCAL_DB");
    await db.transaction(async (tx) => {
      await tx.exec(await fixtureSql());
    });
  } else if (command === "bootstrap") {
    if (config.database !== "postgres")
      throw new Error("BOOTSTRAP_POSTGRES_ONLY");
    const password = process.env.POSTGRES_APP_PASSWORD;
    if (!password || password.length < 32)
      throw new Error("LOCAL_RUNTIME_PASSWORD_REQUIRED");
    await migrate(db);
    await db.transaction(async (tx) => {
      const existing = await tx.query(
        "SELECT 1 FROM pg_roles WHERE rolname='studio_app'",
      );
      if (existing.rows.length)
        throw new Error("RUNTIME_ROLE_EXISTS_NO_AUTOMATIC_CREDENTIAL_CHANGE");
      await tx.exec(
        `CREATE ROLE studio_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${escapeLiteral(password)}; GRANT studio_runtime TO studio_app`,
      );
    });
  } else throw new Error("UNKNOWN_DATABASE_COMMAND");
  console.log(`Database ${command} completed (${config.database}).`);
} catch {
  console.error(
    "Database operation failed. Check configuration and the recovery guide; credentials and SQL payloads are not printed.",
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
