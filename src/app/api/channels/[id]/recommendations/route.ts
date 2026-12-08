import { z } from "zod";
import { authenticated } from "../../../../../server/auth/request";
import { requireOrigin } from "../../../../../server/auth/session";
import { requireProviderOwner } from "../../../../../server/connections";
import { StudioError } from "../../../../../server/errors";
import { apiError, json, requestJson } from "../../../../../server/http";
import { searchYoutube } from "../../../../../server/recommendations";
import {
  listResearch,
  reserveResearch,
  saveResearch,
} from "../../../../../server/research";
export async function GET(
  _r: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    return json({ items: await authenticated((tx) => listResearch(tx, id)) });
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  let jobId: string | undefined;
  try {
    requireOrigin(request);
    const { id } = await context.params;
    const input = await requestJson(
      request,
      z.object({ ccOnly: z.boolean() }).strict(),
    );
    const reservation = await authenticated(async (tx, identity) => {
      await requireProviderOwner(identity);
      if (!process.env.YOUTUBE_API_KEY)
        throw new StudioError("YOUTUBE_API_KEY_MISSING");
      return reserveResearch(tx, identity, id);
    });
    jobId = reservation.jobId;
    const videos = await searchYoutube(reservation.policy, input.ccOnly);
    return json({
      items: await authenticated((tx, identity) =>
        saveResearch(
          tx,
          identity,
          id,
          reservation.jobId,
          reservation.policyId,
          videos,
        ),
      ),
    });
  } catch (e) {
    if (jobId) {
      const failed = jobId;
      await authenticated((tx) =>
        tx.query(
          "UPDATE studio.jobs SET status='failed',error_code=$1 WHERE id=$2",
          [e instanceof StudioError ? e.code : "RESEARCH_FAILED", failed],
        ),
      ).catch(() => {});
    }
    return apiError(e);
  }
}
