import { apiError, json } from "../../../../server/http";
import { verifyRenderToken } from "../../../../server/production/oidc";
import { asOwner } from "../../../../server/production/render-queue";

/** Lets the scheduled runner exit before installing FFmpeg when nothing is queued. */
export async function POST(request: Request) {
  try {
    await verifyRenderToken(request);
    const pending = await asOwner(async (tx) => {
      const r = await tx.query<{ n: string }>(
        `SELECT count(*) AS n FROM studio.jobs
         WHERE type = 'render' AND attempt < max_attempts AND run_after <= now()
           AND (status IN ('queued','retry_wait') OR (status = 'running' AND lease_until < now()))`,
      );
      return Number(r.rows[0]?.n ?? 0);
    });
    return json({ pending });
  } catch (error) {
    return apiError(error);
  }
}
