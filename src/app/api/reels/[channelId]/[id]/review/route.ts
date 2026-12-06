import { authenticated } from "../../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../../server/auth/session";
import { getChannel } from "../../../../../../server/channels";
import { apiError, json, requestJson } from "../../../../../../server/http";
import { reelDirectory } from "../../../../../../server/reels/library";
import { loadReviewArtifact } from "../../../../../../server/reels/review-artifact";
import {
  decideReview,
  reviewHistory,
  reviewInput,
} from "../../../../../../server/reels/reviews";
export const runtime = "nodejs";
type Context = { params: Promise<{ channelId: string; id: string }> };
export async function GET(_request: Request, context: Context) {
  try {
    const { channelId, id } = await context.params;
    return json(
      await authenticated(async (tx, identity) => {
        reelDirectory(identity.workspaceId, channelId, id);
        return reviewHistory(tx, channelId, id);
      }),
    );
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(request: Request, context: Context) {
  try {
    requireOrigin(request);
    const { channelId, id } = await context.params;
    const input = await requestJson(request, reviewInput);
    const workspaceId = await authenticated(async (tx, identity) => {
      requireWrite(identity);
      reelDirectory(identity.workspaceId, channelId, id);
      await getChannel(tx, channelId);
      return identity.workspaceId;
    });
    const artifact = await loadReviewArtifact(workspaceId, channelId, id);
    return json(
      await authenticated((tx, identity) =>
        decideReview(tx, identity, artifact, input),
      ),
    );
  } catch (e) {
    return apiError(e);
  }
}
