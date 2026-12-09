import { apiError } from "../../../../../server/http";
import { verifyRenderToken } from "../../../../../server/production/oidc";
import { asOwner } from "../../../../../server/production/render-queue";
import { streamObject } from "../../../../../server/production/runtime";
import { getAsset, uuidParam } from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    await verifyRenderToken(request);
    const id = uuidParam((await params).id);
    const asset = await asOwner((tx) => getAsset(tx, id));
    return await streamObject(request, asset.key, asset.mime);
  } catch (error) {
    return apiError(error);
  }
}
