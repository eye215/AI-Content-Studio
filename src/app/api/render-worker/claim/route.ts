import { apiError, json } from "../../../../server/http";
import { verifyRenderToken } from "../../../../server/production/oidc";
import {
  asOwner,
  claimRenderJob,
} from "../../../../server/production/render-queue";

/** GitHub Actions renderer: claim the next queued render (OIDC-authenticated). */
export async function POST(request: Request) {
  try {
    const run = await verifyRenderToken(request);
    const job = await asOwner((tx) => claimRenderJob(tx, `gha:${run.runId}`));
    return json({ job });
  } catch (error) {
    return apiError(error);
  }
}
