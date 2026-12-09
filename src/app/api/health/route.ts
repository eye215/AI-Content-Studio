import { NextResponse } from "next/server";
import { isWorkerRuntime } from "../../../server/config";
import { withDatabase } from "../../../server/db/database";

import { databaseFailureReason } from "../../../server/db/health";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const result = await withDatabase((db) =>
      db.query<{ ready: boolean }>(
        `SELECT to_regclass('studio.channels') IS NOT NULL
        AND to_regclass('studio.auth_sessions') IS NOT NULL
        AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='studio' AND table_name='channels' AND column_name='revision') AS ready`,
      ),
    );
    const ready = result.rows[0]?.ready === true;
    return NextResponse.json(
      {
        status: ready ? "ready" : "not_migrated",
        phase: 1,
        publishEnabled: false,
      },
      { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    // Server-side only (Workers Logs): code and message with connection URLs removed.
    const detail = error as {
      code?: unknown;
      message?: unknown;
      name?: unknown;
    };
    console.error("health.database_failure", {
      reason: databaseFailureReason(error),
      name: typeof detail?.name === "string" ? detail.name : undefined,
      code: typeof detail?.code === "string" ? detail.code : undefined,
      message:
        typeof detail?.message === "string"
          ? detail.message
              .replace(/postgres(ql)?:\/\/\S+/gi, "[url]")
              .slice(0, 300)
          : undefined,
    });
    return NextResponse.json(
      {
        status: "unavailable",
        phase: 1,
        publishEnabled: false,
        reason: databaseFailureReason(error),
        runtime: isWorkerRuntime() ? "cloudflare" : "node",
        databaseUrlConfigured: Boolean(process.env.DATABASE_URL),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
