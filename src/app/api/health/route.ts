import { NextResponse } from "next/server";
import { getDatabase } from "../../../server/db/database";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const db = await getDatabase();
    const result = await db.query<{ ready: boolean }>(
      "SELECT to_regclass('studio.channels') IS NOT NULL AS ready",
    );
    const ready = result.rows[0]?.ready === true;
    return NextResponse.json(
      {
        status: ready ? "ready" : "not_migrated",
        phase: 0,
        publishEnabled: false,
      },
      { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable", phase: 0, publishEnabled: false },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
