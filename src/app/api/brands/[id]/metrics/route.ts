import { authenticated } from "../../../../../server/auth/request";
import {
  requireOrigin,
  requireWrite,
} from "../../../../../server/auth/session";
import { apiError, json, requestJson } from "../../../../../server/http";
import {
  listManual,
  manualInput,
  recordManual,
} from "../../../../../server/manual-metrics";
import { uuidParam } from "../../../../../server/production/studio";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Context) {
  try {
    const channelId = uuidParam((await params).id);
    return json(await authenticated((tx) => listManual(tx, channelId)));
  } catch (error) {
    return apiError(error);
  }
}

/** Save hand-entered numbers for one posted episode. */
export async function POST(request: Request, { params }: Context) {
  try {
    requireOrigin(request);
    const channelId = uuidParam((await params).id);
    const input = await requestJson(request, manualInput);
    return json(
      await authenticated(async (tx, identity) => {
        requireWrite(identity);
        await recordManual(tx, identity.workspaceId, channelId, input);
        return listManual(tx, channelId);
      }),
    );
  } catch (error) {
    return apiError(error);
  }
}
