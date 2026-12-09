import { z } from "zod";
import { apiError, json, requestJson } from "../../../../server/http";
import { verifyRenderToken } from "../../../../server/production/oidc";
import {
  asOwner,
  failRender,
} from "../../../../server/production/render-queue";

const schema = z
  .object({ jobId: z.uuid(), renderId: z.uuid(), code: z.string().max(60) })
  .strict();
export async function POST(request: Request) {
  try {
    await verifyRenderToken(request);
    const input = await requestJson(request, schema);
    await asOwner((tx) =>
      failRender(tx, input.jobId, input.renderId, input.code),
    );
    return json({ ok: true });
  } catch (error) {
    return apiError(error);
  }
}
