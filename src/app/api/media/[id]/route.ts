import { authenticated } from "../../../../server/auth/request";
import { apiError } from "../../../../server/http";
import { streamObject } from "../../../../server/production/runtime";
import { getAsset, uuidParam } from "../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    const asset = await authenticated((tx) => getAsset(tx, id));
    return await streamObject(request, asset.key, asset.mime);
  } catch (error) {
    return apiError(error);
  }
}
