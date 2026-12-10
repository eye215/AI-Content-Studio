import { z } from "zod";
import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { apiError, json, requestJson } from "../../../../../server/http";
import { syncInstagram } from "../../../../../server/instagram";
import { uuidParam } from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };
const schema = z
  .object({
    link: z
      .object({ postId: z.string().regex(/^\d{1,40}$/), contentId: z.uuid() })
      .optional(),
  })
  .strict();

/** Pull this brand's Instagram posts + insights (optionally linking one post). */
export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const channelId = uuidParam((await params).id);
    const input = await requestJson(request, schema);
    return json(
      await authenticated(async (tx, identity) => {
        requireWrite(identity);
        return syncInstagram(tx, identity.workspaceId, channelId, input.link);
      }),
    );
  } catch (error) {
    return apiError(error);
  }
}
