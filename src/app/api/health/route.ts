import { NextResponse } from "next/server";
import { getDatabase } from "../../../server/db/database";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const db = await getDatabase();
    const result = await db.query<{ ready: boolean }>(
      `SELECT to_regclass('studio.channels') IS NOT NULL
        AND to_regclass('studio.auth_sessions') IS NOT NULL
        AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='studio' AND table_name='channels' AND column_name='revision') AS ready`,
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
    const failure = error as {
      code?: unknown;
      name?: unknown;
      message?: unknown;
    };
    const message = typeof failure?.message === "string" ? failure.message : "";
    let detail = message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, "[database]");
    try {
      const password = new URL(process.env.DATABASE_URL || "").password;
      if (password)
        detail = detail
          .replaceAll(password, "[redacted]")
          .replaceAll(decodeURIComponent(password), "[redacted]");
    } catch {
      detail = "configuration error";
    }
    console.error("studio_health_failure", {
      detail: detail.slice(0, 300),
      code:
        typeof failure?.code === "string" &&
        /^[A-Z0-9_]{1,60}$/.test(failure.code)
          ? failure.code
          : "UNKNOWN",
      reason: [
        "timeout",
        "certificate",
        "TLS",
        "SSL",
        "password",
        "Tenant",
        "connect",
        "I/O",
        "not implemented",
        "permission",
        "SASL",
      ].filter((word) => message.toLowerCase().includes(word.toLowerCase())),
    });
    return NextResponse.json(
      { status: "unavailable", phase: 1, publishEnabled: false },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
