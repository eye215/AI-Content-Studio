import { apiError, json } from "../../../../server/http";
import { linkedChannels, syncInstagram } from "../../../../server/instagram";
import {
  METRICS_WORKFLOW,
  verifyRenderToken,
} from "../../../../server/production/oidc";
import { asOwner } from "../../../../server/production/render-queue";

/** Daily scheduled sync from GitHub Actions (OIDC, same audience as the renderer). */
export async function POST(request: Request) {
  try {
    await verifyRenderToken(request, Date.now(), METRICS_WORKFLOW);
    const result = await asOwner(async (tx) => {
      const out: { channelId: string; posts: number }[] = [];
      for (const c of await linkedChannels(tx)) {
        const r = await syncInstagram(tx, c.workspace_id, c.channel_id);
        out.push({ channelId: c.channel_id, posts: r.posts.length });
      }
      return out;
    });
    return json({ synced: result });
  } catch (error) {
    return apiError(error);
  }
}
