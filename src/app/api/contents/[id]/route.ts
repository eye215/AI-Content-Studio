import { authenticated } from "../../../../server/auth/request";
import { apiError, json } from "../../../../server/http";
import { loadContent, uuidParam } from "../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  try {
    const contentId = uuidParam((await params).id);
    return json(await authenticated((tx) => loadContent(tx, contentId)));
  } catch (error) {
    return apiError(error);
  }
}
