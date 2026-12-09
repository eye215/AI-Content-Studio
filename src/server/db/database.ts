import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { z } from "zod";
import { isWorkerRuntime, readConfig } from "../config";
import { StudioError } from "../errors";

export interface SqlTransaction {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
}
export interface Database extends SqlTransaction {
  driver: "pglite" | "postgres";
  transaction<T>(fn: (tx: SqlTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function openEmbedded(path?: string): Promise<Database> {
  if (path) await mkdir(resolve(path), { recursive: true });
  const engine = new PGlite(path);
  await engine.waitReady;
  const wrap = (sql: Pick<PGlite, "query" | "exec">): SqlTransaction => ({
    query: (text, params) => sql.query(text, params),
    exec: async (text) => {
      await sql.exec(text);
    },
  });
  return {
    driver: "pglite",
    ...wrap(engine),
    transaction: (fn) => engine.transaction((tx) => fn(wrap(tx))),
    close: () => engine.close(),
  };
}

export async function openPostgres(
  url: string,
  migration = false,
): Promise<Database> {
  const pool = new Pool({
    connectionString: url,
    max: isWorkerRuntime() ? 1 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });
  try {
    if (!migration) {
      const result = await pool.query<{ unsafe: boolean }>(
        `SELECT (rolsuper OR rolbypassrls OR NOT pg_has_role(current_user,'studio_runtime','member')
          OR EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='studio' AND tableowner=current_user)) AS unsafe
         FROM pg_roles WHERE rolname=current_user`,
      );
      if (result.rows[0]?.unsafe !== false)
        throw new StudioError("UNSAFE_DATABASE_ROLE");
    }
  } catch (error) {
    await pool.end();
    throw error;
  }
  return {
    driver: "postgres",
    query: async (sql, params) => pool.query(sql, params),
    exec: async (sql) => {
      await pool.query(sql);
    },
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn({
          query: (sql, params) => client.query(sql, params),
          exec: async (sql) => {
            await client.query(sql);
          },
        });
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

const identitySchema = z.object({ userId: z.uuid(), workspaceId: z.uuid() });
export type WorkspaceIdentity = z.infer<typeof identitySchema>;

/** Caller must use the identity from a verified server session (Phase 1), not user input. */
export async function withWorkspace<T>(
  db: Database,
  identity: WorkspaceIdentity,
  fn: (tx: SqlTransaction) => Promise<T>,
) {
  const parsed = identitySchema.safeParse(identity);
  if (!parsed.success) throw new StudioError("INVALID_WORKSPACE_IDENTITY");
  return db.transaction(async (tx) => {
    await tx.exec("SET LOCAL ROLE studio_runtime");
    await tx.query(
      "SELECT set_config('studio.user_id',$1,true),set_config('studio.workspace_id',$2,true)",
      [identity.userId, identity.workspaceId],
    );
    const member = await tx.query<{ allowed: boolean }>(
      "SELECT studio.is_member($1) AS allowed",
      [identity.workspaceId],
    );
    if (!member.rows[0]?.allowed)
      throw new StudioError("WORKSPACE_ACCESS_DENIED");
    return fn(tx);
  });
}

// Next route and page bundles can load separate module instances. PGlite must
// have exactly one owner of its directory in this single Node process.
const shared = globalThis as typeof globalThis & {
  __studioDatabase?: Promise<Database>;
};
/**
 * On Cloudflare Workers, direct pg sockets to the Supabase pooler are closed
 * mid-handshake ("Connection terminated unexpectedly"). Workers connect through
 * the HYPERDRIVE binding instead; DATABASE_URL remains the fallback elsewhere.
 */
function hostedConnectionString() {
  if (!isWorkerRuntime()) return undefined;
  // Same per-request context that @opennextjs/cloudflare's getCloudflareContext() reads.
  const context = (globalThis as Record<symbol, unknown>)[
    Symbol.for("__cloudflare-context__")
  ] as { env?: { HYPERDRIVE?: { connectionString?: string } } } | undefined;
  return context?.env?.HYPERDRIVE?.connectionString || undefined;
}
async function openConfiguredDatabase() {
  const config = readConfig();
  if (config.database === "pglite")
    return openEmbedded(process.env.STUDIO_DATA_DIR ?? ".local/database");
  const url = hostedConnectionString() ?? process.env.DATABASE_URL;
  if (!url) throw new StudioError("DATABASE_NOT_CONFIGURED");
  return openPostgres(url);
}
export function getDatabase() {
  shared.__studioDatabase ??= openConfiguredDatabase().catch((error) => {
    shared.__studioDatabase = undefined;
    throw error;
  });
  return shared.__studioDatabase;
}
/** Workers sockets belong to one request; never reuse a pool from a previous request. */
export async function withDatabase<T>(
  fn: (db: Database) => Promise<T>,
): Promise<T> {
  if (!isWorkerRuntime()) return fn(await getDatabase());
  const db = await openConfiguredDatabase();
  try {
    return await fn(db);
  } finally {
    await db.close();
  }
}
