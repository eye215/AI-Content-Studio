import { z } from "zod";
import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { apiError, json, requestJson } from "../../../../../server/http";
import {
  brandPolicy,
  createContent,
  listContents,
  uuidParam,
} from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const channelId = uuidParam((await params).id);
    return json(
      await authenticated(async (tx) => ({
        brand: await brandPolicy(tx, channelId),
        contents: await listContents(tx, channelId),
      })),
    );
  } catch (error) {
    return apiError(error);
  }
}
const createSchema = z
  .object({ topic: z.string().trim().min(2).max(200) })
  .strict();
export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const channelId = uuidParam((await params).id);
    const { topic } = await requestJson(request, createSchema);
    const contentId = await authenticated(async (tx, identity) => {
      requireWrite(identity);
      return createContent(tx, identity.workspaceId, channelId, topic);
    });
    return json({ id: contentId }, 201);
  } catch (error) {
    return apiError(error);
  }
}
